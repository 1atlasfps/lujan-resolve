/* Lujan Resolve: as áreas do app (Home, References, Edit, Color), o painel de referências
   dentro da edição, os recados para o Claude e o modo Simple / Pro.
   Usa as funções do editor (app.js); nada aqui desenha ou exporta o vídeo. */
(function () {
  "use strict";
  const $1 = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const store = (s, k, v) => { try { if (v === undefined) return s.getItem(k); s.setItem(k, v); } catch { } return null; };
  const el = (tag, attrs = {}, ...kids) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k.startsWith("on")) e.addEventListener(k.slice(2), v); else if (v === true) e.setAttribute(k, ""); else if (v != null && v !== false) e.setAttribute(k, v);
    }
    e.append(...kids.flat().filter((x) => x != null)); return e;
  };

  if (/ LujanResolve|Electron\//.test(navigator.userAgent)) {
    document.body.classList.add("lj-mac"); const full = () => document.body.classList.toggle("lj-cheia", innerHeight >= screen.height - 1); addEventListener("resize", full); full();
  }

  /* ── Áreas ── */
  const AREAS = ["home", "refs", "edit", "color"], refs = $1("#ljRefs"), overlay = $1("#projectsOverlay");
  let area = null, lastEdit = "edit", coming = 0; const EXTRA = new Map();   // as áreas que moram em arquivos próprios (ver o fim deste arquivo)
  function go(next) {
    if (!AREAS.includes(next)) next = "edit";
    if (next === "home" && !state.connected) return;
    const from = area; area = next;
    if (next === "edit" || next === "color") lastEdit = next;
    document.body.dataset.area = next; store(sessionStorage, "lujan-area", next);
    for (const b of $$("#ljAreas [data-area]")) b.dataset.area === next ? b.setAttribute("aria-current", "page") : b.removeAttribute("aria-current");
    if (from !== next && (from === "edit" || from === "color") && next !== "edit" && next !== "color") { if (state.playing) pause(); hideTrackCtxMenu(); }
    if (next === "home") { if (!projectsOpen()) openProjects(); } else if (projectsOpen()) closeProjects();
    refs.classList.toggle("hidden", next !== "refs");
    const page = $1("iframe", refs);
    if (next === "refs") {
      if (!page) refs.append(el("iframe", { src: "/lib/", title: "Reference library" })); else page.focus();
    } else if (page) { try { for (const m of page.contentDocument.querySelectorAll("video,audio")) m.pause(); } catch { } if (from === "refs") loadRefs(); }
    for (const [id, x] of EXTRA) x.page.classList.toggle("hidden", id !== next);
    if (from !== next) { EXTRA.get(from)?.leave?.(); EXTRA.get(next)?.enter?.(); }
    if (next === "edit" || next === "color") { setWorkspace(next); state.dirtyTimeline = true; }
    if (next === "color" && !state.selIds.size) {   // já abre com a tomada que está na agulha
      const shot = project.clips.filter((c) => ["video", "image"].includes(c.kind) && c.start <= state.time + 1e-3 && c.start + c.duration > state.time + 1e-3).sort((a, b) => parseInt(a.track.slice(1), 10) - parseInt(b.track.slice(1), 10))[0]; if (shot) selectClip(shot.id);
    }
  }
  for (const b of $$("#ljAreas [data-area]")) b.addEventListener("click", () => go(b.dataset.area));
  $1("#ljMarca").addEventListener("click", () => go("home"));
  // o editor também abre e fecha a tela de projetos sozinho (abrir um vídeo, Esc, Cmd+O)
  new MutationObserver(() => {
    const open = projectsOpen();
    if (open && area !== "home") go("home"); else if (!open && area === "home") go(lastEdit);
  }).observe(overlay, { attributes: true, attributeFilter: ["class"] });
  // nas referências, os atalhos da edição ficam quietos
  addEventListener("keydown", (e) => { if (area === "refs" && !(e.metaKey || e.ctrlKey)) e.stopPropagation(); }, true);

  /* ── Vídeo novo, a partir do formato ── */
  const FORMATS = { reel: ["vertical-1080", "Reel"], classic: ["classic-1080", "Classic"], post: ["portrait-1350", "Post"], square: ["square-1080", "Square"], youtube: ["landscape-1080", "YouTube"] };
  const RATES = [24, 30, 60]; let rate = +store(localStorage, "lujan-fps") || 30; if (!RATES.includes(rate)) rate = 30;
  function drawRates() {
    $1("#ljFpsNovo").replaceChildren(...RATES.map((f) => el("button", { type: "button", class: `btn tiny${f === rate ? " on" : ""}`, "aria-pressed": String(f === rate), title: `New videos start at ${f} frames per second`,
      onclick: () => { rate = f; store(localStorage, "lujan-fps", f); drawRates(); $1(`#ljFpsNovo .on`).focus(); } }, `${f} fps`)));
  }
  drawRates();
  async function create(kind) {
    const [template, base] = FORMATS[kind];
    if (pj.busy) return;
    if (exportBusy()) { toast("Wait for the export to finish first"); return; }
    let n = 1; while (pj.list.some((p) => p.name === `${base} ${n}`)) n++;
    pj.busy = true;
    try {
      if (!(await flushSaveBeforeSwitch())) return;
      await pjSnapThumb(); pj.selfSwitch = true;
      const out = await pjPost({ action: "new", name: `${base} ${n}`, template, fps: rate, open: true });
      if (!out) return;
      await syncFromServer(true); go("edit"); toast(`${base} ${n} is open. Drop your footage in.`);
    } finally { pj.busy = false; pj.selfSwitch = false; }
  }
  $1("#ljNovos").addEventListener("click", (e) => { const b = e.target.closest("[data-novo]"); if (b) create(b.dataset.novo); });

  /* ── Referências dentro da edição ── */
  let items = null, failed = false, busyRef = new Set(), text = "";
  async function loadRefs() {
    try {
      const r = await fetch("/lib/api/library"); if (!r.ok) throw 0;
      items = (await r.json()).items; failed = false;
    } catch { failed = true; }
    if (state.binTab === "refs") LujanEstilos.paint();
  }
  const plain = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  async function useRef(m, trackId, at, onlyMedia) {
    if (busyRef.has(m.id)) return null;
    busyRef.add(m.id);
    try {
      const r = await fetch("/api/lujan/usar", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: m.id }) });
      const f = await r.json(); if (!r.ok) { toast(f.error || "Couldn't bring this one in"); return null; }
      const media = mediaForLibraryItem({ name: f.name, src: f.src });
      if (media && f.source && !media.note) { media.note = f.source; scheduleSave(); }
      if (!onlyMedia && (trackId || !(await window.LujanEstilos?.drop(media)))) await addLibraryItem({ name: f.name, src: f.src }, trackId, at);
      return media;
    } catch { toast("Couldn't bring this one in"); return null; } finally { busyRef.delete(m.id); }
  }
  function drawFiles(list, choose) {   // choose: o que fazer com o item clicado (sem ele, entra na agulha)
    const drawRefs = () => drawFiles(list, choose), focus = document.activeElement?.id === "ljRefBusca";
    if (failed) { list.replaceChildren(el("div", { class: "bin-empty" }, el("p", {}, "The reference library didn't answer."), el("button", { type: "button", class: "btn tiny", onclick: loadRefs }, "Try again"))); return; }
    if (!items) { list.replaceChildren(el("div", { class: "bin-empty" }, el("p", {}, "Opening your library"))); return; }
    const can = items.filter((m) => m.usable && m.file && m.status === "done" && !(choose && m.kind === "sound")), only = items.length - can.length;
    const words = plain(text).split(/\s+/).filter(Boolean), show = can.filter((m) => { const h = plain([m.title, m.likes, m.editor, ...(m.tags || [])].join(" ")); return words.every((w) => h.includes(w)); });
    const search = el("input", { type: "search", id: "ljRefBusca", class: "bin-search", placeholder: "Search your references", autocomplete: "off", spellcheck: "false" });
    search.value = text; search.addEventListener("input", () => { text = search.value; drawRefs(); }); search.addEventListener("keydown", (e) => e.stopPropagation());
    const grid = el("div", { class: "lj-grade" }, show.map((m) => {
      const b = el("button", { type: "button", class: "lj-ref", draggable: "true", title: choose ? m.title : `${m.title}\nClick to add at the playhead, or drag it to the timeline`, onclick: () => (choose ? choose(m) : useRef(m, null, state.time)) },
        m.kind === "sound" ? el("span", { class: "lj-som" }, el("span", { class: "gx gx-sfx" })) : el("img", { src: `/lib/media/${m.id}/poster`, alt: "", loading: "lazy", draggable: "false" }), el("span", {}, m.title));
      b.addEventListener("dragstart", (e) => { e.dataTransfer.setData("text/lujan-ref", m.id); e.dataTransfer.effectAllowed = "copy"; });
      return b;
    }));
    const foot = el("p", { class: "lj-pe" }, only ? `${only} more ${only === 1 ? "is" : "are"} only inspiration. ` : "", el("button", { type: "button", class: "lj-link", onclick: () => go("refs") }, "Open References"));
    list.replaceChildren(el("div", { class: "lj-busca" }, search), show.length ? grid : el("div", { class: "bin-empty" }, el("p", {}, can.length ? "Nothing matches this search." : "Nothing here can go in a video yet."), can.length ? null : el("p", { class: "hint" }, "In References, open an item and choose “Yes, I can use it”.")), foot);
    if (focus) { const s = $1("#ljRefBusca"); s.focus(); s.setSelectionRange(text.length, text.length); }
  }
  const setTab = setBinTab, OURS = { refs: () => LujanEstilos.paint(), captions: () => LujanLegendas.paint() };
  window.setBinTab = function (tab) {   // Captions e References são nossas; as outras seguem como eram
    els.libList.classList.toggle("lj-casa", tab in OURS); if (!(tab in OURS)) return setTab(tab);
    musicPreviewStop(); state.binTab = tab;
    for (const b of els.binTabs.querySelectorAll("[data-tab], [data-group]")) b.classList.toggle("on", b.dataset.tab === tab);
    els.binSubTabs?.classList.add("hidden"); els.binList.classList.add("hidden"); els.binTools?.classList.add("hidden"); els.libList.classList.remove("hidden");
    OURS[tab](); if (tab === "refs") loadRefs();
  };
  for (const tab of Object.keys(OURS)) $1(`#binTabs [data-tab="${tab}"]`).addEventListener("click", (e) => { e.stopImmediatePropagation(); window.setBinTab(tab); }, true);
  els.timelineScroll.addEventListener("dragover", (e) => { if (e.dataTransfer.types.includes("text/lujan-ref")) { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; } });
  els.timelineScroll.addEventListener("drop", (e) => {
    const id = e.dataTransfer.getData("text/lujan-ref"), m = id && items?.find((x) => x.id === id);
    if (!m) return;
    e.preventDefault(); e.stopPropagation();
    const row = e.target.closest?.("[data-track]"), x = e.clientX - els.tracksContent.getBoundingClientRect().left;
    useRef(m, row?.dataset.track || null, Math.max(0, x / state.pps));
  }, true);

  /* ── Recado para o Claude: um marcador roxo com texto, no ponto do vídeo ── */
  function note() {
    if (state.compCtx) { toast("Go back to the main timeline to leave a note"); return; }
    const t = +state.time.toFixed(3); let mk = (project.markers || []).find((m) => Math.abs(m.t - t) < .02 && m.color === "purple");
    if (!mk) { pushUndo(); mk = { t, label: "", color: "purple" }; project.markers = [...(project.markers || []), mk].sort((a, b) => a.t - b.t); scheduleSave(); }
    const r = $1("#ljNota").getBoundingClientRect(); openMarkerEditor(mk, r.left, r.bottom + 6);
    const pop = $1(".marker-pop"); if (!pop) return;
    pop.classList.add("lj-nota"); $1(".marker-pop-head .dim", pop).textContent = "Note for Claude";
    const input = $1(".marker-name", pop); input.placeholder = "What should change here?"; input.focus();
  }
  $1("#ljNota").addEventListener("click", note);
  addEventListener("keydown", (e) => { if (e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey && e.code === "KeyN" && !isTypingTarget(e.target) && (area === "edit" || area === "color")) { e.preventDefault(); e.stopPropagation(); note(); } }, true);

  /* ── Simple / Pro ── */
  function mode(m) {
    document.body.classList.toggle("lj-simples", m !== "pro"); store(localStorage, "lujan-modo", m === "pro" ? "pro" : "simple");
    for (const b of $$("#ljModo [data-modo]")) b.setAttribute("aria-pressed", String(b.dataset.modo === (m === "pro" ? "pro" : "simple")));
    state.dirtyTimeline = true;
  }
  $1("#ljModo").addEventListener("click", (e) => { const b = e.target.closest("[data-modo]"); if (b) mode(b.dataset.modo); });
  mode(store(localStorage, "lujan-modo"));

  /* ── Vídeo em pé: a prévia ganha uma coluna de altura inteira ── */
  const canvas = $1("#preview"), shape = () => {
    const w = canvas.width, h = canvas.height, up = w <= h;
    document.documentElement.style.setProperty("--aspecto", (w / h).toFixed(4));
    if (document.body.classList.toggle("lj-empe", up) !== shape.was) { shape.was = up; dispatchEvent(new Event("resize")); }
  };
  new MutationObserver(shape).observe(canvas, { attributes: true, attributeFilter: ["width", "height"] }); shape();

  /* ── Início ── ao abrir o app começa em Home; ao recarregar a página volta para onde estava */
  document.body.dataset.area = "edit";
  const wait = setInterval(() => { if (!state.connected || coming) return; clearInterval(wait); go(store(sessionStorage, "lujan-area") || "home"); }, 60);
  window.Lujan = { go, note, mode, drawFiles, loadRefs, useRef, addArea, get rate() { return rate; }, get items() { return items; }, get failed() { return failed; }, get area() { return area; } };

  /* ── Áreas que moram em arquivos próprios (Research, Carousels) ──
     const page = Lujan.addArea({ id, label, title, after, enter, leave, key }): põe o botão na barra, devolve a <section> da página
     e entrega todas as teclas a key(e). Os atalhos da edição ficam quietos ali; Cmd+K (busca) e Cmd+O (Home) continuam valendo. */
  function addArea({ id, label, title, after = "refs", enter, leave, key }) {
    const page = el("section", { class: "lj-pagina hidden", id: "ljArea-" + id, "aria-label": label, tabindex: "-1" }), b = el("button", { type: "button", "data-area": id, title }, label);
    $1(`#ljAreas [data-area="${after}"]`).after(b); b.addEventListener("click", () => go(id)); refs.after(page); AREAS.push(id); EXTRA.set(id, { page, enter, leave, key });
    page.addEventListener("keydown", (e) => { if (home(e)) return; key?.(e); e.stopPropagation(); }); return page;
  }
  const home = (e) => (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "o";
  addEventListener("keydown", (e) => {   // tecla com o foco fora da página da área (na barra, em lugar nenhum)
    const x = EXTRA.get(area); if (!x || home(e) || x.page.contains(e.target) || $1(".overlay:not(.hidden)")) return; x.key?.(e); e.stopPropagation();
  }, true);
  for (const f of ["pesquisa", "carrosseis"]) { coming++; const s = el("script", { src: `lujan/${f}.js` }); s.async = false; s.onload = s.onerror = () => { coming--; }; document.body.append(s); }
})();
