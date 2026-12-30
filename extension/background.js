/* global ZeroMedia */
async function openTransfer(request, sender) {
  const tab = sender.tab || await browser.tabs.get(request.sourceTab);
  const page = ZeroMedia.parseURL(sender.tab ? sender.url : tab.url);
  const site = page && ZeroMedia.siteFor(page.hostname);
  const stream = site && (request.manifest
    ? ZeroMedia.inlineDash(request.manifest, site)
    : ZeroMedia.streamMedia(request.url, site));
  if (!stream || stream.stream !== request.stream) return { ok: false };

  const key = `transfer-${crypto.randomUUID()}`;
  await browser.storage.session.set({
    [key]: { ...stream, title: tab.title, privateTab: tab.incognito, expires: Date.now() + 60_000 }
  });
  try {
    await browser.tabs.create({
      url: browser.runtime.getURL("transfer.html#" + key),
      windowId: tab.windowId
    });
    return { ok: true, transfer: true };
  } catch {
    await browser.storage.session.remove(key);
    return { ok: false };
  }
}

browser.runtime.onMessage.addListener((request, sender, reply) => {
  if (request?.type !== "zero:download" || sender.id !== browser.runtime.id) return false;

  (async () => {
    if (request.stream) {
      try {
        reply(await openTransfer(request, sender));
      } catch {
        reply({ ok: false });
      }
      return;
    }

    const item = ZeroMedia.directMedia(request.url, request.kind);
    if (!item) {
      reply({ ok: false });
      return;
    }

    try {
      const id = await browser.downloads.download({
        url: item.url,
        filename: ZeroMedia.filenameFor(item),
        conflictAction: "uniquify",
        ...(sender.tab?.incognito || request.incognito === true ? { incognito: true } : {})
      });
      reply({ ok: Number.isInteger(id) });
    } catch {
      reply({ ok: false });
    }
  })();

  return true;
});
