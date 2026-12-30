const getMessage = (key, args) => browser.i18n.getMessage(key, args);
const siteLabel = document.querySelector("#site");
const picker = document.querySelector("#picker");
const refresh = document.querySelector("#refresh");
const hint = document.querySelector("#hint");
const state = document.querySelector("#state");
const list = document.querySelector("#media");
const studio = document.querySelector("#studio");
let tab;
let picking = false;

document.documentElement.lang = browser.i18n.getUILanguage();
for (const element of document.querySelectorAll("[data-message]")) {
  element.textContent = getMessage(element.dataset.message);
}

function updatePicker(enabled) {
  picking = enabled;
  picker.textContent = getMessage(picking ? "stopPicker" : "startPicker");
  picker.setAttribute("aria-pressed", String(picking));
  hint.textContent = getMessage(picking ? "pickerOn" : "pickerHelp");
}

function render(items) {
  const fragment = document.createDocumentFragment();

  for (const item of items) {
    const kind = getMessage(item.kind);
    const row = document.createElement("li");
    row.dataset.kind = item.kind;
    const description = document.createElement("div");
    description.className = "item-text";
    const title = document.createElement("span");
    title.textContent = [kind, item.format].filter(Boolean).join(" · ");
    description.append(title);

    for (const text of [item.label, item.detail && getMessage(item.detail)]) {
      if (!text) continue;
      const detail = document.createElement("small");
      detail.textContent = text;
      description.append(detail);
    }

    const button = document.createElement("button");
    button.type = "button";
    button.textContent = getMessage("download");
    button.setAttribute("aria-label", getMessage("downloadNamed", [item.label || kind]));
    button.addEventListener("click", async () => {
      button.disabled = true;
      state.textContent = getMessage("starting");
      try {
        const result = await browser.runtime.sendMessage({
          type: "zero:download", url: item.url, kind: item.kind, stream: item.stream,
          manifest: item.manifest, sourceTab: tab.id, incognito: tab.incognito
        });
        state.textContent = getMessage(result?.transfer ? "transferOpened" :
          result?.ok ? "started" : "downloadError");
      } catch {
        state.textContent = getMessage("downloadError");
      } finally {
        button.disabled = false;
      }
    });
    row.append(description, button);
    fragment.append(row);
  }

  list.replaceChildren(fragment);
}

async function scan() {
  refresh.disabled = true;
  state.textContent = getMessage("scanning");
  try {
    let result;
    try {
      result = await browser.tabs.sendMessage(tab.id, { type: "zero:scan" });
    } catch {
      // activeTab is granted when the user opens the toolbar popup.
    }
    if (!result) {
      await browser.scripting.executeScript({
        target: { tabId: tab.id }, files: ["media.js", "content.js"]
      });
      result = await browser.tabs.sendMessage(tab.id, { type: "zero:scan" });
    }

    updatePicker(result.picking);
    siteLabel.textContent = getMessage(result.site);
    studio.hidden = result.site !== "youtube";
    if (!studio.hidden) {
      const id = result.youtubeVideo;
      const onVideo = typeof id === "string" && /^[\w-]{11}$/.test(id);
      studio.href = onVideo ? `https://studio.youtube.com/video/${id}/edit` : "https://studio.youtube.com/";
      studio.textContent = getMessage(onVideo ? "studioVideo" : "studio");
    }
    render(result.items);
    state.textContent = result.items.length ? "" : getMessage("noMedia");
    picker.disabled = false;
    refresh.disabled = false;
  } catch {
    list.replaceChildren();
    picker.disabled = true;
    state.textContent = getMessage("cannotAccess");
  }
}

picker.addEventListener("click", async () => {
  picker.disabled = true;
  try {
    const result = await browser.tabs.sendMessage(tab.id, {
      type: "zero:pick", enabled: !picking
    });
    updatePicker(result.picking);
    if (picking) window.close();
  } catch {
    state.textContent = getMessage("cannotAccess");
  } finally {
    picker.disabled = false;
  }
});

refresh.addEventListener("click", scan);
updatePicker(false);

(async () => {
  try {
    [tab] = await browser.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id) throw new Error("No active tab");
    await scan();
  } catch {
    state.textContent = getMessage("cannotAccess");
  }
})();
