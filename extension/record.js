(() => {
  if (globalThis.ZeroRecording) return;

  const maxBytes = 160 * 1024 * 1024;
  const maxTime = 12 * 60 * 1000;
  const encryptedPlayers = new WeakSet();

  document.addEventListener("encrypted", (event) => {
    if (event.isTrusted && event.target instanceof HTMLVideoElement) {
      encryptedPlayers.add(event.target);
    }
  }, true);

  function available(video) {
    return Boolean(video && !video.mediaKeys && !encryptedPlayers.has(video) &&
      video.videoWidth && Number.isFinite(video.duration) && video.duration > 0 &&
      video.seekable.length && video.seekable.start(0) <= 0.1 &&
      typeof (video.captureStream || video.mozCaptureStream) === "function" &&
      globalThis.MediaRecorder?.isTypeSupported("video/webm"));
  }

  function rewind(video, signal) {
    if (video.currentTime < 0.05 && !video.seeking) return Promise.resolve();

    return new Promise((resolve, reject) => {
      const listeners = new AbortController();
      const finish = (error) => {
        clearTimeout(timer);
        listeners.abort();
        if (error) reject(error);
        else resolve();
      };
      const timer = setTimeout(() => finish(new Error("Seek timed out")), 10000);
      signal.addEventListener("abort", () => finish(signal.reason), { signal: listeners.signal });
      video.addEventListener("seeked", () => finish(), { once: true, signal: listeners.signal });
      video.currentTime = 0;
    });
  }

  function waitForVideoTrack(stream, signal) {
    return new Promise((resolve, reject) => {
      const finish = (track, error) => {
        clearInterval(check);
        clearTimeout(timeout);
        signal.removeEventListener("abort", aborted);
        if (error) reject(error);
        else resolve(track);
      };
      const aborted = () => finish(null, signal.reason);
      const find = () => {
        const track = stream.getVideoTracks().find((item) => item.readyState === "live" && !item.muted);
        if (track) finish(track);
      };
      const check = setInterval(find, 25);
      const timeout = setTimeout(() => finish(null, new Error("No accessible video track")), 5000);
      signal.addEventListener("abort", aborted, { once: true });
      find();
    });
  }

  async function record(video, { signal, finishSignal, onStart }) {
    signal.throwIfAborted();
    if (!available(video)) throw new Error("Video recording unavailable");

    const originalSource = video.currentSrc;
    const originalLoop = video.loop;
    const originallyPaused = video.paused;
    const listeners = new AbortController();
    const cancel = () => listeners.abort(new Error("Video recording cancelled"));
    const options = { signal: listeners.signal };
    let captured;
    let recorder;
    let timer;

    signal.addEventListener("abort", cancel, options);
    for (const event of ["encrypted", "emptied", "error", "loadstart"]) {
      video.addEventListener(event, cancel, options);
    }

    try {
      video.pause();
      video.loop = false;
      await rewind(video, listeners.signal);
      listeners.signal.throwIfAborted();
      if (!available(video)) throw new Error("Video changed while seeking");

      captured = (video.captureStream || video.mozCaptureStream).call(video);
      const [track] = await Promise.all([waitForVideoTrack(captured, listeners.signal), video.play()]);
      for (const track of captured.getAudioTracks()) track.stop();
      listeners.signal.throwIfAborted();

      recorder = new MediaRecorder(new MediaStream([track]), { mimeType: "video/webm" });
      const chunks = [];
      let bytes = 0;
      const stop = () => {
        if (recorder.state !== "inactive") recorder.stop();
      };
      const result = new Promise((resolve, reject) => {
        listeners.signal.addEventListener("abort", () => reject(listeners.signal.reason), { once: true });
        recorder.addEventListener("error", () => reject(new Error("MediaRecorder failed")), { once: true });
        recorder.addEventListener("dataavailable", ({ data }) => {
          bytes += data.size;
          if (data.size && bytes <= maxBytes) chunks.push(data);
          if (bytes >= maxBytes) stop();
        });
        recorder.addEventListener("stop", () => {
          if (chunks.length) resolve(new Blob(chunks, { type: "video/webm" }));
          else reject(new Error("No video data was recorded"));
        }, { once: true });
      });
      video.addEventListener("ended", stop, options);
      track.addEventListener("ended", stop, options);
      finishSignal.addEventListener("abort", stop, options);
      timer = setTimeout(stop, maxTime);
      recorder.start(1000);
      onStart();

      const blob = await result;
      listeners.signal.throwIfAborted();
      if (video.mediaKeys || encryptedPlayers.has(video) || video.currentSrc !== originalSource) {
        throw new Error("Video source changed");
      }
      return blob;
    } finally {
      clearTimeout(timer);
      listeners.abort();
      if (recorder?.state === "recording") recorder.stop();
      for (const track of captured?.getTracks() || []) track.stop();
      if (video.currentSrc === originalSource) {
        video.loop = originalLoop;
        if (originallyPaused || signal.aborted) video.pause();
      }
    }
  }

  function save(blob, title) {
    const name = title.replace(/[<>:"/\\|?*\u0000-\u001f\u007f]/g, "-")
      .replace(/^[\s.]+|[\s.]+$/g, "").slice(0, 100).trim();
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `zero-${name || "video"}.webm`;
    link.hidden = true;
    link.addEventListener("click", (event) => event.stopPropagation(), { once: true });
    document.documentElement.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }

  globalThis.ZeroRecording = Object.freeze({ available, record, save });
})();
