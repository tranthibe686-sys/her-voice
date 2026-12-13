// 妳的聲音 2.0 — Phase 4
// One page, views switched by the URL hash (#/home … #/item/<id>). The single <audio> element lives outside the views,
// so changing pages never interrupts playback. Data: `items` (+ cover_path, memory_date, deleted_at), `comments`, `favorites`, `playlists`, `playlist_items`, `notes`, and the `voices` bucket.
// Deleting moves things to 最近刪除 (deleted_at); only rows already there can be removed for good.
(() => {
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => Array.from(document.querySelectorAll(s));
  const KIND = {
    voice: { label: "錄音", chip: "錄音" },
    cover: { label: "她唱的歌", chip: "她唱的" },
    fav:   { label: "喜歡的歌", chip: "喜歡的歌" },
  };
  const ICON_PLAY = '<path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z"/>';
  const ICON_PAUSE = '<rect x="6" y="5" width="4" height="14" rx="1.2"/><rect x="14" y="5" width="4" height="14" rx="1.2"/>';
  const ICON_VOL = '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18 6a8.5 8.5 0 0 1 0 12"/>';
  const ICON_VOL_LOW = '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/>';
  const ICON_MUTED = '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M16 9.5l5 5M21 9.5l-5 5"/>';
  const ICON_LINK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4h6v6"/><path d="M20 4l-9 9"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>';
  const ICON_TRASH = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16"/><path d="M10 11v6M14 11v6"/><path d="M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12"/><path d="M9 7V4h6v3"/></svg>';
  const MAX_BYTES = 50 * 1024 * 1024;
  const BUCKET = "voices";
  const MIME_BY_EXT = { m4a: "audio/mp4", mp4: "audio/mp4", aac: "audio/aac", mp3: "audio/mpeg", wav: "audio/wav", ogg: "audio/ogg", opus: "audio/ogg", flac: "audio/flac", webm: "audio/webm", mov: "video/quicktime" };
  const ROUTES = ["home", "library", "memory", "notes", "profile", "item"];
  const ROUTE_TITLE = { home: "妳的聲音", library: "收藏 · 妳的聲音", memory: "回憶 · 妳的聲音", notes: "紙條 · 妳的聲音", profile: "設定 · 妳的聲音", item: "回憶 · 妳的聲音" };
  const RECENT_MAX = 20;
  const MAX_IMAGE_BYTES = 30 * 1024 * 1024;
  const COVER_PX = 900;
  // album-cover colour pairs, all from the 2.0 palette family
  const COVERS = [
    ["#E9D8D7", "#B78387"], ["#B78387", "#493B3B"], ["#D9C3BC", "#8F6F6C"], ["#EADBD0", "#B99A8B"],
    ["#C9A6A6", "#6E5555"], ["#E2CFC9", "#9E7A7C"], ["#8A6A6A", "#3A2F2F"], ["#DCC9C4", "#B78387"],
  ];

  const store = {
    get: (k) => { try { return localStorage.getItem(k) || ""; } catch { return ""; } },
    set: (k, v) => { try { localStorage.setItem(k, v); } catch {} },
    del: (k) => { try { localStorage.removeItem(k); } catch {} },
  };

  let sb = null;
  let items = [];        // everything not in the trash
  let trashed = [];      // items moved to 最近刪除
  let comments = [];
  let favorites = [];
  let playlists = [];
  let plItems = [];
  let paperNotes = [];
  let playlistId = null; // the playlist shown in the library, if any
  let loaded = false;
  let filter = "all";
  let current = null;
  let repeat = false;
  let confirmingId = null;
  let confirmingCmt = null;
  let confirmingNote = null;
  let confirmingPurge = null;

  const audio = $("#audio");
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");

  // ---------- helpers ----------
  const fmtTime = (s) => {
    if (!isFinite(s) || s < 0) s = 0;
    s = Math.round(s);
    const m = Math.floor(s / 60), r = s % 60;
    return m + ":" + String(r).padStart(2, "0");
  };
  const fmtDate = (iso) => {
    const d = new Date(iso), now = new Date();
    const md = (d.getMonth() + 1) + "月" + d.getDate() + "日";
    return d.getFullYear() === now.getFullYear() ? md : d.getFullYear() + "年" + md;
  };
  const safeLink = (u) => {
    try { const x = new URL(String(u)); return x.protocol === "https:" || x.protocol === "http:" ? x.href : null; }
    catch { return null; }
  };
  const playable = (it) => !!it.file_path;
  const srcOf = (it) => sb.storage.from(BUCKET).getPublicUrl(it.file_path).data.publicUrl;
  const me = () => store.get("hv-who").trim().slice(0, 20);
  const isFav = (it) => !!it && favorites.some((f) => f.item_id === it.id && f.who === me());
  const plOf = (pid) => plItems.filter((p) => p.playlist_id === pid).sort((a, b) => a.position - b.position || new Date(a.added_at) - new Date(b.added_at));
  const visible = () => {
    if (playlistId) { const byId = new Map(items.map((i) => [i.id, i])); return plOf(playlistId).map((p) => byId.get(p.item_id)).filter(Boolean); }
    if (filter === "hearts") return items.filter(isFav);
    return filter === "all" ? items : items.filter((i) => i.kind === filter);
  };
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const isPlaying = () => !audio.paused && !audio.ended;
  const isCur = (it) => !!current && current.id === it.id;
  const hash = (s) => { let h = 0; for (const c of String(s)) h = (h * 31 + c.codePointAt(0)) >>> 0; return h; };
  const firstChar = (it) => (Array.from((it.title || "").replace(/^[\s\p{P}\p{S}]+/u, ""))[0]) || "聲";
  const kindOf = (it) => (KIND[it.kind] ? it.kind : "voice");
  const coverUrl = (it) => (it && it.cover_path && sb ? sb.storage.from(BUCKET).getPublicUrl(it.cover_path).data.publicUrl : "");
  // the day a memory belongs to: the memory date if one was set, otherwise the day it was added
  const dayOf = (it) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(it.memory_date || "");
    return m ? new Date(+m[1], +m[2] - 1, +m[3]) : new Date(it.created_at);
  };
  const byDay = (a, b) => dayOf(b) - dayOf(a) || new Date(b.created_at) - new Date(a.created_at);
  const commentsOf = (id) => comments.filter((c) => c.item_id === id);
  const itemHref = (it) => "#/item/" + encodeURIComponent(it.id);
  const todayStr = () => { const d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };

  function coverEl(it, size) {
    const c = el("div", "cover" + (size ? " " + size : ""));
    const pair = COVERS[hash(it.id) % COVERS.length];
    c.style.setProperty("--c1", pair[0]);
    c.style.setProperty("--c2", pair[1]);
    const u = coverUrl(it);
    if (u) {
      const img = el("img");
      img.alt = ""; img.loading = "lazy"; img.decoding = "async"; img.src = u;
      img.addEventListener("error", () => { img.remove(); c.classList.remove("has-img"); c.prepend(el("span", null, firstChar(it))); });
      c.classList.add("has-img");
      c.append(img);
    } else {
      c.append(el("span", null, firstChar(it)));
    }
    c.setAttribute("aria-hidden", "true");
    return c;
  }
  function badge(it) {
    const b = el("span", "play-badge");
    b.innerHTML = playable(it) ? '<svg viewBox="0 0 24 24" fill="currentColor">' + (isCur(it) && isPlaying() ? ICON_PAUSE : ICON_PLAY) + "</svg>" : ICON_LINK;
    return b;
  }
  // play, pause, or open the link — whatever makes sense for this item
  function activate(it) {
    if (!playable(it)) { const l = safeLink(it.link); if (l) window.open(l, "_blank", "noopener"); return; }
    if (isCur(it)) toggle(); else play(it);
  }

  // ---------- recently played (this device only) ----------
  const recentIds = () => { try { const a = JSON.parse(store.get("hv-recent") || "[]"); return Array.isArray(a) ? a : []; } catch { return []; } };
  function addRecent(id) {
    const a = recentIds().filter((x) => x !== id);
    a.unshift(id);
    store.set("hv-recent", JSON.stringify(a.slice(0, RECENT_MAX)));
  }

  // ---------- player ----------
  // Every control exists twice (mini bar + focus mode), so they are found by data-act / js-* classes, never by id.
  // There is still exactly one <audio> element; focus mode only shows it differently.
  const all = (s) => $$(s);
  const setText = (s, t) => all(s).forEach((e) => { e.textContent = t; });

  function setPlayIcons() {
    const playing = isPlaying();
    document.body.classList.toggle("is-playing", playing);
    $("#bigIcon").innerHTML = playing ? ICON_PAUSE : ICON_PLAY;
    all(".js-play-icon").forEach((s) => { s.innerHTML = playing ? ICON_PAUSE : ICON_PLAY; });
    all('[data-act="toggle"]').forEach((b) => b.setAttribute("aria-label", playing ? "暫停" : "播放"));
    $("#bigplay").setAttribute("aria-label", current ? (playing ? "暫停" : "播放") : "隨機聽一段她的聲音");
  }

  function setStatus(kind, title) {
    $("#npKind").textContent = kind;
    if (title != null) $("#npTitle").textContent = title;
    setText(".js-sub", kind);
    if (title != null) setText(".js-title", title);
  }

  function showNowPlaying() {
    if (!current) return;
    const kindLabel = (KIND[current.kind] || KIND.voice).label;
    const title = current.title || "沒有標題的聲音";
    $("#npKind").textContent = kindLabel;
    $("#npTitle").textContent = title;
    const n = $("#npNote");
    n.textContent = current.note || "";
    n.hidden = !current.note;
    setText(".js-title", title);
    setText(".js-sub", kindLabel + (current.added_by ? " · " + current.added_by : ""));
    setText(".js-char", firstChar(current));
    all(".js-note").forEach((e) => { e.textContent = current.note || ""; e.hidden = !current.note; });
    const pair = COVERS[hash(current.id) % COVERS.length];
    document.documentElement.style.setProperty("--now1", pair[0]);
    document.documentElement.style.setProperty("--now2", pair[1]);
    const u = coverUrl(current);
    document.documentElement.style.setProperty("--now-img", u ? 'url("' + u.replace(/["\\\n\r]/g, encodeURIComponent) + '")' : "none");
    document.body.classList.toggle("now-has-img", !!u);
    try {
      if ("mediaSession" in navigator) {
        const meta = { title, artist: current.added_by || "", album: "妳的聲音" };
        if (u) meta.artwork = [{ src: u, sizes: COVER_PX + "x" + COVER_PX, type: "image/jpeg" }];
        navigator.mediaSession.metadata = new MediaMetadata(meta);
      }
    } catch {}
    renderAll();
  }

  async function play(it) {
    if (!it || !playable(it)) return;
    if (!current || current.id !== it.id) {
      current = it;
      audio.src = srcOf(it);
      addRecent(it.id);
      showNowPlaying();
    }
    try { await audio.play(); }
    catch (e) {
      if (e && e.name === "NotAllowedError") return;
      setStatus("這段沒辦法在這個瀏覽器播放");
    }
  }

  function queue() {
    const q = visible().filter(playable);
    return q.length ? q : items.filter(playable);
  }
  function step(dir) {
    const q = queue();
    if (!q.length) return;
    const i = current ? q.findIndex((x) => x.id === current.id) : -1;
    play(q[(i + dir + q.length) % q.length]);
  }
  function shuffle() {
    const pool = items.filter((i) => playable(i) && i.kind !== "fav");
    const q = pool.length ? pool : items.filter(playable);
    if (!q.length) { setStatus("還沒有可以播放的聲音", "先放一段錄音進來吧"); return; }
    let pick = q[Math.floor(Math.random() * q.length)];
    if (q.length > 1 && current && pick.id === current.id) pick = q[(q.indexOf(pick) + 1) % q.length];
    play(pick);
  }
  function toggle() {
    if (!current) { shuffle(); return; }
    if (audio.paused) audio.play().catch(() => {}); else audio.pause();
  }
  function setRepeat(on) {
    repeat = on;
    all('[data-act="repeat"]').forEach((b) => b.setAttribute("aria-pressed", String(repeat)));
  }

  const ACTIONS = {
    toggle, shuffle,
    prev: () => step(-1),
    next: () => step(1),
    repeat: () => setRepeat(!repeat),
    mute: () => toggleMute(),
    focus: () => openFocus(),
    fav: () => toggleFav(current),
    close: () => closeFocus(),
  };
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-act]");
    if (b && ACTIONS[b.dataset.act]) ACTIONS[b.dataset.act]();
  });
  $("#bigplay").addEventListener("click", toggle);
  ["#shuffleHero", "#shuffleLib"].forEach((s) => $(s).addEventListener("click", shuffle));

  // progress (two sliders, one audio)
  let seeking = false;
  all(".js-seek").forEach((seek) => {
    seek.addEventListener("input", () => {
      seeking = true;
      if (isFinite(audio.duration)) setText(".js-tcur", fmtTime(seek.value / 1000 * audio.duration));
    });
    seek.addEventListener("change", () => {
      if (isFinite(audio.duration)) audio.currentTime = seek.value / 1000 * audio.duration;
      seeking = false;
    });
  });
  audio.addEventListener("timeupdate", () => {
    if (seeking) return;
    const d = audio.duration;
    setText(".js-tcur", fmtTime(audio.currentTime));
    const v = isFinite(d) && d > 0 ? Math.round(audio.currentTime / d * 1000) : 0;
    all(".js-seek").forEach((s) => { s.value = v; s.style.setProperty("--p", v / 10 + "%"); });
  });
  audio.addEventListener("loadedmetadata", () => {
    setText(".js-tdur", fmtTime(isFinite(audio.duration) ? audio.duration : (current && current.duration) || 0));
  });
  audio.addEventListener("play", () => { setPlayIcons(); renderAll(); });
  audio.addEventListener("pause", () => { setPlayIcons(); renderAll(); });
  audio.addEventListener("ended", () => {
    if (repeat) { audio.currentTime = 0; audio.play().catch(() => {}); return; }
    const q = queue();
    const i = current ? q.findIndex((x) => x.id === current.id) : -1;
    if (i >= 0 && i < q.length - 1) play(q[i + 1]); else setPlayIcons();
  });
  audio.addEventListener("error", () => {
    if (current) setStatus("這段沒辦法在這個瀏覽器播放");
  });
  try {
    if ("mediaSession" in navigator) {
      navigator.mediaSession.setActionHandler("play", () => audio.play().catch(() => {}));
      navigator.mediaSession.setActionHandler("pause", () => audio.pause());
      navigator.mediaSession.setActionHandler("previoustrack", () => step(-1));
      navigator.mediaSession.setActionHandler("nexttrack", () => step(1));
      navigator.mediaSession.setActionHandler("seekto", (d) => { if (d && isFinite(d.seekTime)) audio.currentTime = d.seekTime; });
    }
  } catch {}

  // volume — iPhone/iPad ignore audio.volume, so the slider is hidden there and the hardware buttons are used instead
  const volumeWorks = (() => { try { const a = document.createElement("audio"); a.volume = 0.5; return Math.abs(a.volume - 0.5) < 0.01; } catch { return false; } })();
  let lastVolume = 1;
  function setVolume(v, save) {
    v = Math.min(1, Math.max(0, v));
    audio.volume = v;
    audio.muted = v === 0;
    if (v > 0) lastVolume = v;
    all(".js-vol").forEach((r) => { r.value = Math.round(v * 100); r.style.setProperty("--p", Math.round(v * 100) + "%"); });
    all('[data-act="mute"]').forEach((b) => {
      b.setAttribute("aria-label", v === 0 ? "取消靜音" : "靜音");
      b.querySelector("svg").innerHTML = v === 0 ? ICON_MUTED : v < 0.5 ? ICON_VOL_LOW : ICON_VOL;
    });
    if (save) store.set("hv-volume", String(v));
  }
  function toggleMute() { setVolume(audio.volume > 0 && !audio.muted ? 0 : (lastVolume || 1), true); }
  if (volumeWorks) {
    const saved = parseFloat(store.get("hv-volume"));
    setVolume(isFinite(saved) ? saved : 1, false);
    all(".js-vol").forEach((r) => r.addEventListener("input", () => setVolume(r.value / 100, true)));
  } else {
    all(".js-vol-wrap").forEach((w) => { w.hidden = true; });
    all(".js-vol-hint").forEach((w) => { w.hidden = false; });
  }

  // focus listening mode
  const focusEl = $("#focus");
  let focusReturn = null;
  function openFocus() {
    if (!focusEl.hidden) return;
    focusReturn = document.activeElement;
    focusEl.hidden = false;
    document.body.classList.add("focus-open");
    requestAnimationFrame(() => focusEl.classList.add("in"));
    $("#closeFocus").focus({ preventScroll: true });
  }
  function closeFocus() {
    if (focusEl.hidden) return;
    focusEl.classList.remove("in");
    document.body.classList.remove("focus-open");
    const done = () => { focusEl.hidden = true; };
    if (reduce.matches) done(); else setTimeout(done, 300);
    if (focusReturn && focusReturn.focus) focusReturn.focus({ preventScroll: true });
  }
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !focusEl.hidden) { closeFocus(); return; }
    const t = e.target;
    const typing = t && (/^(INPUT|TEXTAREA|SELECT|BUTTON|A)$/.test(t.tagName) || t.isContentEditable);
    if ((e.key === " " || e.code === "Space") && !typing && !e.metaKey && !e.ctrlKey) { e.preventDefault(); toggle(); }
    if (!focusEl.hidden && !typing && isFinite(audio.duration)) {
      if (e.key === "ArrowRight") audio.currentTime = Math.min(audio.duration, audio.currentTime + 10);
      if (e.key === "ArrowLeft") audio.currentTime = Math.max(0, audio.currentTime - 10);
    }
  });
  // keep keyboard focus inside the focus-mode dialog
  focusEl.addEventListener("keydown", (e) => {
    if (e.key !== "Tab") return;
    const f = Array.from(focusEl.querySelectorAll("button, input")).filter((x) => !x.closest("[hidden]"));
    if (!f.length) return;
    if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
    else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
  });

  // ---------- routing ----------
  function parseRoute() {
    const m = location.hash.match(/^#\/([a-z]+)(?:\/([0-9A-Za-z-]{1,64}))?(\?.*)?$/);
    const valid = !!(m && ROUTES.includes(m[1]) && (m[1] === "item") === !!m[2]);
    const name = valid ? m[1] : "home";
    const params = new URLSearchParams(m && m[3] ? m[3].slice(1) : "");
    return { name, id: valid ? m[2] || "" : "", params, valid };
  }
  let lastRoute = null;
  let itemId = "";
  let navigatedInApp = false;
  function route() {
    const r = parseRoute();
    if (!r.valid) { try { history.replaceState(null, "", location.pathname + location.search + "#/home"); } catch {} }
    $$(".view").forEach((v) => { v.hidden = v.dataset.view !== r.name; });
    const navName = r.name === "item" ? "memory" : r.name;
    $$("[data-route]").forEach((a) => {
      if (a.dataset.route === navName) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
    });
    document.title = ROUTE_TITLE[r.name];
    const key = r.name + "/" + r.id;
    if (key !== lastRoute) window.scrollTo(0, 0);
    if (r.name === "item" && r.id !== itemId) { itemId = r.id; closeEditor(); confirmingCmt = null; setCmtMsg(""); }
    if (r.name === "item") renderDetail();
    lastRoute = key;
    if (r.name === "library" && r.params.get("add") === "1") {
      openAddPanel();
      try { history.replaceState(null, "", location.pathname + location.search + "#/library"); } catch {}
    }
  }
  window.addEventListener("hashchange", () => { navigatedInApp = true; route(); });

  // ---------- rendering ----------
  function setEmpty(title, text) {
    $("#emptyTitle").textContent = title;
    $("#emptyText").textContent = text;
    $("#empty").hidden = false;
  }

  function renderAll() {
    renderList();
    renderHome();
    renderMemory();
    renderNotes();
    renderStats();
    renderDetail();
    renderPaperNotes();
    renderTrash();
    renderFavButtons();
  }

  // LIBRARY
  $$("#filters button").forEach((b) => {
    b.addEventListener("click", () => {
      filter = b.dataset.f;
      playlistId = null;
      closePlForm();
      $$("#filters button").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
      renderList();
    });
  });

  function renderList() {
    const counts = { all: items.length, voice: 0, cover: 0, fav: 0, hearts: items.filter(isFav).length };
    items.forEach((i) => { if (counts[i.kind] != null) counts[i.kind]++; });
    Object.keys(counts).forEach((k) => { $("#n-" + k).textContent = counts[k]; });
    renderPlaylists();

    const list = $("#list");
    list.textContent = "";
    if (!sb || !loaded) return;
    const v = visible();
    $("#empty").hidden = v.length > 0;
    if (!v.length) {
      if (!items.length) setEmpty("這裡還很安靜", "放一段錄音、一首她唱的歌，或一首喜歡的歌進來。放進來之後，你們兩個打開都會看到。");
      else if (playlistId) setEmpty("這個歌單還是空的", "打開任何一段聲音的詳情頁，按「加入歌單」。");
      else if (filter === "hearts") setEmpty("還沒有最愛", "在喜歡的聲音旁邊按一下愛心 ♡，就會收進這裡。" + (me() ? "" : "（愛心會記在「我的」裡填的署名下。）"));
      else setEmpty("這一類還沒有東西", "換一個分類看看，或放一段新的進來。");
    }
    const playing = isPlaying();
    for (const it of v) {
      const li = el("li", "item");
      const cur = isCur(it);
      if (cur) li.classList.add("playing");

      const b = el("button", "item-cover" + (playable(it) ? "" : " link"));
      b.setAttribute("aria-label", playable(it) ? ((cur && playing ? "暫停 " : "播放 ") + (it.title || "")) : "打開歌曲連結 " + (it.title || ""));
      b.append(coverEl(it));
      b.firstChild.append(badge(it));
      b.addEventListener("click", () => activate(it));
      li.append(b);

      const body = el("div", "item-body");
      const tp = el("p", "item-title");
      const ta = el("a", null, it.title || "沒有標題的聲音");
      ta.href = itemHref(it);
      tp.append(ta);
      body.append(tp);
      const meta = el("p", "meta");
      const k = kindOf(it);
      meta.append(el("span", "chip k-" + k, KIND[k].chip));
      if (it.created_at) meta.append(el("span", null, fmtDate(dayOf(it))));
      if (it.duration) meta.append(el("span", "dur", fmtTime(it.duration)));
      if (it.added_by) meta.append(el("span", null, "由 " + it.added_by + " 放的"));
      const nc = commentsOf(it.id).length;
      if (nc) meta.append(el("span", null, nc + " 則留言"));
      body.append(meta);
      if (it.note) body.append(el("p", "note", it.note));
      const link = safeLink(it.link);
      if (link) {
        const a = el("a", "ext", "打開歌曲連結 ↗");
        a.href = link; a.target = "_blank"; a.rel = "noopener noreferrer";
        body.append(a);
      }
      li.append(body);

      const side = el("div", "item-side");
      if (playlistId) {
        const idx = v.indexOf(it);
        const row = el("div", "pl-move");
        const up = el("button", null, "↑"); up.setAttribute("aria-label", "往上移 " + (it.title || "")); up.disabled = idx === 0;
        const down = el("button", null, "↓"); down.setAttribute("aria-label", "往下移 " + (it.title || "")); down.disabled = idx === v.length - 1;
        const out = el("button", "pl-out", "移出");
        out.setAttribute("aria-label", "從歌單移出 " + (it.title || ""));
        up.addEventListener("click", () => movePl(it, -1));
        down.addEventListener("click", () => movePl(it, 1));
        out.addEventListener("click", () => removeFromPl(it));
        row.append(up, down, out);
        side.append(row);
        li.append(side);
        list.append(li);
        continue;
      }
      side.append(heartEl(it));
      if (confirmingId === it.id) {
        const c = el("div", "confirm");
        c.append(el("span", null, "刪掉這段？"));
        const yes = el("button", "yes", "刪除");
        const no = el("button", null, "留著");
        yes.addEventListener("click", () => trashItem(it));
        no.addEventListener("click", () => { confirmingId = null; renderList(); });
        c.append(yes, no);
        side.append(c);
      } else {
        const d = el("button", "del");
        d.setAttribute("aria-label", "刪除 " + (it.title || ""));
        d.innerHTML = ICON_TRASH;
        d.addEventListener("click", () => { confirmingId = it.id; renderList(); });
        side.append(d);
      }
      li.append(side);
      list.append(li);
    }
  }

  // HOME
  function albumEl(it) {
    const b = el("button", "album" + (isCur(it) ? " playing" : ""));
    b.setAttribute("aria-label", (playable(it) ? (isCur(it) && isPlaying() ? "暫停 " : "播放 ") : "打開連結 ") + (it.title || ""));
    const c = coverEl(it);
    c.append(badge(it));
    b.append(c, el("p", "album-title", it.title || "沒有標題的聲音"), el("p", "album-sub", KIND[kindOf(it)].label));
    b.addEventListener("click", () => activate(it));
    return b;
  }
  function rowEl(it) {
    const li = el("li", "row" + (isCur(it) ? " playing" : ""));
    const b = el("button", "row-btn");
    b.setAttribute("aria-label", (playable(it) ? "播放 " : "打開連結 ") + (it.title || ""));
    const c = coverEl(it, "md");
    const t = el("div");
    t.append(el("p", "row-title", it.title || "沒有標題的聲音"));
    t.append(el("p", "row-meta", KIND[kindOf(it)].label + (it.created_at ? " · " + fmtDate(dayOf(it)) : "") + (it.added_by ? " · " + it.added_by : "")));
    b.append(c, t);
    b.addEventListener("click", () => activate(it));
    li.append(b, el("span", "dur", it.duration ? fmtTime(it.duration) : ""));
    return li;
  }
  function renderHome() {
    const byId = new Map(items.map((i) => [i.id, i]));
    const recent = recentIds().map((id) => byId.get(id)).filter(Boolean).slice(0, 12);
    const shelf = $("#recent");
    shelf.textContent = "";
    recent.forEach((it) => shelf.append(albumEl(it)));
    $("#recentEmpty").hidden = recent.length > 0 || !loaded;

    const latest = $("#latest");
    latest.textContent = "";
    items.slice(0, 5).forEach((it) => latest.append(rowEl(it)));
  }

  // MEMORY — grouped by month of the memory date (or the day it was added), newest first
  function renderMemory() {
    const wrap = $("#timeline");
    wrap.textContent = "";
    if (!loaded) return;
    if (!items.length) { wrap.append(el("p", "quiet", "還沒有回憶。放進第一段聲音，時間軸就會開始。")); return; }
    const groups = new Map();
    for (const it of items.slice().sort(byDay)) {
      const d = dayOf(it);
      const key = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0");
      if (!groups.has(key)) groups.set(key, { d, list: [] });
      groups.get(key).list.push(it);
    }
    const EN = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
    for (const { d, list } of groups.values()) {
      const sec = el("section", "tl-month");
      const h = el("h2", null, d.getFullYear() + "年" + (d.getMonth() + 1) + "月");
      h.append(el("small", null, EN[d.getMonth()] + " " + d.getFullYear()));
      const ul = el("ul", "tl-list");
      for (const it of list) {
        const li = el("li", "tl-item" + (isCur(it) ? " playing" : ""));
        const b = el("button");
        b.setAttribute("aria-label", (playable(it) ? (isCur(it) && isPlaying() ? "暫停 " : "播放 ") : "打開連結 ") + (it.title || ""));
        const c = coverEl(it, "md");
        c.append(badge(it));
        b.append(c);
        b.addEventListener("click", () => activate(it));
        const t = el("div");
        const dd = dayOf(it);
        t.append(el("span", "tl-day", (dd.getMonth() + 1) + "/" + dd.getDate() + " · " + KIND[kindOf(it)].label + (it.added_by ? " · " + it.added_by : "")));
        const tp = el("p", "tl-title");
        const a = el("a", null, it.title || "沒有標題的聲音");
        a.href = itemHref(it);
        tp.append(a);
        t.append(tp);
        if (it.note) t.append(el("p", "tl-note", it.note));
        const nc = commentsOf(it.id).length;
        if (nc) t.append(el("p", "tl-cmt", nc + " 則留言"));
        li.append(b, t);
        ul.append(li);
      }
      sec.append(h, ul);
      wrap.append(sec);
    }
  }

  // DETAIL — one memory: cover, story, edit, comments
  const detailItem = () => items.find((i) => i.id === itemId) || null;
  function renderDetail() {
    if ($("#view-item").hidden) return;
    const it = detailItem();
    $("#detail").hidden = !it;
    $("#comments").hidden = !it;
    $("#itemMissing").hidden = !!it || !loaded;
    if (!it && loaded) $("#itemMissing p").firstChild.textContent = trashed.some((x) => x.id === itemId) ? "它在「最近刪除」裡，可以到「我的」還原。" : "它可能已經被刪除了。";
    if (!it) { if (loaded) $("#editPanel").hidden = true; return; }
    document.title = (it.title || "回憶") + " · 妳的聲音";
    const art = $("#detailArt");
    art.textContent = "";
    art.append(coverEl(it, "lg"));
    const k = kindOf(it);
    $("#itemKind").textContent = KIND[k].label;
    $("#itemTitle").textContent = it.title || "沒有標題的聲音";
    const d = dayOf(it);
    const meta = [d.getFullYear() + "年" + (d.getMonth() + 1) + "月" + d.getDate() + "日"];
    if (it.duration) meta.push(fmtTime(it.duration));
    if (it.added_by) meta.push("由 " + it.added_by + " 放的");
    $("#itemMeta").textContent = meta.join(" · ");
    const n = $("#itemNote");
    n.textContent = it.note || "";
    n.hidden = !it.note;
    const p = $("#itemPlay");
    p.hidden = !playable(it);
    p.textContent = isCur(it) && isPlaying() ? "暫停" : "播放這段";
    const link = safeLink(it.link);
    const l = $("#itemLink");
    l.hidden = !link;
    if (link) l.href = link;
    const who = favorites.filter((f) => f.item_id === it.id).map((f) => f.who || "沒有署名的人");
    $("#itemFavBy").hidden = !who.length;
    $("#itemFavBy").textContent = who.length ? "♥ " + who.join("、") + " 的最愛" : "";
    const inPls = playlists.filter((p) => plItems.some((x) => x.playlist_id === p.id && x.item_id === it.id));
    $("#itemPls").hidden = !inPls.length;
    $("#itemPls").textContent = inPls.length ? "在歌單：" + inPls.map((p) => p.name).join("、") : "";
    const sel = $("#plSelect");
    const keep = sel.value;
    sel.textContent = "";
    const avail = playlists.filter((p) => !inPls.includes(p));
    if (!playlists.length) { const o = el("option", null, "還沒有歌單，到「收藏」建立"); o.value = ""; sel.append(o); }
    else if (!avail.length) { const o = el("option", null, "已經在所有歌單裡"); o.value = ""; sel.append(o); }
    avail.forEach((p) => { const o = el("option", null, p.name); o.value = p.id; sel.append(o); });
    if (avail.some((p) => p.id === keep)) sel.value = keep;
    $("#plAdd").disabled = !avail.length;
    renderFavButtons();
    renderComments(it);
  }
  $("#itemPlay").addEventListener("click", () => { const it = detailItem(); if (it) activate(it); });
  $("#itemBack").addEventListener("click", () => { if (navigatedInApp && history.length > 1) history.back(); else location.hash = "#/memory"; });

  function renderComments(it) {
    const list = $("#cmtList");
    list.textContent = "";
    const cs = commentsOf(it.id);
    $("#cmtCount").textContent = cs.length ? String(cs.length) : "";
    $("#cmtEmpty").hidden = cs.length > 0;
    for (const c of cs) {
      const li = el("li", "cmt");
      const head = el("p", "cmt-head");
      head.append(el("strong", null, c.author || "沒有署名"), el("span", null, fmtDate(c.created_at) + " " + new Date(c.created_at).toLocaleTimeString("zh-TW", { hour: "2-digit", minute: "2-digit", hour12: false })));
      li.append(head, el("p", "cmt-body", c.body));
      if (confirmingCmt === c.id) {
        const box = el("div", "confirm");
        box.append(el("span", null, "刪掉這則留言？"));
        const yes = el("button", "yes", "刪除");
        const no = el("button", null, "留著");
        yes.addEventListener("click", () => removeComment(c));
        no.addEventListener("click", () => { confirmingCmt = null; renderDetail(); });
        box.append(yes, no);
        li.append(box);
      } else {
        const del = el("button", "cmt-del", "刪除");
        del.setAttribute("aria-label", "刪除這則留言");
        del.addEventListener("click", () => { confirmingCmt = c.id; renderDetail(); });
        li.append(del);
      }
      list.append(li);
    }
  }
  function setCmtMsg(t, err) { const m = $("#cmtMsg"); m.textContent = t; m.classList.toggle("err", !!err); }
  $("#cmtWho").value = store.get("hv-who");
  $("#cmtForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const it = detailItem();
    if (!sb || !it) return;
    const author = $("#cmtWho").value.trim().slice(0, 20);
    const body = $("#cmtBody").value.trim().slice(0, 500);
    if (!body) { setCmtMsg("先寫點什麼吧。", true); return; }
    const btn = $("#cmtSend");
    btn.disabled = true;
    try {
      const { error } = await sb.from("comments").insert({ item_id: it.id, author, body });
      if (error) { setCmtMsg("留言沒有送出，請再試一次。", true); return; }
      if (author) store.set("hv-who", author);
      $("#cmtBody").value = "";
      setCmtMsg("留好了 ♡");
      await loadComments();
      renderAll();
    } catch { setCmtMsg("出了點問題，請再試一次。", true); }
    finally { btn.disabled = false; }
  });
  async function removeComment(c) {
    confirmingCmt = null;
    const { error } = await sb.from("comments").delete().eq("id", c.id);
    if (error) { setCmtMsg("刪除失敗了，請稍後再試一次。", true); renderDetail(); return; }
    setCmtMsg("");
    await loadComments();
    renderAll();
  }

  // cover photos: centre-cropped to a square JPEG in the browser, so phones upload ~150 KB instead of a 5 MB photo
  function loadImage(file) {
    return new Promise((res, rej) => {
      const u = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => { URL.revokeObjectURL(u); res(img); };
      img.onerror = () => { URL.revokeObjectURL(u); rej(new Error("decode")); };
      img.src = u;
    });
  }
  async function makeCover(file) {
    if (file.size > MAX_IMAGE_BYTES) throw new Error("too-big");
    const img = await loadImage(file);
    const w = img.naturalWidth, h = img.naturalHeight, side = Math.min(w, h);
    if (!side) throw new Error("decode");
    const out = Math.min(COVER_PX, side);
    const cv = document.createElement("canvas");
    cv.width = cv.height = out;
    const ctx = cv.getContext("2d");
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, (w - side) / 2, (h - side) / 2, side, side, 0, 0, out, out);
    return new Promise((res, rej) => cv.toBlob((b) => (b ? res(b) : rej(new Error("encode"))), "image/jpeg", 0.85));
  }
  async function uploadCover(blob) {
    const path = "covers/" + newId() + ".jpg";
    const { error } = await sb.storage.from(BUCKET).upload(path, blob, { contentType: "image/jpeg", upsert: false });
    if (error) throw error;
    return path;
  }
  const coverError = (err) => (err && err.message === "too-big" ? "照片超過 30MB，請換一張。" :
    err && (err.message === "decode" || err.message === "encode") ? "這張照片讀不出來，請換成 JPG 或 PNG 再試。" : "封面上傳沒有成功，請再試一次。");

  // edit a memory: only title, description, memory date and cover can change
  let editCover = null; // null = unchanged, "remove", or a JPEG Blob
  let editPreviewUrl = "";
  function setEditMsg(t, err) { const m = $("#editMsg"); m.textContent = t; m.classList.toggle("err", !!err); }
  function setEditPreview(it) {
    const box = $("#editCoverPreview");
    box.textContent = "";
    if (editPreviewUrl) { URL.revokeObjectURL(editPreviewUrl); editPreviewUrl = ""; }
    if (editCover instanceof Blob) {
      editPreviewUrl = URL.createObjectURL(editCover);
      const c = el("div", "cover md has-img");
      const img = el("img"); img.alt = ""; img.src = editPreviewUrl;
      c.append(img);
      box.append(c);
    } else {
      box.append(coverEl(editCover === "remove" ? Object.assign({}, it, { cover_path: null }) : it, "md"));
    }
    const has = editCover instanceof Blob || (editCover !== "remove" && !!it.cover_path);
    $("#editCoverRemove").hidden = !has;
    $("#editCoverName").textContent = editCover instanceof Blob ? "已選新照片（儲存後生效）" : editCover === "remove" ? "會改回原本的顏色封面" : it.cover_path ? "目前的封面" : "還沒有封面照片";
  }
  function openEditor() {
    const it = detailItem();
    if (!it) return;
    editCover = null;
    $("#editTitle").value = it.title || "";
    $("#editDate").value = it.memory_date || "";
    $("#editDate").max = todayStr();
    $("#editNote").value = it.note || "";
    $("#editHint").textContent = "沒填日期的話，會用放進來的那天：" + fmtDate(it.created_at) + "。";
    setEditMsg("");
    setEditPreview(it);
    $("#editPanel").hidden = false;
    $("#itemEditBtn").hidden = true;
    requestAnimationFrame(() => $("#editPanel").scrollIntoView({ behavior: reduce.matches ? "auto" : "smooth", block: "start" }));
  }
  function closeEditor() {
    $("#editPanel").hidden = true;
    $("#itemEditBtn").hidden = false;
    editCover = null;
    if (editPreviewUrl) { URL.revokeObjectURL(editPreviewUrl); editPreviewUrl = ""; }
    $("#editCoverFile").value = "";
  }
  $("#itemEditBtn").addEventListener("click", openEditor);
  $("#editCancel").addEventListener("click", closeEditor);
  $("#editCoverPick").addEventListener("click", () => $("#editCoverFile").click());
  $("#editCoverFile").addEventListener("change", async () => {
    const f = $("#editCoverFile").files && $("#editCoverFile").files[0];
    $("#editCoverFile").value = "";
    const it = detailItem();
    if (!f || !it) return;
    setEditMsg("正在處理照片…");
    try { editCover = await makeCover(f); setEditMsg(""); }
    catch (err) { setEditMsg(coverError(err), true); }
    setEditPreview(it);
  });
  $("#editCoverRemove").addEventListener("click", () => { const it = detailItem(); if (!it) return; editCover = "remove"; setEditPreview(it); });
  $("#editForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const it = detailItem();
    if (!sb || !it) return;
    const title = $("#editTitle").value.trim().slice(0, 80);
    const note = $("#editNote").value.trim().slice(0, 500);
    const date = $("#editDate").value;
    if (!title) { setEditMsg("標題不能空白。", true); return; }
    if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) { setEditMsg("日期看起來不太對。", true); return; }
    const btn = $("#editSave");
    btn.disabled = true;
    try {
      const patch = { title, note, memory_date: date || null };
      if (editCover instanceof Blob) {
        setEditMsg("正在上傳封面…");
        try { patch.cover_path = await uploadCover(editCover); }
        catch (err) { setEditMsg(coverError(err), true); return; }
      } else if (editCover === "remove") patch.cover_path = null;
      const { data, error } = await sb.from("items").update(patch).eq("id", it.id).select("id");
      if (error || !data || !data.length) { setEditMsg("沒有存進去，請再試一次。" + (error && error.message ? "（" + error.message + "）" : ""), true); return; }
      closeEditor();
      await load();
      setCmtMsg("");
    } catch { setEditMsg("出了點問題，請再試一次。", true); }
    finally { btn.disabled = false; }
  });

  // NOTES — the messages already written on items
  function renderNotes() {
    const wrap = $("#notes");
    wrap.textContent = "";
    if (!loaded) return;
    const withNotes = items.filter((i) => (i.note || "").trim());
    $("#notesEmpty").hidden = withNotes.length > 0;
    for (const it of withNotes) {
      const card = el("article", "note-card");
      card.append(el("blockquote", null, it.note));
      const f = el("footer");
      const b = el("button", null, "♪ " + (it.title || "沒有標題的聲音"));
      b.addEventListener("click", () => activate(it));
      f.append(b, el("span", null, (it.added_by ? it.added_by + " · " : "") + fmtDate(it.created_at)));
      card.append(f);
      wrap.append(card);
    }
  }

  // PROFILE
  function renderStats() {
    const c = { voice: 0, cover: 0, fav: 0 };
    let secs = 0;
    items.forEach((i) => { if (c[i.kind] != null) c[i.kind]++; secs += i.duration || 0; });
    const mins = Math.round(secs / 60);
    const rows = [["全部", items.length], ["錄音", c.voice], ["她唱的", c.cover], ["總分鐘", mins]];
    const dl = $("#stats");
    dl.textContent = "";
    rows.forEach(([k, v]) => { const d = el("div"); d.append(el("dt", null, k), el("dd", null, String(v))); dl.append(d); });
  }

  const whoDefault = $("#whoDefault");
  whoDefault.value = store.get("hv-who");
  let whoTimer = 0;
  whoDefault.addEventListener("input", () => {
    store.set("hv-who", whoDefault.value.trim().slice(0, 20));
    $("#who").value = whoDefault.value.trim().slice(0, 20);
    $("#cmtWho").value = whoDefault.value.trim().slice(0, 20);
    $("#noteWho").value = whoDefault.value.trim().slice(0, 20);
    renderAll();
    clearTimeout(whoTimer);
    $("#whoSaved").textContent = "已儲存";
    whoTimer = setTimeout(() => { $("#whoSaved").textContent = ""; }, 1500);
  });

  function applyTheme(t) {
    if (t === "light" || t === "dark") document.documentElement.dataset.theme = t;
    else delete document.documentElement.dataset.theme;
    $$("#theme button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.theme === (t || "auto"))));
  }
  applyTheme(store.get("hv-theme"));
  $$("#theme button").forEach((b) => b.addEventListener("click", () => {
    const t = b.dataset.theme;
    if (t === "auto") store.del("hv-theme"); else store.set("hv-theme", t);
    applyTheme(t);
  }));

  $("#clearRecent").addEventListener("click", () => {
    store.del("hv-recent");
    renderHome();
    $("#recentCleared").textContent = "已清除";
    setTimeout(() => { $("#recentCleared").textContent = ""; }, 1500);
  });

  const today = new Date();
  $("#today").textContent = today.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });

  // ---------- data ----------
  async function loadComments() {
    const { data, error } = await sb.from("comments").select("*").order("created_at", { ascending: true }).limit(2000);
    if (!error) comments = data || [];
  }
  // the Phase 4 tables; if one cannot be read the rest of the site still works
  async function loadExtras() {
    const q = (t, order) => sb.from(t).select("*").order(order, { ascending: true }).limit(5000)
      .then((r) => (r.error ? null : r.data || []), () => null);
    const [f, p, pi, n] = await Promise.all([q("favorites", "created_at"), q("playlists", "created_at"), q("playlist_items", "position"), q("notes", "created_at")]);
    if (f) favorites = f;
    if (p) playlists = p;
    if (pi) plItems = pi;
    if (n) paperNotes = n;
    if (playlistId && !playlists.some((x) => x.id === playlistId)) playlistId = null;
  }
  async function load() {
    const [res] = await Promise.all([
      sb.from("items").select("*").order("created_at", { ascending: false }).limit(1000),
      loadComments().catch(() => {}),
      loadExtras().catch(() => {}),
    ]);
    const { data, error } = res;
    if (error) { setEmpty("收藏暫時讀不到", "網路可能不穩，重新整理頁面再試一次。"); return; }
    trashed = (data || []).filter((i) => i.deleted_at);
    items = (data || []).filter((i) => !i.deleted_at);
    loaded = true;
    if (current) { const fresh = items.find((i) => i.id === current.id); if (fresh) current = fresh; }
    renderAll();
  }

  // ---------- toast (with undo) ----------
  let toastTimer = 0;
  let toastUndo = null;
  function toast(text, undo) {
    $("#toastText").textContent = text;
    toastUndo = undo || null;
    $("#toastUndo").hidden = !undo;
    $("#toast").hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { $("#toast").hidden = true; toastUndo = null; }, undo ? 7000 : 3500);
  }
  $("#toastUndo").addEventListener("click", () => {
    const f = toastUndo;
    $("#toast").hidden = true; toastUndo = null; clearTimeout(toastTimer);
    if (f) f();
  });
  const shortTitle = (t) => { const a = Array.from(t || "沒有標題的聲音"); return a.length > 14 ? a.slice(0, 14).join("") + "…" : a.join(""); };

  // ---------- trash: items and notes are moved to 最近刪除 first ----------
  async function setDeleted(table, id, value) {
    const { data, error } = await sb.from(table).update({ deleted_at: value }).eq("id", id).select("id");
    return !error && data && data.length > 0;
  }
  async function trashItem(it) {
    confirmingId = null;
    if (!(await setDeleted("items", it.id, new Date().toISOString()))) { toast("刪除沒有成功，請稍後再試一次。"); renderList(); return; }
    if (isCur(it)) audio.pause();
    await load();
    toast("「" + shortTitle(it.title) + "」移到最近刪除了", () => restore("items", it.id));
  }
  async function restore(table, id) {
    if (!(await setDeleted(table, id, null))) { toast("還原沒有成功，請再試一次。"); return; }
    await load();
    toast("還原了 ♡");
  }
  async function purge(table, id) {
    confirmingPurge = null;
    const { error } = await sb.from(table).delete().eq("id", id);
    if (error) { toast("永久刪除沒有成功，請再試一次。"); renderTrash(); return; }
    await load();
    toast("已永久刪除");
  }
  function renderTrash() {
    const ul = $("#trash");
    ul.textContent = "";
    const rows = trashed.map((it) => ({ table: "items", id: it.id, kind: "聲音", text: it.title || "沒有標題的聲音", at: it.deleted_at }))
      .concat(paperNotes.filter((n) => n.deleted_at).map((n) => ({ table: "notes", id: n.id, kind: "紙條", text: n.body, at: n.deleted_at })))
      .sort((a, b) => new Date(b.at) - new Date(a.at));
    $("#trashEmpty").hidden = rows.length > 0 || !loaded;
    for (const r of rows) {
      const li = el("li", "trash-row");
      const t = el("div", "trash-text");
      t.append(el("span", "chip", r.kind), el("p", null, r.text), el("span", "trash-when", fmtDate(r.at) + " 刪除"));
      const act = el("div", "trash-act");
      const key = r.table + ":" + r.id;
      if (confirmingPurge === key) {
        const c = el("div", "confirm");
        c.append(el("span", null, "永久刪除？救不回來了"));
        const yes = el("button", "yes", "永久刪除");
        const no = el("button", null, "取消");
        yes.addEventListener("click", () => purge(r.table, r.id));
        no.addEventListener("click", () => { confirmingPurge = null; renderTrash(); });
        c.append(yes, no);
        act.append(c);
      } else {
        const back = el("button", "btn", "還原");
        const del = el("button", "btn ghost danger", "永久刪除");
        back.addEventListener("click", () => restore(r.table, r.id));
        del.addEventListener("click", () => { confirmingPurge = key; renderTrash(); });
        act.append(back, del);
      }
      li.append(t, act);
      ul.append(li);
    }
  }

  // ---------- favorites (one heart per 署名) ----------
  function heartEl(it) {
    const b = el("button", "heart" + (isFav(it) ? " on" : ""), isFav(it) ? "♥" : "♡");
    b.setAttribute("aria-pressed", String(isFav(it)));
    b.setAttribute("aria-label", (isFav(it) ? "取消最愛 " : "加入最愛 ") + (it.title || ""));
    b.addEventListener("click", () => toggleFav(it));
    return b;
  }
  function renderFavButtons() {
    const on = isFav(current);
    all(".js-fav").forEach((b) => {
      b.hidden = !current;
      b.textContent = on ? "♥" : "♡";
      b.classList.toggle("on", on);
      b.setAttribute("aria-pressed", String(on));
      b.setAttribute("aria-label", on ? "取消最愛" : "加入最愛");
    });
    const it = detailItem();
    const f = $("#itemFav");
    if (it) {
      const o = isFav(it);
      f.textContent = o ? "♥ 最愛" : "♡ 最愛";
      f.classList.toggle("on", o);
      f.setAttribute("aria-pressed", String(o));
    }
  }
  let favBusy = false;
  async function toggleFav(it) {
    if (!sb || !it || favBusy) return;
    favBusy = true;
    const mine = favorites.find((f) => f.item_id === it.id && f.who === me());
    try {
      if (mine) {
        favorites = favorites.filter((f) => f !== mine);
        renderAll();
        const { error } = await sb.from("favorites").delete().eq("item_id", it.id).eq("who", me());
        if (error) toast("沒有成功，請再試一次。");
      } else {
        const row = { item_id: it.id, who: me() };
        favorites = favorites.concat([Object.assign({ id: "pending" }, row)]);
        renderAll();
        const { error } = await sb.from("favorites").insert(row);
        if (error && error.code !== "23505") toast("沒有成功，請再試一次。");
      }
      await loadExtras();
    } finally { favBusy = false; renderAll(); }
  }
  $("#itemFav").addEventListener("click", () => toggleFav(detailItem()));

  // ---------- playlists ----------
  let plMode = "create";
  function renderPlaylists() {
    const chips = $("#plChips");
    chips.textContent = "";
    for (const p of playlists) {
      const b = el("button", "pl-chip");
      b.type = "button";
      b.setAttribute("aria-pressed", String(p.id === playlistId));
      b.append(document.createTextNode(p.name), el("span", "n", String(plOf(p.id).filter((x) => items.some((i) => i.id === x.item_id)).length)));
      b.addEventListener("click", () => openPlaylist(p.id === playlistId ? null : p.id));
      chips.append(b);
    }
    const p = playlists.find((x) => x.id === playlistId);
    $("#plHead").hidden = !p;
    if (p) {
      $("#plTitle").textContent = p.name;
      const n = visible().length;
      $("#plHint").textContent = n ? n + " 段聲音" + (p.created_by ? " · " + p.created_by + " 建立的" : "") : "在任何一段聲音的詳情頁按「加入歌單」，就會出現在這裡。";
      $("#plPlay").disabled = !visible().some(playable);
    }
  }
  function openPlaylist(id) {
    playlistId = id;
    $("#plConfirm").hidden = true;
    closePlForm();
    $$("#filters button").forEach((x) => x.setAttribute("aria-pressed", String(!id && x.dataset.f === filter)));
    renderList();
  }
  function openPlForm(mode) {
    plMode = mode;
    const p = playlists.find((x) => x.id === playlistId);
    $("#plName").value = mode === "rename" && p ? p.name : "";
    $("#plSave").textContent = mode === "rename" ? "改名" : "建立";
    $("#plMsg").textContent = "";
    $("#plForm").hidden = false;
    $("#plName").focus();
  }
  function closePlForm() { $("#plForm").hidden = true; }
  $("#plNew").addEventListener("click", () => openPlForm("create"));
  $("#plRename").addEventListener("click", () => openPlForm("rename"));
  $("#plCancel").addEventListener("click", closePlForm);
  $("#plForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const name = $("#plName").value.trim().slice(0, 40);
    const m = $("#plMsg");
    m.classList.remove("err");
    if (!name) { m.textContent = "幫歌單取個名字吧。"; m.classList.add("err"); return; }
    $("#plSave").disabled = true;
    try {
      if (plMode === "rename" && playlistId) {
        const { error } = await sb.from("playlists").update({ name }).eq("id", playlistId);
        if (error) { m.textContent = "沒有改成功，請再試一次。"; m.classList.add("err"); return; }
      } else {
        const { data, error } = await sb.from("playlists").insert({ name, created_by: me() }).select("id").single();
        if (error) { m.textContent = "沒有建立成功，請再試一次。"; m.classList.add("err"); return; }
        playlistId = data.id;
      }
      closePlForm();
      await loadExtras();
      openPlaylist(playlistId);
    } finally { $("#plSave").disabled = false; }
  });
  $("#plPlay").addEventListener("click", () => { const q = visible().filter(playable); if (q.length) play(q[0]); });
  $("#plDelete").addEventListener("click", () => { $("#plConfirm").hidden = false; });
  $("#plConfirmNo").addEventListener("click", () => { $("#plConfirm").hidden = true; });
  $("#plConfirmYes").addEventListener("click", async () => {
    const id = playlistId;
    $("#plConfirm").hidden = true;
    const { error } = await sb.from("playlists").delete().eq("id", id);
    if (error) { toast("刪除歌單沒有成功，請再試一次。"); return; }
    playlistId = null;
    await loadExtras();
    openPlaylist(null);
    toast("歌單刪除了");
  });
  async function movePl(it, dir) {
    const rows = plOf(playlistId).filter((x) => items.some((i) => i.id === x.item_id));
    const i = rows.findIndex((x) => x.item_id === it.id), j = i + dir;
    if (i < 0 || j < 0 || j >= rows.length) return;
    [rows[i], rows[j]] = [rows[j], rows[i]];
    const changed = rows.map((r, k) => ({ r, k })).filter(({ r, k }) => r.position !== k);
    changed.forEach(({ r, k }) => { r.position = k; });
    renderList();
    const res = await Promise.all(changed.map(({ r, k }) => sb.from("playlist_items").update({ position: k }).eq("id", r.id)));
    if (res.some((x) => x.error)) toast("排序沒有存好，請再試一次。");
    await loadExtras();
    renderList();
  }
  async function removeFromPl(it) {
    const row = plOf(playlistId).find((x) => x.item_id === it.id);
    if (!row) return;
    const { error } = await sb.from("playlist_items").delete().eq("id", row.id);
    if (error) { toast("沒有移出成功，請再試一次。"); return; }
    await loadExtras();
    renderAll();
    toast("從歌單移出了", async () => {
      await sb.from("playlist_items").insert({ playlist_id: row.playlist_id, item_id: row.item_id, position: row.position });
      await loadExtras(); renderAll();
    });
  }
  $("#plAdd").addEventListener("click", async () => {
    const it = detailItem(), pid = $("#plSelect").value;
    const m = $("#plAddMsg");
    if (!it || !pid) return;
    $("#plAdd").disabled = true;
    const pos = plOf(pid).reduce((mx, x) => Math.max(mx, x.position + 1), 0);
    const { error } = await sb.from("playlist_items").insert({ playlist_id: pid, item_id: it.id, position: pos });
    m.textContent = error && error.code !== "23505" ? "沒有加成功，請再試一次。" : "加好了 ♡";
    setTimeout(() => { m.textContent = ""; }, 2500);
    await loadExtras();
    renderAll();
  });

  // ---------- notes (paper notes between the two of you) ----------
  function renderPaperNotes() {
    const wrap = $("#paperNotes");
    wrap.textContent = "";
    if (!loaded) return;
    const list = paperNotes.filter((n) => !n.deleted_at).slice().reverse();
    $("#paperEmpty").hidden = list.length > 0;
    for (const n of list) {
      const card = el("article", "note-card paper");
      card.append(el("blockquote", null, n.body));
      const f = el("footer");
      f.append(el("span", null, (n.author || "沒有署名") + " · " + fmtDate(n.created_at)));
      if (confirmingNote === n.id) {
        const c = el("div", "confirm");
        const yes = el("button", "yes", "刪除");
        const no = el("button", null, "留著");
        yes.addEventListener("click", () => trashNote(n));
        no.addEventListener("click", () => { confirmingNote = null; renderPaperNotes(); });
        c.append(el("span", null, "刪掉這張？"), yes, no);
        f.append(c);
      } else {
        const d = el("button", "note-del", "刪除");
        d.setAttribute("aria-label", "刪除這張紙條");
        d.addEventListener("click", () => { confirmingNote = n.id; renderPaperNotes(); });
        f.append(d);
      }
      card.append(f);
      wrap.append(card);
    }
  }
  async function trashNote(n) {
    confirmingNote = null;
    if (!(await setDeleted("notes", n.id, new Date().toISOString()))) { toast("刪除沒有成功，請稍後再試一次。"); renderPaperNotes(); return; }
    await load();
    toast("紙條移到最近刪除了", () => restore("notes", n.id));
  }
  $("#noteWho").value = store.get("hv-who");
  $("#noteForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!sb) return;
    const author = $("#noteWho").value.trim().slice(0, 20);
    const body = $("#noteBody").value.trim().slice(0, 1000);
    const m = $("#noteMsg");
    m.classList.remove("err");
    if (!body) { m.textContent = "先寫點什麼吧。"; m.classList.add("err"); return; }
    $("#noteSend").disabled = true;
    try {
      const { error } = await sb.from("notes").insert({ author, body });
      if (error) { m.textContent = "紙條沒有送出，請再試一次。"; m.classList.add("err"); return; }
      if (author) store.set("hv-who", author);
      $("#noteBody").value = "";
      m.textContent = "放好了 ♡";
      setTimeout(() => { m.textContent = ""; }, 2500);
      await loadExtras();
      renderAll();
    } finally { $("#noteSend").disabled = false; }
  });

  // ---------- backup ----------
  $("#backupBtn").addEventListener("click", async () => {
    if (!sb) return;
    const btn = $("#backupBtn"), m = $("#backupMsg");
    btn.disabled = true;
    m.textContent = "正在整理…";
    try {
      const out = { app: "妳的聲音", exported_at: new Date().toISOString(), note: "音檔和封面照片放在 Supabase 的 voices 儲存空間，網址在 audio_url、cover_url。", tables: {} };
      for (const t of ["items", "comments", "favorites", "playlists", "playlist_items", "notes"]) {
        const { data, error } = await sb.from(t).select("*").limit(10000);
        out.tables[t] = error ? { error: error.message } : data;
      }
      if (Array.isArray(out.tables.items)) {
        out.tables.items = out.tables.items.map((it) => Object.assign({}, it, {
          audio_url: it.file_path ? srcOf(it) : null,
          cover_url: it.cover_path ? coverUrl(it) : null,
        }));
      }
      const blob = new Blob([JSON.stringify(out, null, 2)], { type: "application/json" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "妳的聲音-備份-" + todayStr() + ".json";
      document.body.append(a);
      a.click();
      setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
      m.textContent = "下載好了（" + (out.tables.items.length || 0) + " 段聲音）";
    } catch { m.textContent = "備份沒有成功，請再試一次。"; }
    finally { btn.disabled = false; }
  });

  // ---------- add form ----------
  const addPanel = $("#addPanel");
  const fileInput = $("#file");
  let chosen = null;
  let addCover = null;
  $("#who").value = store.get("hv-who");
  $("#memDate").max = todayStr();
  $("#coverPick").addEventListener("click", () => $("#coverFile").click());
  $("#coverFile").addEventListener("change", async () => {
    const f = $("#coverFile").files && $("#coverFile").files[0];
    $("#coverFile").value = "";
    if (!f) return;
    setMsg("正在處理照片…");
    try { addCover = await makeCover(f); $("#coverName").textContent = f.name; $("#coverClear").hidden = false; setMsg(""); }
    catch (err) { addCover = null; $("#coverName").textContent = "還沒選照片"; $("#coverClear").hidden = true; setMsg(coverError(err), true); }
  });
  $("#coverClear").addEventListener("click", () => { addCover = null; $("#coverName").textContent = "還沒選照片"; $("#coverClear").hidden = true; });

  function openAddPanel() {
    addPanel.hidden = false;
    $("#openAdd").hidden = true;
    requestAnimationFrame(() => addPanel.scrollIntoView({ behavior: reduce.matches ? "auto" : "smooth", block: "start" }));
  }
  $("#openAdd").addEventListener("click", openAddPanel);
  $("#cancelAdd").addEventListener("click", () => { resetForm(); addPanel.hidden = true; $("#openAdd").hidden = false; });
  $("#pick").addEventListener("click", () => fileInput.click());
  fileInput.addEventListener("change", () => choose(fileInput.files && fileInput.files[0]));
  const drop = $("#drop");
  ["dragenter", "dragover"].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add("over"); }));
  ["dragleave", "drop"].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove("over"); }));
  drop.addEventListener("drop", (e) => { const f = e.dataTransfer && e.dataTransfer.files[0]; if (f) choose(f); });

  function choose(f) {
    chosen = f || null;
    $("#fname").textContent = chosen ? chosen.name + "（" + (chosen.size / 1048576).toFixed(1) + " MB）" : "還沒選檔案";
    if (chosen && !$("#title").value.trim()) $("#title").value = chosen.name.replace(/\.[^.]+$/, "").slice(0, 80);
  }
  function resetForm() {
    const who = $("#who").value;
    $("#addForm").reset();
    $("#who").value = who;
    chosen = null; fileInput.value = "";
    $("#fname").textContent = "還沒選檔案";
    addCover = null; $("#coverName").textContent = "還沒選照片"; $("#coverClear").hidden = true;
    setMsg("");
  }
  function setMsg(t, err) { const m = $("#formMsg"); m.textContent = t; m.classList.toggle("err", !!err); }

  function probeDuration(blob) {
    return new Promise((res) => {
      const a = document.createElement("audio");
      const url = URL.createObjectURL(blob);
      const done = (v) => { URL.revokeObjectURL(url); res(v); };
      const timer = setTimeout(() => done(0), 6000);
      a.preload = "metadata";
      a.onloadedmetadata = () => { clearTimeout(timer); done(isFinite(a.duration) ? a.duration : 0); };
      a.onerror = () => { clearTimeout(timer); done(0); };
      a.src = url;
    });
  }
  const newId = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));

  $("#addForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!sb) return;
    const kind = (document.querySelector('input[name="kind"]:checked') || {}).value || "voice";
    const who = $("#who").value.trim().slice(0, 20);
    const title = $("#title").value.trim();
    const note = $("#note").value.trim();
    const rawLink = $("#link").value.trim();
    const link = rawLink ? safeLink(rawLink) : null;
    const memory_date = $("#memDate").value;
    if (memory_date && !/^\d{4}-\d{2}-\d{2}$/.test(memory_date)) { setMsg("日期看起來不太對。", true); return; }
    if (rawLink && !link) { setMsg("連結看起來不太對，請貼上 https:// 開頭的網址。", true); return; }
    if (!chosen && !link) { setMsg("請選一個錄音檔，或貼上歌曲連結。", true); return; }
    if (chosen && chosen.size > MAX_BYTES) { setMsg("檔案超過 50MB，請剪短一點再試。", true); return; }
    store.set("hv-who", who);
    whoDefault.value = who;

    const btn = $("#submit");
    btn.disabled = true;
    try {
      let file_path = "", duration = 0, cover_path = null;
      if (addCover) {
        setMsg("正在上傳封面…");
        try { cover_path = await uploadCover(addCover); }
        catch (err) { setMsg(coverError(err), true); return; }
      }
      if (chosen) {
        const ext = (chosen.name.match(/\.([a-z0-9]+)$/i) || [, "m4a"])[1].toLowerCase();
        const type = MIME_BY_EXT[ext] || (chosen.type && /^(audio|video)\//.test(chosen.type) ? chosen.type : "audio/mp4");
        duration = Math.round(await probeDuration(chosen));
        setMsg("上傳中…");
        file_path = newId() + "." + ext;
        const { error } = await sb.storage.from(BUCKET).upload(file_path, chosen, { contentType: type, upsert: false });
        if (error) { setMsg("上傳沒有成功，請再試一次。（" + (error.message || "未知錯誤") + "）", true); return; }
      }
      const row = {
        kind, title: (title || (chosen ? chosen.name.replace(/\.[^.]+$/, "") : "一首歌")).slice(0, 80),
        note: note.slice(0, 500), link: link || "", file_path, duration, added_by: who,
      };
      if (cover_path) row.cover_path = cover_path;
      if (memory_date) row.memory_date = memory_date;
      const { error } = await sb.from("items").insert(row);
      if (error) { setMsg("存不進去，請再試一次。（" + (error.message || "未知錯誤") + "）", true); return; }
      resetForm();
      setMsg("放好了 ♡");
      addPanel.hidden = true; $("#openAdd").hidden = false;
      filter = "all";
      playlistId = null;
      $$("#filters button").forEach((x) => x.setAttribute("aria-pressed", String(x.dataset.f === "all")));
      await load();
    } catch (err) {
      setMsg("出了點問題，請再試一次。", true);
    } finally {
      btn.disabled = false;
    }
  });

  // ---------- boot ----------
  async function boot() {
    const cfg = window.HV_CONFIG || {};
    if (!window.supabase || !cfg.url || !cfg.anonKey || /填入/.test(cfg.url + cfg.anonKey)) {
      setEmpty("網站還沒設定好", "請在 config.js 填入 Supabase 的專案網址和公開金鑰。");
      return;
    }
    store.del("hv-key");
    setEmpty("正在打開收藏…", "稍等一下。");
    sb = window.supabase.createClient(cfg.url, cfg.anonKey, { auth: { persistSession: false } });
    $("#openAdd").hidden = !addPanel.hidden;
    await load();
  }
  document.addEventListener("visibilitychange", () => { if (!document.hidden && sb) load(); });
  setInterval(() => { if (!document.hidden && sb) load(); }, 60000);

  // ---------- add to home screen ----------
  const standalone = window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  if (!standalone && !store.get("hv-install-done")) {
    const ua = navigator.userAgent;
    const ios = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    if (ios) {
      $("#installText").textContent = "想像 App 一樣打開：用 Safari 按下方的「分享」，再選「加入主畫面」。";
      $("#install").hidden = false;
    }
    let deferred = null;
    window.addEventListener("beforeinstallprompt", (e) => {
      e.preventDefault();
      deferred = e;
      $("#installGo").hidden = false;
      $("#install").hidden = false;
    });
    $("#installGo").addEventListener("click", async () => {
      if (!deferred) return;
      deferred.prompt();
      try { await deferred.userChoice; } catch {}
      deferred = null;
      $("#install").hidden = true;
    });
  }
  $("#installClose").addEventListener("click", () => { store.set("hv-install-done", "1"); $("#install").hidden = true; });

  setPlayIcons();
  route();
  boot();
})();
