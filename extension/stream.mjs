import {
  BufferTarget, EncodedAudioPacketSource, EncodedPacketSink, EncodedVideoPacketSource,
  HLS_FORMATS, Input, MP4, Mp4OutputFormat, Output, UrlSource
} from "./vendor/mediabunny.mjs";

const maxManifestBytes = 1024 * 1024;
const maxOutputBytes = 400 * 1024 * 1024;

function fail(code) {
  throw new Error(code);
}

async function smallText(response) {
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let length = 0;
  let text = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return text + decoder.decode();
      length += value.byteLength;
      if (length > maxManifestBytes) fail("unsupportedStream");
      text += decoder.decode(value, { stream: true });
    }
  } finally {
    void reader.cancel().catch(() => {});
  }
}

function inspectPlaylist(text) {
  if (!text.trimStart().startsWith("#EXTM3U")) fail("unsupportedStream");
  const lines = text.split(/\r?\n/).map((line) => line.trim());
  if (lines.some((line) => /^#EXT-X-SESSION-KEY:/i.test(line) ||
      (/^#EXT-X-KEY:/i.test(line) && !/^#EXT-X-KEY:\s*METHOD=NONE\s*$/i.test(line)))) {
    fail("protectedStream");
  }
  const master = lines.some((line) => /^#EXT-X-STREAM-INF:/i.test(line));
  if (!master && !lines.some((line) => line.trim() === "#EXT-X-ENDLIST")) fail("liveStream");
  return lines.flatMap((line, index) => {
    const media = /^#EXT-X-MEDIA:.*\bURI="([^"]+)"/i.exec(line);
    if (media) return [media[1]];
    if (!/^#EXT-X-STREAM-INF:/i.test(line)) return [];
    const next = lines[index + 1]?.trim();
    return next && !next.startsWith("#") ? [next] : [];
  });
}

function elementChildren(node, name) {
  return [...node.children].filter((child) => child.localName === name);
}

function baseAt(node, base) {
  const entry = elementChildren(node, "BaseURL")[0];
  return entry ? new URL(entry.textContent.trim(), base).href : base;
}

export function dashTracks(text, manifestURL, allowed) {
  if (/<!DOCTYPE/i.test(text)) fail("unsupportedStream");
  const xml = new DOMParser().parseFromString(text, "application/xml");
  const root = xml.documentElement;
  if (root.localName !== "MPD") fail("unsupportedStream");
  if (root.getAttribute("type") === "dynamic") fail("liveStream");
  if (root.getElementsByTagNameNS("*", "ContentProtection").length) fail("protectedStream");

  const periods = elementChildren(root, "Period");
  if (periods.length !== 1) fail("unsupportedStream");
  const period = periods[0];
  const base = baseAt(period, baseAt(root, manifestURL));
  const result = { video: [], audio: [] };

  function templated(node) {
    return elementChildren(node, "SegmentTemplate").length || elementChildren(node, "SegmentList").length;
  }

  if (templated(root) || templated(period)) fail("unsupportedStream");
  for (const group of elementChildren(period, "AdaptationSet")) {
    if (templated(group)) continue;
    const groupBase = baseAt(group, base);
    for (const track of elementChildren(group, "Representation")) {
      if (templated(track)) continue;

      const mime = track.getAttribute("mimeType") || group.getAttribute("mimeType");
      const kind = mime?.split("/")[0] || group.getAttribute("contentType");
      if (!["audio", "video"].includes(kind) || (mime && !mime.endsWith("/mp4"))) continue;

      const url = allowed(baseAt(track, groupBase));
      if (!url || !/\.(?:mp4|m4a|m4v|cmfv|cmfa)$/i.test(url.pathname)) continue;
      result[kind].push({
        url: url.href,
        bitrate: Number(track.getAttribute("bandwidth")) || 0
      });
    }
  }
  if (!result.video.length) fail("unsupportedStream");
  if (!result.audio.length) fail("noAudioStream");
  return ["video", "audio"].map((kind) =>
    result[kind].sort((a, b) => b.bitrate - a.bitrate)[0].url
  );
}

export async function makeMP4(job, { allowed, signal, onStage = () => {} }) {
  const inputs = [];
  let output;
  let fetchError;
  const root = allowed(job.url);
  if (!root) fail("unsupportedStream");
  const playlists = new Set([root.href]);

  async function checkedFetch(resource, init) {
    signal.throwIfAborted();
    const requested = resource instanceof Request ? resource.url : String(resource);
    const url = allowed(requested);
    if (!url) fail("unsupportedStream");

    const knownPlaylist = job.stream === "hls" &&
      (playlists.has(url.href) || /\.m3u8$/i.test(url.pathname));
    const headers = new Headers(init?.headers || (resource instanceof Request ? resource.headers : undefined));
    if (knownPlaylist) headers.delete("range");
    const requestSignal = init?.signal || (resource instanceof Request ? resource.signal : null);
    const response = await fetch(resource, {
      ...init,
      headers,
      credentials: "omit",
      redirect: "error",
      signal: AbortSignal.any([signal, AbortSignal.timeout(30_000), ...(requestSignal ? [requestSignal] : [])])
    });
    if (!response.ok) return response;

    const type = response.headers.get("content-type") || "";
    const playlist = knownPlaylist || (job.stream === "hls" && /mpegurl/i.test(type));
    if (playlist) {
      try {
        for (const reference of inspectPlaylist(await smallText(response.clone()))) {
          const nested = allowed(reference, url.href);
          if (!nested) fail("unsupportedStream");
          playlists.add(nested.href);
        }
      } catch (error) {
        fetchError = error;
        throw error;
      }
    } else if (job.stream === "hls" && !/\.(?:mp4|m4a|m4s|cmfv|cmfa|ts|aac|mp3)$/i.test(url.pathname)) {
      fail("unsupportedStream");
    }
    return response;
  }

  function inputFor(url, formats) {
    const input = new Input({
      formats,
      source: new UrlSource(url, {
        fetchFn: checkedFetch,
        maxCacheSize: 16 * 1024 * 1024,
        getRetryDelay: (attempt) => attempt === 1 && !fetchError && !signal.aborted ? 0.3 : null
      })
    });
    inputs.push(input);
    return input;
  }

  const checkCancelled = () => signal.throwIfAborted();
  try {
    let videoInput;
    let audioInput;
    if (job.stream === "hls") {
      videoInput = audioInput = inputFor(root.href, HLS_FORMATS);
    } else if (job.stream === "progressive") {
      videoInput = audioInput = inputFor(root.href, [MP4]);
    } else if (job.stream === "dash") {
      let manifest = job.manifest;
      if (!manifest) {
        const response = await checkedFetch(root.href);
        if (!response.ok) fail("transferError");
        manifest = await smallText(response);
      }
      const [video, audio] = dashTracks(manifest, root.href, allowed);
      videoInput = inputFor(video, [MP4]);
      audioInput = inputFor(audio, [MP4]);
    } else {
      fail("unsupportedStream");
    }

    const video = await videoInput.getPrimaryVideoTrack();
    if (!video) fail("unsupportedStream");
    const audio = await audioInput.getPrimaryAudioTrack();
    if (!audio) fail("noAudioStream");

    const [videoCodec, audioCodec, videoConfig, audioConfig, videoStart, audioStart] = await Promise.all([
      video.getCodec(), audio.getCodec(), video.getDecoderConfig(), audio.getDecoderConfig(),
      video.getFirstTimestampOrNull(), audio.getFirstTimestampOrNull()
    ]);
    if (!videoCodec || !audioCodec || !videoConfig || !audioConfig || videoStart === null) {
      fail("unsupportedStream");
    }
    if (audioStart === null) fail("noAudioStream");
    checkCancelled();

    const target = new BufferTarget();
    output = new Output({ format: new Mp4OutputFormat({ fastStart: false }), target });
    const videoSource = new EncodedVideoPacketSource(videoCodec);
    const audioSource = new EncodedAudioPacketSource(audioCodec);
    output.addVideoTrack(videoSource);
    output.addAudioTrack(audioSource);
    await output.start();
    onStage("assemblingStream");

    const baseTime = Math.min(videoStart, audioStart);
    let bytes = 0;
    async function copyTrack(track, destination, decoderConfig) {
      let packetCount = 0;
      for await (const packet of new EncodedPacketSink(track).packets(undefined, undefined, { skipLiveWait: true })) {
        checkCancelled();
        bytes += packet.data.byteLength;
        if (bytes > maxOutputBytes) fail("streamTooLarge");

        const shifted = packet.clone({ timestamp: packet.timestamp - baseTime });
        await destination.add(shifted, packetCount === 0 ? { decoderConfig } : undefined);
        packetCount += 1;
      }
      destination.close();
      return packetCount;
    }

    const [videoPackets, audioPackets] = await Promise.all([
      copyTrack(video, videoSource, videoConfig),
      copyTrack(audio, audioSource, audioConfig)
    ]);
    if (!videoPackets) fail("unsupportedStream");
    if (!audioPackets) fail("noAudioStream");
    checkCancelled();
    await output.finalize();
    return new Blob([target.buffer], { type: "video/mp4" });
  } catch (error) {
    if (output && output.state !== "finalized") await output.cancel().catch(() => {});
    throw fetchError || error;
  } finally {
    for (const input of inputs) input.dispose();
  }
}
