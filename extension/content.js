/* global ZeroMedia, ZeroRecording */
(() => {
  if (globalThis.zeroMediaPickerLoaded) return;
  globalThis.zeroMediaPickerLoaded = true;

  const { directMedia, kindFor, parseURL, siteFor } = ZeroMedia;
  const videoSelector = "video, shreddit-player";
  const mediaSelector = `img, ${videoSelector}, [role='img'][style]`;
  const getMessage = (key, args) => browser.i18n.getMessage(key, args);
  const site = siteFor(location.hostname);
  let picking = false;
  let currentPanel;

  function makeItem(url, kind, options) {
    return directMedia(url, kind, document.baseURI, options);
  }

  function unique(items) {
    const seen = new Set();
    return items.filter((item) => {
      if (!item || seen.has(item.url)) return false;
      seen.add(item.url);
      return true;
    });
  }

  function loadedXVideos(element) {
    const poster = parseURL(element.getAttribute("poster"), document.baseURI);
    if (poster?.hostname !== "pbs.twimg.com") return [];
    const match = poster.pathname.match(/^\/(ext_tw_video|amplify_video|tweet_video)_thumb\/([\w-]+)(?:\/|\.)/);
    if (!match) return [];

    const [, family, id] = match;
    const prefix = `/${family}/${id}`;
    return performance.getEntriesByType("resource").flatMap(({ name }) => {
      const url = parseURL(name);
      if (url?.hostname !== "video.twimg.com" || kindFor(url) !== "video" ||
          !(url.pathname.startsWith(prefix + "/") || url.pathname === prefix + ".mp4")) {
        return [];
      }
      return [makeItem(url.href, "video")];
    });
  }

  function playerOf(element) {
    if (element instanceof HTMLVideoElement) return element;
    if (!element.matches("shreddit-player")) return null;

    const shadow = element.openOrClosedShadowRoot || element.shadowRoot;
    return element.querySelector("video") || shadow?.querySelector("video") || null;
  }

  function loadedRedditVideos(element, player) {
    const candidates = [element.getAttribute("src"), player?.currentSrc, player?.poster];
    const sources = candidates.map((value) => parseURL(value, document.baseURI));
    const source = sources.find((url) => url?.hostname === "v.redd.it");
    const id = source?.pathname.match(/^\/([\da-z]+)\//i)?.[1];
    if (!id) return [];

    return performance.getEntriesByType("resource").flatMap(({ name }) => {
      const url = parseURL(name);
      if (url?.hostname !== "v.redd.it" || !url.pathname.startsWith(`/${id}/`) ||
          !/\/DASH_\d+\.mp4$/i.test(url.pathname)) return [];
      return [makeItem(url.href, "video")];
    });
  }

  function itemsFrom(element) {
    if (!element?.isConnected) return [];
    if (element.matches(videoSelector)) {
      const player = playerOf(element);
      if (player?.mediaKeys) return [];
      const options = { label: element.getAttribute("aria-label") };
      const files = [player?.currentSrc, player?.getAttribute("src"), element.getAttribute("src")].map(
        (url) => makeItem(url, "video", options)
      );
      for (const source of (player || element).querySelectorAll("source[src]")) {
        files.push(makeItem(source.getAttribute("src"), "video", {
          ...options, type: source.type
        }));
      }
      if (element.matches("shreddit-player")) {
        files.push(makeItem(element.getAttribute("fallback-url"), "video", options));
      }
      if (site === "x" && !files.some(Boolean)) files.push(...loadedXVideos(element));
      if (site === "reddit" && !files.some(Boolean)) files.push(...loadedRedditVideos(element, player));
      return unique(files);
    }

    if (element.localName === "img") {
      return unique([makeItem(element.currentSrc || element.getAttribute("src"), "image", {
        label: element.alt
      })]);
    }

    if (element.matches("[role='img'][style]")) {
      const background = getComputedStyle(element).backgroundImage;
      const match = background.match(/^url\(["']?(.*?)["']?\)$/);
      return match ? unique([makeItem(match[1], "image", {
        label: element.getAttribute("aria-label")
      })]) : [];
    }

    const href = element.getAttribute("href");
    const url = parseURL(href, document.baseURI);
    return url ? unique([makeItem(href, kindFor(url), { label: element.textContent })]) : [];
  }

  function declaredVideos(title) {
    const items = [];
    for (const script of document.head.querySelectorAll('script[type="application/ld+json"]')) {
      if (script.textContent.length > 250_000) continue;
      let data;
      try {
        data = JSON.parse(script.textContent);
      } catch {
        continue;
      }
      const entries = Array.isArray(data) ? data : data?.["@graph"] || [data];
      if (!Array.isArray(entries)) continue;
      for (const entry of entries) {
        const video = entry?.["@type"] === "VideoObject" ? entry : entry?.video;
        if (video?.["@type"] !== "VideoObject") continue;
        const url = parseURL(video.contentUrl, document.baseURI);
        if (url && kindFor(url) === "video") {
          items.push(makeItem(url.href, "video", { label: video.name || title }));
        }
      }
    }
    return items;
  }

  function metadataItems() {
    const meta = (property) =>
      document.head?.querySelector(`meta[property="${property}"]`)?.content;

    const declared = parseURL(meta("og:url"), document.baseURI);
    const pathname = (path) => path.replace(/\/$/, "");
    if (!declared || siteFor(declared.hostname) !== site) return [];
    if (site === "web" && declared.origin !== location.origin) return [];
    if (pathname(declared.pathname) !== pathname(location.pathname)) return [];
    if (site === "youtube" && declared.searchParams.get("v") !==
        new URLSearchParams(location.search).get("v")) return [];

    const onPost = site === "web" ||
      (site === "instagram" && /^\/(?:p|reel|tv)\//.test(location.pathname)) ||
      (site === "x" && /\/status\/\d+/.test(location.pathname)) ||
      (site === "reddit" && /\/comments\//.test(location.pathname)) ||
      (site === "youtube" && /^\/(?:watch$|shorts\/)/.test(location.pathname));
    if (!onPost) return [];

    const title = meta("og:title");
    const items = [
      makeItem(meta("og:image:secure_url") || meta("og:image"), "image", {
        label: title, detail: "pageImage"
      })
    ];

    const declaredVideo = meta("og:video:secure_url") || meta("og:video:url") || meta("og:video");
    const type = meta("og:video:type");
    const videoURL = parseURL(declaredVideo, document.baseURI);
    if (videoURL && (type?.startsWith("video/") || kindFor(videoURL) === "video")) {
      items.push(makeItem(videoURL.href, "video", { label: title, type }));
    }

    return unique([...items, ...declaredVideos(title)]);
  }

  function visibleBox(element) {
    const box = element.getBoundingClientRect();
    return box.width >= 70 && box.height >= 52 && box.right > 0 &&
      box.bottom > 0 && box.left < innerWidth && box.top < innerHeight;
  }

  function scan() {
    const items = [];
    for (const element of document.querySelectorAll(mediaSelector)) {
      if (visibleBox(element)) items.push(...itemsFrom(element));
      if (items.length >= 36) break;
    }
    const all = unique([...metadataItems(), ...items]);
    return { picking, site, items: all.slice(0, 24) };
  }

  function create(tag, text) {
    const element = document.createElement(tag);
    if (text) element.textContent = text;
    return element;
  }

  function downloadButton(item, status) {
    const button = create("button", getMessage("download"));
    button.type = "button";
    button.addEventListener("click", async (event) => {
      if (!event.isTrusted) return;
      button.disabled = true;
      status.textContent = getMessage("starting");
      try {
        const result = await browser.runtime.sendMessage({
          type: "zero:download", url: item.url, kind: item.kind
        });
        status.textContent = getMessage(result?.ok ? "started" : "downloadError");
      } catch {
        status.textContent = getMessage("downloadError");
      } finally {
        button.disabled = false;
      }
    });
    return button;
  }

  function recordingButton(video, status, signal) {
    const button = create("button", getMessage("recordVideo"));
    button.type = "button";
    let finish;

    button.addEventListener("click", async (event) => {
      if (!event.isTrusted) return;
      if (finish) {
        button.disabled = true;
        finish.abort();
        return;
      }

      finish = new AbortController();
      status.textContent = getMessage("recordStarting");
      button.disabled = true;
      try {
        const blob = await ZeroRecording.record(video, {
          signal,
          finishSignal: finish.signal,
          onStart: () => {
            status.textContent = getMessage("recordRunning");
            button.textContent = getMessage("recordFinish");
            button.disabled = false;
          }
        });
        ZeroRecording.save(blob, document.title);
        status.textContent = getMessage("recordSaved");
      } catch {
        status.textContent = getMessage("recordError");
      } finally {
        finish = undefined;
        button.textContent = getMessage("recordVideo");
        button.disabled = false;
      }
    });
    return button;
  }

  const dialogStyle = `
    :host { all: initial; color-scheme: dark; }
    dialog {
      box-sizing: border-box; position: fixed; inset: auto; margin: 0; padding: 0;
      width: min(350px, calc(100vw - 24px)); max-height: calc(100vh - 24px);
      border: 1px solid #565169; border-radius: 16px; background: #1b1823;
      color: #f8f5ff; font: 15px/1.45 system-ui, sans-serif;
      box-shadow: 0 16px 56px #10081d82;
    }
    dialog::backdrop { background: #110c1e25; }
    .panel { padding: 16px; }
    header, .row { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
    h2 { margin: 0; font-size: 17px; }
    .row { padding: 10px 0; border-top: 1px solid #41394d; }
    .row:first-of-type { margin-top: 12px; }
    button {
      box-sizing: border-box; padding: 7px 12px; min-height: 38px; border: 1px solid transparent;
      border-radius: 8px; background: #cfbcff; color: #21123a; font: inherit;
      font-weight: 700; white-space: nowrap; cursor: pointer;
    }
    button:hover { background: #e3d7ff; }
    button:focus-visible { outline: 2px solid #fff; outline-offset: 2px; }
    button:disabled { opacity: .72; cursor: wait; }
    .close { background: transparent; border-color: #635a74; color: #f8f5ff; font-size: 20px;
      padding: 2px 10px; min-width: 38px; }
    .close:hover, .stop:hover { background: #342b43; }
    .stop { background: transparent; border-color: #635a74; color: #f8f5ff; margin-top: 6px; }
    .description { min-width: 0; overflow-wrap: anywhere; }
    small, p { color: #d6ccdf; }
    small { display: block; margin-top: 3px; }
    p { margin: 10px 0 4px; }
    p:empty { margin: 0; }
  `;

  function removePanel() {
    if (!currentPanel) return;
    const { host, dialog, closed } = currentPanel;
    currentPanel = undefined;
    closed.abort();
    dialog.close();
    host.remove();
  }

  function showPanel(event, element, items, player) {
    removePanel();
    const host = create("zero-media-picker");
    const root = host.attachShadow({ mode: "closed" });
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(dialogStyle);
    root.adoptedStyleSheets = [sheet];

    const dialog = create("dialog");
    const panel = create("div");
    panel.className = "panel";
    const header = create("header");
    const heading = create("h2", getMessage("pickerHeading"));
    heading.id = "zero-picker-title";
    dialog.setAttribute("aria-labelledby", heading.id);
    dialog.lang = browser.i18n.getUILanguage();
    const close = create("button", "×");
    close.className = "close";
    close.type = "button";
    close.setAttribute("aria-label", getMessage("close"));
    close.addEventListener("click", removePanel);
    header.append(heading, close);
    panel.append(header);

    const status = create("p");
    status.setAttribute("role", "status");
    const closed = new AbortController();
    for (const item of items) {
      const row = create("div");
      row.className = "row";
      const description = create("div");
      description.className = "description";
      const label = [getMessage(item.kind), item.format].filter(Boolean).join(" · ");
      description.append(create("strong", label));
      if (item.label) description.append(create("small", item.label));
      if (item.detail) description.append(create("small", getMessage(item.detail)));
      row.append(description, downloadButton(item, status));
      panel.append(row);
    }

    if (ZeroRecording.available(player)) {
      const row = create("div");
      row.className = "row";
      row.append(create("small", getMessage("recordHint")), recordingButton(player, status, closed.signal));
      panel.append(row);
    } else if (!items.length) {
      panel.append(create("p", getMessage("streamUnavailable")));
      if (player?.currentSrc && !player.mediaKeys && !player.videoWidth) {
        panel.append(create("p", getMessage("playFirst")));
      }
    }
    const stop = create("button", getMessage("stopPicker"));
    stop.className = "stop";
    stop.type = "button";
    stop.addEventListener("click", () => setPicking(false));
    panel.append(status, stop);

    dialog.addEventListener("close", () => {
      if (currentPanel?.host === host) removePanel();
    });
    dialog.addEventListener("click", (click) => {
      if (click.target === dialog) {
        const bounds = dialog.getBoundingClientRect();
        if (click.clientX < bounds.left || click.clientX >= bounds.right ||
            click.clientY < bounds.top || click.clientY >= bounds.bottom) removePanel();
      }
    });
    dialog.append(panel);
    root.append(dialog);
    currentPanel = { host, dialog, closed };
    document.documentElement.append(host);
    dialog.showModal();

    const origin = element.getBoundingClientRect();
    const x = event.detail ? event.clientX : origin.left;
    const y = event.detail ? event.clientY + 10 : origin.bottom + 8;
    const positionDialog = () => {
      const { width, height } = dialog.getBoundingClientRect();
      dialog.style.left = `${Math.max(12, Math.min(x, innerWidth - width - 12))}px`;
      dialog.style.top = `${Math.max(12, Math.min(y, innerHeight - height - 12))}px`;
    };
    positionDialog();
    const resize = new ResizeObserver(positionDialog);
    resize.observe(dialog);
    closed.signal.addEventListener("abort", () => resize.disconnect(), { once: true });
    (panel.querySelector(".row button") || close).focus();
  }

  function setPicking(value) {
    picking = value;
    if (!picking) removePanel();
    return { picking, site };
  }

  function findSelection(event) {
    const path = event.composedPath().filter((node) => node instanceof Element);
    const player = path.find((node) => node.matches(videoSelector));
    if (player) return player;

    const feed = event.detail && ["instagram", "x", "reddit", "youtube"].includes(site);
    const layers = feed ? document.elementsFromPoint(event.clientX, event.clientY) : [];
    // Social feeds can position a poster or click target over the actual player.
    const coveredPlayer = layers.find((node) => node.matches(videoSelector) && visibleBox(node));
    if (coveredPlayer) return coveredPlayer;

    const element = path.find((node) => node.matches(mediaSelector));
    if (element) return element;

    const link = path.find((node) => node.matches("a[href]"));
    if (link && itemsFrom(link).length) return link;

    return layers.find((node) => node.matches(mediaSelector) && visibleBox(node)) || null;
  }

  document.addEventListener("click", (event) => {
    if (!picking || !event.isTrusted || event.button !== 0 ||
        event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (currentPanel && event.composedPath().includes(currentPanel.host)) return;

    const selection = findSelection(event);
    if (!selection) return;
    const video = selection.matches(videoSelector);
    const player = video ? playerOf(selection) : null;
    let items = itemsFrom(selection);
    if (video && !player?.mediaKeys && !items.length) {
      const visibleVideos = [...document.querySelectorAll(videoSelector)].filter(visibleBox);
      if (visibleVideos.length === 1 && visibleVideos[0] === selection) {
        items = metadataItems().filter((item) => item.kind === "video");
      }
    }
    if (!items.length && !video) return;

    event.preventDefault();
    event.stopImmediatePropagation();
    showPanel(event, selection, items.slice(0, 6), player);
  }, { capture: true });

  document.addEventListener("keydown", (event) => {
    if (picking && event.key === "Escape" && !currentPanel && !event.defaultPrevented) {
      setPicking(false);
    }
  });

  browser.runtime.onMessage.addListener((request, sender, reply) => {
    if (sender.id !== browser.runtime.id) return;
    if (request?.type === "zero:scan") reply(scan());
    if (request?.type === "zero:pick") reply(setPicking(request.enabled === true));
  });
})();
