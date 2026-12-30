import { makeMP4 } from "./stream.mjs";

const media = globalThis.ZeroMedia;
const msg = (key) => browser.i18n.getMessage(key);
const heading = document.querySelector("#heading");
const label = document.querySelector("#label");
const status = document.querySelector("#status");
const cancel = document.querySelector("#cancel");
const abort = new AbortController();
const signal = AbortSignal.any([abort.signal, AbortSignal.timeout(10 * 60 * 1000)]);
const key = location.hash.slice(1);

document.documentElement.lang = browser.i18n.getUILanguage();
heading.textContent = msg("transferHeading");
document.title = msg("transferHeading");
cancel.textContent = msg("cancelTransfer");
cancel.addEventListener("click", () => abort.abort());
window.addEventListener("pagehide", () => abort.abort(), { once: true });

function filename(title) {
  const clean = (title || "").replace(/[<>:"/\\|?*\u0000-\u001f\u007f]/g, "-")
    .replace(/^[\s.]+|[\s.]+$/g, "").slice(0, 100).trim();
  return `zero-${clean || "video"}.mp4`;
}

function awaitDownload(id, signal) {
  return new Promise((resolve, reject) => {
    const finish = (error) => {
      browser.downloads.onChanged.removeListener(changed);
      signal.removeEventListener("abort", aborted);
      if (error) reject(error);
      else resolve();
    };
    const aborted = () => {
      void browser.downloads.cancel(id).catch(() => {});
      finish(signal.reason);
    };
    const update = (state) => {
      if (state === "complete") finish();
      if (state === "interrupted") finish(new Error("transferError"));
    };
    const changed = (event) => {
      if (event.id === id) update(event.state?.current);
    };

    browser.downloads.onChanged.addListener(changed);
    signal.addEventListener("abort", aborted, { once: true });
    if (signal.aborted) {
      aborted();
      return;
    }
    async function checkCurrentStatus() {
      try {
        const [download] = await browser.downloads.search({ id });
        if (!download) finish(new Error("transferError"));
        else update(download.state);
      } catch (error) {
        finish(error);
      }
    }
    void checkCurrentStatus();
  });
}

async function start() {
  let objectURL;
  try {
    if (!/^transfer-[\da-f-]{36}$/.test(key)) throw new Error("transferExpired");
    const { [key]: job } = await browser.storage.session.get(key);
    await browser.storage.session.remove(key);
    if (!job || job.expires < Date.now()) throw new Error("transferExpired");

    label.textContent = job.title || msg(job.site);
    status.textContent = msg("fetchingStream");
    cancel.hidden = false;
    const blob = await makeMP4(job, {
      allowed: (url, base) => media.streamURL(url, job.site, base),
      signal,
      onStage: (stage) => { status.textContent = msg(stage); }
    });

    signal.throwIfAborted();
    objectURL = URL.createObjectURL(blob);
    const id = await browser.downloads.download({
      url: objectURL,
      filename: filename(job.title),
      conflictAction: "uniquify",
      ...(job.privateTab ? { incognito: true } : {})
    });
    status.textContent = msg("savingStream");
    await awaitDownload(id, signal);
    status.textContent = msg("transferComplete");
  } catch (error) {
    const publicErrors = [
      "transferExpired", "unsupportedStream", "noAudioStream", "liveStream", "protectedStream", "streamTooLarge"
    ];
    status.textContent = msg(abort.signal.aborted ? "transferCancelled" :
      publicErrors.includes(error.message) ? error.message : "transferError");
  } finally {
    cancel.hidden = true;
    if (objectURL) URL.revokeObjectURL(objectURL);
  }
}

void start();
