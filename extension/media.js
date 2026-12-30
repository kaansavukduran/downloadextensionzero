(() => {
  if (globalThis.ZeroMedia) return;

  const imageFormats = new Set([
    "avif", "bmp", "gif", "ico", "jpeg", "jpg", "png", "svg", "tif", "tiff", "webp"
  ]);
  const videoFormats = new Set(["m4v", "mov", "mp4", "mpeg", "mpg", "ogv", "webm"]);
  const streamFormats = new Set(["m3u", "m3u8", "m4s", "mpd", "ts"]);
  const mediaHosts = {
    instagram: ["cdninstagram.com", "fbcdn.net"],
    x: ["video.twimg.com"],
    reddit: ["v.redd.it"]
  };

  function parseURL(value, base) {
    if (typeof value !== "string" || !value.trim()) return null;

    try {
      const url = new URL(value, base);
      if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) {
        return null;
      }
      url.hash = "";
      return url;
    } catch {
      return null;
    }
  }

  function siteFor(hostname) {
    const is = (domain) => hostname === domain || hostname.endsWith("." + domain);
    if (is("instagram.com")) return "instagram";
    if (is("x.com") || is("twitter.com")) return "x";
    if (is("reddit.com") || is("redd.it")) return "reddit";
    if (is("youtube.com") || is("youtu.be") || is("youtube-nocookie.com")) return "youtube";
    return "web";
  }

  function extensionFor(url) {
    if (url.hostname === "pbs.twimg.com" && url.pathname.startsWith("/media/")) {
      const format = url.searchParams.get("format")?.toLowerCase();
      if (imageFormats.has(format)) return format;
    }

    const match = url.pathname.match(/\.([a-z0-9]{2,5})(?::[a-z0-9_]+)?$/i);
    return match?.[1].toLowerCase() || "";
  }

  function kindFor(url) {
    const extension = extensionFor(url);
    if (imageFormats.has(extension)) return "image";
    if (videoFormats.has(extension)) return "video";
    return "";
  }

  function streamURL(value, site, base) {
    const url = parseURL(value, base);
    if (!url || url.protocol !== "https:" || url.port) return null;
    const allowed = mediaHosts[site] || [];
    return allowed.some((host) => url.hostname === host ||
      (site === "instagram" && url.hostname.endsWith("." + host))) ? url : null;
  }

  function streamMedia(value, site, base, options = {}) {
    const url = streamURL(value, site, base);
    if (!url) return null;

    const path = url.pathname.toLowerCase();
    let format = path.endsWith(".mpd") ? "dash" : path.endsWith(".m3u8") ? "hls" : "";
    if (!format && path.endsWith(".mp4") && !/\/init[^/]*\.mp4$/.test(path)) {
      const file = directMedia(url.href, "video");
      if (file && file.detail !== "mayBeSilent") format = "progressive";
    }
    if (!format) return null;

    return {
      url: url.href,
      site,
      stream: format,
      kind: "video",
      format: "MP4",
      label: typeof options.label === "string" ? options.label.trim().slice(0, 140) : "",
      detail: "streamMP4"
    };
  }

  function inlineDash(xml, site, options = {}) {
    if (site !== "instagram" || typeof xml !== "string" || xml.length > 200_000 || /<!DOCTYPE/i.test(xml)) {
      return null;
    }

    const root = new DOMParser().parseFromString(xml, "application/xml").documentElement;
    if (root.localName !== "MPD") return null;
    const bases = [...root.getElementsByTagNameNS("*", "BaseURL")];
    if (!bases.length) return null;
    const urls = bases.map((node) => streamURL(node.textContent.trim(), site));
    if (urls.some((url) => !url)) return null;

    return {
      url: urls[0].href,
      site,
      stream: "dash",
      manifest: xml,
      kind: "video",
      format: "MP4",
      label: typeof options.label === "string" ? options.label.trim().slice(0, 140) : "",
      detail: "streamMP4"
    };
  }

  function directMedia(value, kind, base, options = {}) {
    const url = parseURL(value, base);
    if (!url || !["image", "video"].includes(kind)) return null;

    const extension = extensionFor(url);
    const contentType = typeof options.type === "string" ? options.type.toLowerCase() : "";
    const inferredKind = kindFor(url);
    if (streamFormats.has(extension) || (inferredKind && inferredKind !== kind)) return null;
    if (/mpegurl|dash\+xml/.test(contentType)) return null;

    if (kind === "video") {
      const host = url.hostname;
      const youtubePlayer = host === "googlevideo.com" || host.endsWith(".googlevideo.com");
      const audioFile = /^(aac|flac|m4a|mp3|oga|ogg|wav)$/.test(extension);
      const partial = ["range", "bytestart", "byteend"].some((key) => url.searchParams.has(key));
      if (youtubePlayer || audioFile || partial) return null;
      if (/\/DASH_AUDIO(?:[_.]|$)/i.test(url.pathname)) return null;
    }

    const redditVideo = kind === "video" && url.hostname === "v.redd.it";
    return {
      url: url.href,
      kind,
      format: (inferredKind ? extension : "").toUpperCase(),
      label: typeof options.label === "string" ? options.label.trim().slice(0, 140) : "",
      detail: redditVideo && /\/DASH_\d+\.mp4$/i.test(url.pathname)
        ? "mayBeSilent"
        : options.detail || ""
    };
  }

  function filenameFor(item) {
    const url = new URL(item.url);
    const extension = extensionFor(url);
    let basename = url.pathname.split("/").pop() || item.kind;

    try {
      basename = decodeURIComponent(basename);
    } catch {
      // A percent escape in a CDN path can be literal.
    }

    const stem = basename
      .replace(/\.[a-z0-9]{2,5}(?::[a-z0-9_]+)?$/i, "")
      .replace(/[<>:"/\\|?*\u0000-\u001f\u007f]/g, "-")
      .replace(/^[\s.]+|[\s.]+$/g, "")
      .slice(0, 100)
      .trim();

    if (kindFor(url) !== item.kind) return undefined;
    return `zero-${stem || item.kind}.${extension}`;
  }

  globalThis.ZeroMedia = Object.freeze({
    parseURL, siteFor, kindFor, directMedia, streamURL, streamMedia, inlineDash, filenameFor
  });
})();
