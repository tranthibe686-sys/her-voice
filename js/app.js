// 妳的聲音 2.0 — Phase 1
// One page, five views switched by the URL hash. The single <audio> element lives outside the views,
// so changing pages never interrupts playback. Database usage is unchanged from 1.0: only the `items` table and the `voices` bucket.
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
  const ROUTES = ["home", "library", "memory", "notes", "profile"];
  const ROUTE_TITLE = { home: "妳的聲音", library: "收藏 · 妳的聲音", memory: "回憶 · 妳的聲音", notes: "紙條 · 妳的聲音", profile: "設定 · 妳的聲音" };
  const RECENT_MAX = 20;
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
  let items = [];
  let loaded = false;
  let filter = "all";
  let current = null;
  let repeat = false;
  let confirmingId = null;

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
  const visible = () => filter === "all" ? items : items.filter((i) => i.kind === filter);
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const isPlaying = () => !audio.paused && !audio.ended;
  const isCur = (it) => !!current && current.id === it.id;
  const hash = (s) => { let h = 0; for (const c of String(s)) h = (h * 31 + c.codePointAt(0)) >>> 0; return h; };
  const firstChar = (it) => (Array.from((it.title || "").replace(/^[\s\p{P}\p{S}]+/u, ""))[0]) || "聲";
  const kindOf = (it) => (KIND[it.kind] ? it.kind : "voice");

  function coverEl(it, size) {
    const c = el("div", "cover" + (size ? " " + size : ""));
    const pair = COVERS[hash(it.id) % COVERS.length];
    c.style.setProperty("--c1", pair[0]);
    c.style.setProperty("--c2", pair[1]);
    c.append(el("span", null, firstChar(it)));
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
    try {
      if ("mediaSession" in navigator) {
        navigator.mediaSession.metadata = new MediaMetadata({ title, artist: current.added_by || "", album: "妳的聲音" });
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
    const m = location.hash.match(/^#\/([a-z]+)(\?.*)?$/);
    const name = m && ROUTES.includes(m[1]) ? m[1] : "home";
    const params = new URLSearchParams(m && m[2] ? m[2].slice(1) : "");
    return { name, params, valid: !!(m && ROUTES.includes(m[1])) };
  }
  let lastRoute = null;
  function route() {
    const r = parseRoute();
    if (!r.valid) { try { history.replaceState(null, "", location.pathname + location.search + "#/home"); } catch {} }
    $$(".view").forEach((v) => { v.hidden = v.dataset.view !== r.name; });
    $$("[data-route]").forEach((a) => {
      if (a.dataset.route === r.name) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
    });
    document.title = ROUTE_TITLE[r.name];
    if (r.name !== lastRoute) window.scrollTo(0, 0);
    lastRoute = r.name;
    if (r.name === "library" && r.params.get("add") === "1") {
      openAddPanel();
      try { history.replaceState(null, "", location.pathname + location.search + "#/library"); } catch {}
    }
  }
  window.addEventListener("hashchange", route);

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
  }

  // LIBRARY
  $$("#filters button").forEach((b) => {
    b.addEventListener("click", () => {
      filter = b.dataset.f;
      $$("#filters button").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
      renderList();
    });
  });

  function renderList() {
    const counts = { all: items.length, voice: 0, cover: 0, fav: 0 };
    items.forEach((i) => { if (counts[i.kind] != null) counts[i.kind]++; });
    Object.keys(counts).forEach((k) => { $("#n-" + k).textContent = counts[k]; });

    const list = $("#list");
    list.textContent = "";
    if (!sb || !loaded) return;
    const v = visible();
    $("#empty").hidden = v.length > 0;
    if (!v.length) {
      if (!items.length) setEmpty("這裡還很安靜", "放一段錄音、一首她唱的歌，或一首喜歡的歌進來。放進來之後，你們兩個打開都會看到。");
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
      body.append(el("p", "item-title", it.title || "沒有標題的聲音"));
      const meta = el("p", "meta");
      const k = kindOf(it);
      meta.append(el("span", "chip k-" + k, KIND[k].chip));
      if (it.created_at) meta.append(el("span", null, fmtDate(it.created_at)));
      if (it.duration) meta.append(el("span", "dur", fmtTime(it.duration)));
      if (it.added_by) meta.append(el("span", null, "由 " + it.added_by + " 放的"));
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
      if (confirmingId === it.id) {
        const c = el("div", "confirm");
        c.append(el("span", null, "刪掉這段？"));
        const yes = el("button", "yes", "刪除");
        const no = el("button", null, "留著");
        yes.addEventListener("click", () => removeItem(it));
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
    t.append(el("p", "row-meta", KIND[kindOf(it)].label + (it.created_at ? " · " + fmtDate(it.created_at) : "") + (it.added_by ? " · " + it.added_by : "")));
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

  // MEMORY — grouped by the month it was added (Phase 3 adds a separate memory date)
  function renderMemory() {
    const wrap = $("#timeline");
    wrap.textContent = "";
    if (!loaded) return;
    if (!items.length) { wrap.append(el("p", "quiet", "還沒有回憶。放進第一段聲音，時間軸就會開始。")); return; }
    const groups = new Map();
    for (const it of items) {
      const d = new Date(it.created_at);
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
        b.setAttribute("aria-label", (playable(it) ? "播放 " : "打開連結 ") + (it.title || ""));
        b.append(coverEl(it, "md"));
        b.addEventListener("click", () => activate(it));
        const t = el("div");
        const dd = new Date(it.created_at);
        t.append(el("span", "tl-day", (dd.getMonth() + 1) + "/" + dd.getDate() + " · " + KIND[kindOf(it)].label + (it.added_by ? " · " + it.added_by : "")));
        t.append(el("p", "tl-title", it.title || "沒有標題的聲音"));
        if (it.note) t.append(el("p", "tl-note", it.note));
        li.append(b, t);
        ul.append(li);
      }
      sec.append(h, ul);
      wrap.append(sec);
    }
  }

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
  async function load() {
    const { data, error } = await sb.from("items").select("*").order("created_at", { ascending: false }).limit(500);
    if (error) { setEmpty("收藏暫時讀不到", "網路可能不穩，重新整理頁面再試一次。"); return; }
    items = data || [];
    loaded = true;
    if (current) { const fresh = items.find((i) => i.id === current.id); if (fresh) current = fresh; }
    renderAll();
  }

  async function removeItem(it) {
    confirmingId = null;
    const { error } = await sb.from("items").delete().eq("id", it.id);
    if (error) { setEmpty("刪除失敗了", "請稍後再試一次。"); return; }
    if (current && current.id === it.id) audio.pause();
    await load();
  }

  // ---------- add form ----------
  const addPanel = $("#addPanel");
  const fileInput = $("#file");
  let chosen = null;
  $("#who").value = store.get("hv-who");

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
    if (rawLink && !link) { setMsg("連結看起來不太對，請貼上 https:// 開頭的網址。", true); return; }
    if (!chosen && !link) { setMsg("請選一個錄音檔，或貼上歌曲連結。", true); return; }
    if (chosen && chosen.size > MAX_BYTES) { setMsg("檔案超過 50MB，請剪短一點再試。", true); return; }
    store.set("hv-who", who);
    whoDefault.value = who;

    const btn = $("#submit");
    btn.disabled = true;
    try {
      let file_path = "", duration = 0;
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
      const { error } = await sb.from("items").insert(row);
      if (error) { setMsg("存不進去，請再試一次。（" + (error.message || "未知錯誤") + "）", true); return; }
      resetForm();
      setMsg("放好了 ♡");
      addPanel.hidden = true; $("#openAdd").hidden = false;
      filter = "all";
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
