/* global ZeroMedia */
browser.runtime.onMessage.addListener((request, sender, reply) => {
  if (request?.type !== "zero:download" || sender.id !== browser.runtime.id) return false;

  (async () => {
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
