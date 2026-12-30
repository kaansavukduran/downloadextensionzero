/* global ZeroMedia */
(() => {
  if (globalThis.zeroMediaPickerLoaded) return;
  globalThis.zeroMediaPickerLoaded = true;

  const { directMedia, kindFor, parseURL, siteFor, streamMedia } = ZeroMedia;
  const videoSelector = "video, shreddit-player";
  const mediaSelector = `img, ${videoSelector}, [role='img'][style]`;
  const getMessage = (key, args) => browser.i18n.getMessage(key, args);
  const site = siteFor(location.hostname);
  let picking = false;
  let currentPanel;
  const recentResources = new Set();
  if (["x", "reddit"].includes(site)) {
    const observer = new PerformanceObserver((list) => {
      for (const { name } of list.getEntries()) {
        if (!ZeroMedia.streamURL(name, site) || recentResources.has(name)) continue;
        if (recentResources.size >= 100) recentResources.delete(recentResources.values().next().value);
        recentResources.add(name);
      }
    });
    observer.observe({ type: "resource", buffered: true });
    window.addEventListener("pagehide", (event) => {
      if (!event.persisted) observer.disconnect();
    });
  }

  function makeItem(url, kind, options) {
    if (kind === "video") {
      const stream = streamMedia(url, site, document.baseURI, options);
      if (stream) return stream;
    }

    const item = directMedia(url, kind, document.baseURI, options);
    return item?.detail === "mayBeSilent" ? null : item;
  }

  function unique(items) {
    const seen = new Set();
    return items.filter((item) => {
      if (!item) return false;
      const key = `${item.stream || "direct"}:${item.url}`;
      if (seen.has(key)) return false;
      seen.add(key);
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
    return [...recentResources].flatMap((name) => {
      const url = parseURL(name);
      if (url?.hostname !== "video.twimg.com" ||
          !(kindFor(url) === "video" || streamMedia(url.href, site)) ||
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

    return [...recentResources].flatMap((name) => {
      const url = parseURL(name);
      if (url?.hostname !== "v.redd.it" || !url.pathname.startsWith(`/${id}/`) ||
          !streamMedia(url.href, site)) return [];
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
        for (const attr of ["playback-hls-url", "playback-dash-url", "fallback-url"]) {
          files.push(makeItem(element.getAttribute(attr), "video", options));
        }
      }
      if (site === "x") files.push(...loadedXVideos(player || element));
      if (site === "reddit") files.push(...loadedRedditVideos(element, player));
      const order = (item) => {
        if (item.stream === "dash" || item.stream === "hls") return 0;
        return item.stream ? 1 : 2;
      };
      return unique(files).sort((a, b) => order(a) - order(b));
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

  function instagramVideos(title) {
    if (site !== "instagram") return [];
    const shortcode = location.pathname.match(/^\/(?:p|reel|tv)\/([\w-]+)(?:\/|$)/)?.[1];
    if (!shortcode) return [];

    const items = [];
    for (const script of document.querySelectorAll('script[type="application/json"]')) {
      const text = script.textContent;
      if (text.length > 1_000_000 || !text.includes(shortcode)) continue;
      let payload;
      try {
        payload = JSON.parse(text);
      } catch {
        continue;
      }

      const pending = [payload];
      let remaining = 20_000;
      while (pending.length && remaining-- > 0) {
        const node = pending.pop();
        if (!node || typeof node !== "object") continue;
        if (node.code === shortcode || node.shortcode === shortcode) {
          const manifest = node.video_dash_manifest || node.dash_info?.video_dash_manifest;
          items.push(ZeroMedia.inlineDash(manifest, site, { label: title }));
          if (Array.isArray(node.video_versions)) {
            for (const version of node.video_versions) {
              if (version && ZeroMedia.streamURL(version.url, site)) {
                items.push(makeItem(version.url, "video", { label: title }));
              }
            }
          }
        }
        for (const child of Object.values(node)) {
          if (child && typeof child === "object") pending.push(child);
        }
      }
    }
    return items;
  }

  function metadataItems() {
    const meta = (property) =>
      document.head?.querySelector(`meta[property="${property}"]`)?.content;

    const declared = parseURL(meta("og:url"), document.baseURI);
    const title = meta("og:title");
    const instagram = instagramVideos(title);
    const pathname = (path) => path.replace(/\/$/, "");
    if (!declared || siteFor(declared.hostname) !== site) return unique(instagram);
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

    return unique([...items, ...declaredVideos(title), ...instagram]);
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
    const watchId = site === "youtube" &&
      (new URLSearchParams(location.search).get("v") ||
        location.pathname.match(/^\/(?:shorts|embed)\/([\w-]+)(?:\/|$)/)?.[1]);
    const youtubeVideo = /^[\w-]{11}$/.test(watchId || "") ? watchId : "";
    return { picking, site, youtubeVideo, items: all.slice(0, 24) };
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
          type: "zero:download", url: item.url, kind: item.kind, stream: item.stream, manifest: item.manifest
        });
        status.textContent = getMessage(result?.transfer ? "transferOpened" :
          result?.ok ? "started" : "downloadError");
      } catch {
        status.textContent = getMessage("downloadError");
      } finally {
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

  function showPanel(event, element, items) {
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

    if (!items.length) panel.append(create("p", getMessage("streamUnavailable")));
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
      const visibleVideos = [...document.querySelectorAll(videoSelector)].filter((element) =>
        visibleBox(element) && !element.parentElement?.closest("shreddit-player"));
      if (visibleVideos.length === 1 &&
          (visibleVideos[0] === selection || (player && playerOf(visibleVideos[0]) === player))) {
        items = metadataItems().filter((item) => item.kind === "video");
      }
    }
    if (!items.length && !video) return;

    event.preventDefault();
    event.stopImmediatePropagation();
    showPanel(event, selection, items.slice(0, 6));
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
