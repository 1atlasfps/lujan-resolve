/* Lujan Resolve, área Carousels: a lista, o palco onde os slides são mexidos com a mão, a fita de baixo, desfazer e salvar.
   O desenho está em carrosseis-desenho.js (o mesmo da exportação); o painel da direita e as janelas, em carrosseis-painel.js. */
(function () {
  "use strict";
  const { $1, $$, el, api, calm } = window.LJ, ID = "carrosseis", ME = Math.random().toString(36).slice(2, 10), clamp = (v, a, b) => Math.min(b, Math.max(a, v)), r1 = Math.round;
  const S = { doc: null, cur: 0, sel: null, reframe: null, list: null, styles: [], safe: localStorage.getItem("lujan-lc-safe") === "1", tab: "slide", issues: new Map() };   // o que está aberto agora
  let C = null, page = null, pen = null, z = 1, ui = {}, here = false;
  const LC = window.LujanLC = { S, ME, clamp };

  /* ── Imagens ── pequenas para miniaturas e vizinhos; inteiras só no slide aberto (o Mac tem pouca memória) */
  const shelf = new Map();
  function hold(src, w = 0) {
    const url = w ? `${src}?w=${w}` : src; let p = shelf.get(url); if (p) { shelf.delete(url); shelf.set(url, p); return p; }
    p = { img: new Image(), ok: false, bad: false, big: !w }; p.img.onload = () => { p.ok = true; soon(); }; p.img.onerror = () => { p.bad = true; soon(); }; p.img.src = url; shelf.set(url, p);
    let big = 0, all = shelf.size; for (const [k, x] of [...shelf].reverse()) if (x.big && ++big > 6 || all > 220) { shelf.delete(k); all--; } return p;
  }
  const small = (w) => (src) => { const p = hold(src, w); return p.ok ? p.img : null; }, large = (src) => { const p = hold(src); if (p.ok) return p.img; const q = hold(src, 640); return q.ok ? q.img : null; };
  let asked = false; const soon = () => { if (asked) return; asked = true; requestAnimationFrame(() => { asked = false; if (!here) return; if (S.doc) { stage(); strip(); inspect(); LC.repaint?.(); } else cards(); }); };

  /* ── Slides ── */
  const slide = () => S.doc?.slides[S.cur], item = (id = S.sel) => slide()?.items.find((x) => x.id === id) || null, look = () => C.styleOf(S.doc);
  const tidy = (sl = slide(), restyle = false) => { const i = S.doc.slides.indexOf(sl); if (i >= 0) C.arrange(pen, S.doc, i, look(), restyle); };
  const settled = () => { const m = Object.fromEntries(S.styles.map((x) => [x.id, x])); return C.settle(pen, S.doc, m); };

  /* ── Desfazer ── uma ação = um Cmd+Z; o que é contínuo (digitar, arrastar um controle) conta como uma só */
  let undo = [], redo = [], lastKey = "", lastAt = 0;
  const shot = () => ({ head: JSON.stringify([S.doc.name, S.doc.w, S.doc.h, S.doc.style, S.doc.lang]), slides: S.doc.slides.map((s) => [s.id, JSON.stringify(s)]), cur: S.cur, sel: S.sel });
  function mark(a, b) {
    const was = new Map(a.slides), now = new Map(b.slides); let n = 0; for (const [id, s] of b.slides) if (was.get(id) !== s) { touched.add(id); removed.delete(id); n++; } for (const [id] of a.slides) if (!now.has(id)) { removed.add(id); touched.delete(id); n++; }
    if (a.head !== b.head || a.slides.map((x) => x[0]).join() !== b.slides.map((x) => x[0]).join()) { touched.add("doc"); n++; } return n > 0;
  }
  function commit(before, key = "") {
    if (!mark(before, shot())) return false; if (!(key && key === lastKey && Date.now() - lastAt < 1600)) { undo.push(before); if (undo.length > 200) undo.shift(); } lastKey = key; lastAt = Date.now(); redo = []; save(); show(); return true;
  }
  /** Faz uma mudança e a guarda como uma ação. `key`: junta mudanças seguidas do mesmo controle; `panel: false` não redesenha o painel (o controle está na mão). */
  function act(change, { key = "", panel = true } = {}) { const before = shot(); if (change() === false) return false; const ok = commit(before, key); if (panel) LC.panel(); return ok; }
  function restore(s) { const [name, w, h, style, lang] = JSON.parse(s.head); Object.assign(S.doc, { name, w, h, style, lang }); S.doc.slides = s.slides.map(([, x]) => JSON.parse(x)); S.cur = clamp(s.cur, 0, S.doc.slides.length - 1); S.sel = item(s.sel) ? s.sel : null; S.reframe = null; }
  function step(from, to) { if (!from.length || holding) return; const now = shot(), s = from.pop(); to.push(now); const ids = JSON.stringify(s.slides.map((x) => x[0])) === JSON.stringify(now.slides.map((x) => x[0])), at = ids ? s.slides.findIndex((x, i) => x[1] !== now.slides[i][1]) : -1; restore(s); if (at >= 0 && s.slides[S.cur]?.[1] === now.slides[S.cur]?.[1]) S.cur = at; if (!item()) S.sel = null; mark(now, shot()); lastKey = ""; save(); show(); LC.panel(); }

  /* ── Salvar ── sozinho, pouco depois de cada ação; se o Claude mudou algo no meio, o servidor junta slide por slide */
  const touched = new Set(), removed = new Set(); let timer = 0, busy = null, told = false;
  const save = () => { clearTimeout(timer); timer = setTimeout(push, 300); };
  async function push() {
    clearTimeout(timer); while (busy) await busy; if (!S.doc || (!touched.size && !removed.size)) return; const d = S.doc, t = [...touched], r = [...removed]; touched.clear(); removed.clear();
    busy = api(ID + "/doc", { id: d.id, base: d.rev, doc: d, touched: t, removed: r, from: ME }).then((o) => { told = false; if (o.doc) { if (S.doc === d && !touched.size && !holding) adopt(o.doc); } else d.rev = o.rev; }, (e) => {
      if (S.doc !== d) return; t.forEach((x) => touched.add(x)); r.forEach((x) => removed.add(x)); if (!told) toast(`Not saved yet: ${e.message}. Trying again.`); told = true; timer = setTimeout(push, 3000);
    }).finally(() => { busy = null; }); await busy;
  }
  /** O que chegou de fora (um comando do Claude) entra como uma ação: um Cmd+Z traz de volta o que estava. */
  function adopt(d) {
    const before = shot(), on = slide()?.id; S.doc = d; const todo = settled(), at = d.slides.findIndex((s) => s.id === on); S.cur = at >= 0 ? at : clamp(S.cur, 0, d.slides.length - 1); if (!item()) S.sel = S.reframe = null;
    const now = shot(); if (now.head !== before.head || JSON.stringify(now.slides) !== JSON.stringify(before.slides)) { undo.push(before); redo = []; lastKey = ""; } if (todo) { d.slides.forEach((s) => touched.add(s.id)); touched.add("doc"); save(); } frame(); LC.panel();
  }
  addEventListener("lujan-carousels", async (e) => {
    let o; try { o = JSON.parse(e.detail); } catch { return; } if (o.from === ME) return;
    if (S.doc?.id === o.id) { if (o.gone) { S.doc = null; toast("This carousel was moved to the Trash"); return here && home(); } if (!(o.rev > S.doc.rev)) return; if (touched.size || removed.size || busy) return push(); const d = await api(`${ID}/doc?id=${o.id}`).catch(() => null); if (d && S.doc?.id === d.id && d.rev > S.doc.rev && !holding && !touched.size) adopt(d); }
    else if (!S.doc && here) load();
  });
  addEventListener("lujan-live", async () => { if (!S.doc) { if (here) load(); return; } const d = await api(`${ID}/doc?id=${S.doc.id}`).catch(() => null); if (d && S.doc?.id === d.id && d.rev > S.doc.rev && !touched.size && !busy) adopt(d); });
  addEventListener("pagehide", () => { if (!S.doc || (!touched.size && !removed.size)) return; const body = JSON.stringify({ id: S.doc.id, base: S.doc.rev, doc: S.doc, touched: [...touched], removed: [...removed], from: ME }); fetch(`/api/lujan/${ID}/doc`, { method: "POST", headers: { "Content-Type": "application/json" }, body, keepalive: body.length < 60000 }).catch(() => {}); });

  /* ── Lista ── */
  const svg = (d) => { const s = document.createElementNS("http://www.w3.org/2000/svg", "svg"); s.setAttribute("viewBox", "0 0 16 16"); s.setAttribute("aria-hidden", "true"); const p = document.createElementNS(s.namespaceURI, "path"); p.setAttribute("d", d); s.append(p); return s; };
  const when = (t) => { const d = (Date.now() - Date.parse(t)) / 6e4; return d < 1 ? "just now" : d < 60 ? `${r1(d)} min ago` : d < 1440 ? `${r1(d / 60)} h ago` : new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short" }); };
  async function load() { try { S.list = (await api(ID)).list; S.fail = ""; } catch (e) { S.fail = e.message; } if (!S.doc && here) home(); }
  function home() {
    page.classList.remove("aberto"); const novos = el("div", { class: "lj-novos" }, Object.entries({ "4:5": "Portrait", "3:4": "Tall", "1:1": "Square" }).map(([k, t]) => el("button", { type: "button", onclick: () => make({ format: k }) }, el("i", { style: `aspect-ratio:${k.replace(":", "/")}` }), el("span", {}, t), el("small", {}, k))));
    const list = S.list || [], body = S.fail ? el("div", { class: "lj-vazio" }, el("p", {}, "The app didn't answer."), el("button", { type: "button", class: "btn tiny", onclick: load }, "Try again")) : !S.list ? null
      : list.length ? el("div", { class: "lc-cartas" }, list.map(card)) : el("div", { class: "lj-vazio" }, el("p", {}, "No carousels yet. Choose a format to start with an empty slide, or start from one of your videos."));
    page.replaceChildren(el("div", { class: "lc-inicio" }, el("div", { class: "lc-novo" }, novos, el("button", { type: "button", class: "btn primary", onclick: () => LC.fromVideo() }, "Start from a video")), el("h2", {}, "Carousels"), body)); cards();
  }
  function card(d) {
    const w = 108, h = r1(w * d.h / d.w), strip = el("button", { type: "button", class: "lc-trecho", title: `Open ${d.name}`, style: `height:${h}px`, onclick: () => open(d.id) }, d.slides.map((s, i) => el("canvas", { "data-i": i, style: `width:${w}px;height:${h}px` })));
    const c = el("article", { class: "lc-carta" }, strip, el("div", {}, el("b", {}, d.name), el("span", {}, `${d.count} ${d.count === 1 ? "slide" : "slides"}, ${d.format}`), el("span", {}, when(d.changed)), d.notes ? el("span", { class: "lc-recados" }, `${d.notes} ${d.notes === 1 ? "note" : "notes"}`) : null,
      el("button", { type: "button", class: "lj-link", onclick: async () => { try { const x = await api(ID, { action: "duplicate", id: d.id }); toast(`${x.name} is ready`); load(); } catch (e) { toast(e.message); } } }, "Duplicate"), el("button", { type: "button", class: "lj-link", onclick: () => drop(d) }, "Delete"))); c._doc = d; return c;
  }
  const cards = () => { for (const c of $$(".lc-carta", page)) for (const k of $$("canvas", c)) paint(k, c._doc, +k.dataset.i, 108, small(320)); };
  function drop(d) { const j = LC.dialog(`Move ${d.name} to the Trash?`, el("p", {}, "You can bring it back from the Mac's Trash. Pictures and videos you used stay where they are."), [["Cancel"], ["Move to Trash", async () => { try { await api(ID, { action: "remove", id: d.id }); j.close(); load(); } catch (e) { toast(e.message); } }, true]]); }
  async function make(o) { try { const d = await api(ID, { action: "new", ...o }); await open(d.id); } catch (e) { toast(e.message); } }

  async function open(id) {
    await ready; if (window.Lujan.area !== ID) window.Lujan.go(ID); await push(); let d; try { [d, S.styles] = await Promise.all([api(`${ID}/doc?id=${id}`), api(ID + "/estilos").then((o) => o.styles)]); } catch (e) { toast(e.message); return; }
    S.doc = d; S.cur = 0; S.sel = S.reframe = null; S.tab = "slide"; S.issues.clear(); undo = []; redo = []; lastKey = ""; touched.clear(); removed.clear(); if (settled()) { d.slides.forEach((s) => touched.add(s.id)); touched.add("doc"); save(); } editor();
  }
  async function back() { await push(); S.doc = null; S.sel = null; home(); load(); }

  /* ── Editor ── */
  function editor() {
    page.classList.add("aberto"); const d = S.doc;
    ui.name = el("input", { type: "text", class: "lc-nome", "aria-label": "Carousel name", spellcheck: "false", maxlength: 80, onchange: () => { const v = ui.name.value.trim(); if (v) act(() => { S.doc.name = v; }); else ui.name.value = S.doc.name; }, onkeydown: (e) => { if (e.key === "Enter") ui.name.blur(); } });
    ui.format = el("span"); ui.undo = el("button", { type: "button", class: "btn tiny", title: "Undo (Cmd+Z)", onclick: () => step(undo, redo) }, "Undo"); ui.redo = el("button", { type: "button", class: "btn tiny", title: "Redo (Shift+Cmd+Z)", onclick: () => step(redo, undo) }, "Redo");
    ui.safe = el("button", { type: "button", class: "btn tiny toggle", title: "Margins, the page number and what the profile grid shows", onclick: () => { S.safe = !S.safe; localStorage.setItem("lujan-lc-safe", S.safe ? 1 : 0); show(); } }, "Safe area");
    ui.prev = el("canvas", { class: "lc-viz", onclick: () => pick(S.cur - 1) }); ui.next = el("canvas", { class: "lc-viz", onclick: () => pick(S.cur + 1) }); ui.now = el("canvas"); ui.hand = el("div", { class: "lc-mao", onpointerdown: press, ondblclick: twice }); ui.roll = el("div", { class: "lc-rolo" }, ui.prev, ui.next, ui.now, ui.hand); ui.stage = el("div", { class: "lc-palco", onpointerdown: (e) => { if (e.target === ui.stage || e.target === ui.roll) choose(null); } }, ui.roll);
    ui.panel = el("aside", { class: "lc-painel", "aria-label": "Settings" }); ui.strip = el("div", { class: "lc-fita", role: "group", "aria-label": "Slides" });
    page.replaceChildren(el("div", { class: "lc-topo" }, el("button", { type: "button", class: "btn tiny", onclick: back }, "All carousels"), ui.name, ui.format, ui.undo, ui.redo, ui.safe, el("button", { type: "button", class: "btn primary", onclick: () => LC.exportAll() }, "Export")), el("div", { class: "lc-corpo" }, el("div", { class: "lc-mesa" }, ui.stage, ui.strip), ui.panel));
    new ResizeObserver(() => { if (S.doc && ui.stage.isConnected) { size(); show(); } }).observe(ui.stage); frame(); LC.panel(); if (!page.contains(document.activeElement)) page.focus({ preventScroll: true });
  }
  function frame() { ui.name.value = S.doc.name; ui.format.replaceChildren(window.LJ.seg(Object.keys(C.FORMATS).map((k) => [k, k]), C.formatOf(S.doc), (k) => { if (k !== C.formatOf(S.doc)) { act(() => { C.reshape(pen, S.doc, k); }); size(); frame(); } }, "Format")); size(); show(); }
  function size() { const W = ui.stage.clientWidth, H = ui.stage.clientHeight; if (!W || !H) return; z = Math.max(.1, Math.min((H - 44) / S.doc.h, (W - 120) / S.doc.w)); const w = r1(S.doc.w * z), h = r1(S.doc.h * z); z = w / S.doc.w; Object.assign(ui.roll.style, { width: w + "px", height: h + "px" }); }
  /** Tela nítida em qualquer monitor: os pontos do canvas são os do vidro. */
  function paint(cv, doc, i, w, pic, o = {}) { const k = Math.min(2, devicePixelRatio || 1), W = r1(w * k), H = r1(W * doc.h / doc.w); if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; } C.draw(cv.getContext("2d"), doc, i, { pic, k: W / doc.w, screen: true, ...o }); }
  function stage() {
    const w = S.doc.w * z; if (!w || !ui.now?.isConnected) return; paint(ui.now, S.doc, S.cur, w, large); for (const [c, i] of [[ui.prev, S.cur - 1], [ui.next, S.cur + 1]]) { const on = !!S.doc.slides[i]; c.hidden = !on; if (on && !holding) paint(c, S.doc, i, w, small(640)); } marks();
  }
  function strip() {
    const box = ui.strip; if (!box?.isConnected) return; const have = new Map($$(".lc-mini", box).map((b) => [b.dataset.id, b])), w = r1(92 * S.doc.w / S.doc.h), list = S.doc.slides.map((s, i) => {
      const b = have.get(s.id) || el("button", { type: "button", class: "lc-mini", "data-id": s.id, onpointerdown: lift, onclick: () => { if (performance.now() - dropped > 200) pick(S.doc.slides.findIndex((x) => x.id === s.id)); } }, el("canvas"), el("span"));
      const n = S.issues.get(s.id)?.list.length || 0, cv = b.firstChild; b.setAttribute("aria-label", `Slide ${i + 1}${n ? `, ${n} to check` : ""}${s.note?.text ? ", has a note" : ""}`); i === S.cur ? b.setAttribute("aria-current", "true") : b.removeAttribute("aria-current"); b.classList.toggle("recado", !!s.note?.text); b.classList.toggle("ver", n > 0); b.lastChild.textContent = i + 1; cv.style.width = w + "px"; cv.style.height = "92px"; paint(cv, S.doc, i, w, small(320)); return b;
    });
    const plus = $1(".lc-mais", box) || el("button", { type: "button", class: "lc-mais", title: "New slide", "aria-label": "New slide", onclick: () => add() }, svg("M8 2v12M2 8h12")); plus.style.width = w + "px"; plus.hidden = S.doc.slides.length >= C.MAX; const next = [...list, plus]; if (next.length !== box.children.length || next.some((b, i) => box.children[i] !== b)) box.replaceChildren(...next);
  }
  function show() { if (!S.doc || !here) return; stage(); strip(); ui.undo.disabled = !undo.length; ui.redo.disabled = !redo.length; ui.safe.classList.toggle("on", S.safe); ui.safe.setAttribute("aria-pressed", String(S.safe)); ui.name.value !== S.doc.name && document.activeElement !== ui.name && (ui.name.value = S.doc.name); const f = $1("[aria-pressed=true]", ui.format); if (f && f.textContent !== C.formatOf(S.doc)) frame(); inspect(); }
  /** Muda de slide: a fila desliza como no Instagram. */
  function pick(i) {
    if (!S.doc?.slides[i] || i === S.cur) return; const d = Math.sign(i - S.cur), near = Math.abs(i - S.cur) === 1; S.cur = i; S.sel = S.reframe = null; lastKey = ""; show(); LC.panel(); $1("[aria-current]", ui.strip)?.scrollIntoView({ block: "nearest", inline: "nearest" });
    if (near && !calm.matches) ui.roll.animate([{ transform: `translateX(${d * S.doc.w * z}px)` }, { transform: "none" }], { duration: 240, easing: "cubic-bezier(.2,.75,.2,1)" });
  }
  function choose(id) { if (S.sel === id && !S.reframe) return; S.sel = id; S.reframe = null; if (id) S.tab = "slide"; lastKey = ""; marks(); LC.panel(); }

  /* ── Conferir ── depois de cada mudança, com calma */
  let later = 0;
  function inspect() {
    clearTimeout(later); later = setTimeout(() => {
      if (!S.doc || holding) return; let changed = false; const get = small(320);
      for (const [i, s] of S.doc.slides.entries()) { const key = JSON.stringify([s.items, s.bg, S.doc.h, i && S.doc.slides[i - 1].items.filter((x) => x.flow)]); if (S.issues.get(s.id)?.key === key) continue; const wait = s.items.some((x) => { if (!x.src) return false; const p = hold(x.src, 320); return !p.ok && !p.bad; }); if (wait) continue; S.issues.set(s.id, { key, list: C.check(pen, S.doc, i, { pic: get }) }); changed = true; }
      if (changed) { strip(); LC.issues?.(); }
    }, 320);
  }

  /* ── Mão ── escolher, mover, mudar de tamanho */
  let holding = false, guides = [];
  const spot = (e) => { const b = ui.hand.getBoundingClientRect(); return { x: (e.clientX - b.left) / z, y: (e.clientY - b.top) / z }; }, box = (it) => C.boxOf(pen, it), inside = (p, b, m = 0) => p.x >= b.x - m && p.x <= b.x + b.w + m && p.y >= b.y - m && p.y <= b.y + b.h + m;
  function hit(p) {
    const list = [...slide().items].reverse(), on = list.find((x) => x.id === S.sel && x.kind === "text" && inside(p, box(x), 8)); if (on) return on;
    return list.find((x) => (x.kind === "text" ? C.lay(pen, x).boxes.some((b) => p.x >= b[0] - 14 && p.x <= b[2] + 14 && p.y >= b[1] - 14 && p.y <= b[3] + 14) : !x.deep && !x.full && inside(p, box(x), x.kind === "logo" ? 14 : 0))) || list.find((x) => x.full && !x.deep) || list.find((x) => x.deep && inside(p, box(x))) || null;
  }
  const setTop = (it, y) => { it.y = it.kind === "text" ? y + (it.at === "bottom" ? 1 : it.at === "middle" ? .5 : 0) * box(it).h : y; };
  function rails(axis, except) { const L = axis === "x" ? S.doc.w : S.doc.h, m = axis === "x" ? r1(S.doc.w * (look().margin || .078)) : r1(Math.max(S.doc.w * .078, S.doc.h * .062)), out = [0, m, L / 2, L - m, L]; for (const o of slide().items) if (o.id !== except && !o.full && !o.deep) { const b = box(o), a = axis === "x" ? b.x : b.y, l = axis === "x" ? b.w : b.h; out.push(a, a + l / 2, a + l); } return out; }
  /** Encosta no alvo mais perto. `edges`: os pontos do item que podem encostar. Devolve quanto falta. */
  function snap(axis, edges, except, off) { if (off) return 0; let best = null; for (const t of rails(axis, except)) for (const v of edges) { const d = t - v; if (Math.abs(d) * z < 6 && (!best || Math.abs(d) < Math.abs(best.d))) best = { d, t }; } if (best) guides.push({ axis, at: best.t }); return best?.d || 0; }
  function press(e) {
    if (e.button || holding) return; e.preventDefault(); if (page.contains(document.activeElement)) document.activeElement.blur(); page.focus({ preventScroll: true });
    const h = e.target.dataset?.h, p = spot(e), it = h ? item() : hit(p); if (!h && it?.id !== S.sel) choose(it?.id || null); if (!it) return;
    const before = shot(), o = structuredClone(it), b0 = box(it), pan = !h && it.kind === "picture" && (it.full || S.reframe === it.id); let moved = false; ui.hand.setPointerCapture(e.pointerId);
    const move = (ev) => {
      const q = spot(ev); let dx = q.x - p.x, dy = q.y - p.y; if (!moved && Math.hypot(dx, dy) * z < 3) return; moved = holding = true; guides = [];
      if (pan) reframe(it, o, dx, dy); else if (h) stretch(it, o, b0, h, dx, dy, ev.metaKey);
      else { if (ev.shiftKey) Math.abs(dx) > Math.abs(dy) ? (dy = 0) : (dx = 0); const x = b0.x + dx, y = b0.y + dy; dx += snap("x", [x, x + b0.w / 2, x + b0.w], it.id, ev.metaKey || (ev.shiftKey && !dx)); dy += snap("y", [y, y + b0.h / 2, y + b0.h], it.id, ev.metaKey || (ev.shiftKey && !dy)); it.x = r1(o.x + dx); it.y = r1(o.y + dy); }
      stage();
    };
    const end = (ev) => {
      ui.hand.removeEventListener("pointermove", move); ui.hand.removeEventListener("pointerup", end); ui.hand.removeEventListener("pointercancel", end); holding = false; guides = []; if (!moved) return;
      if (ev.type === "pointercancel") { Object.assign(it, o); return show(); } if (pan) it.hand = true; else { slide().auto = false; if (it.kind === "text" && h) (it.own ||= {}).size = it.size; } lastKey = ""; commit(before); LC.panel();
    };
    ui.hand.addEventListener("pointermove", move); ui.hand.addEventListener("pointerup", end); ui.hand.addEventListener("pointercancel", end);
  }
  function reframe(it, o, dx, dy) { const c = C.crop(o), cx = c.sx + c.sw / 2, cy = c.sy + c.sh / 2; it.fx = clamp((cx - dx / c.k) / o.iw, c.sw / 2 / o.iw, 1 - c.sw / 2 / o.iw); it.fy = clamp((cy - dy / c.k) / o.ih, c.sh / 2 / o.ih, 1 - c.sh / 2 / o.ih); }
  function stretch(it, o, b, h, dx, dy, free) {
    const L = h.includes("w"), R = h.includes("e"), T = h.includes("n"), B = h.includes("s"), corner = (L || R) && (T || B), right = b.x + b.w, bottom = b.y + b.h;
    const wide = () => { const v = L ? b.x + dx : right + dx, s = snap("x", [v], it.id, free); return L ? right - v - s : v + s - b.x; }, high = () => { const v = T ? b.y + dy : bottom + dy, s = snap("y", [v], it.id, free); return T ? bottom - v - s : v + s - b.y; };
    if (corner || it.kind === "logo") {
      const f = Math.max((it.kind === "text" ? 60 : 36) / b.w, wide() / b.w, .05); if (it.kind === "text") { it.size = clamp(+(o.size * (o.fit || 1) * f).toFixed(1), 14, 700); it.fit = 1; it.w = r1(b.w * f); if (o.card) it.card = { ...o.card, pad: r1((o.card.pad ?? 26) * f) }; } else { it.w = r1(b.w * f); if (it.kind !== "logo") it.h = r1(b.h * f); }
      it.full = false; const n = box(it); it.x = r1(L ? right - n.w : b.x); setTop(it, T ? bottom - n.h : b.y);
    } else if (L || R) { const w = Math.max(it.kind === "text" ? 100 : 40, wide()); it.w = r1(w); it.x = r1(L ? right - w : b.x); it.full = false; if (it.kind === "text") setTop(it, b.y); }
    else { const v = Math.max(40, high()); it.h = r1(v); it.y = r1(T ? bottom - v : b.y); it.full = false; }
  }
  function twice(e) { const it = hit(spot(e)); if (!it) return; if (it.kind === "text") { choose(it.id); LC.write(); } else if (it.kind === "picture" && !it.full) { S.sel = it.id; S.reframe = S.reframe === it.id ? null : it.id; marks(); LC.panel(); } }
  /** O que aparece por cima do slide e não é exportado: seleção, guias e área segura. */
  function marks() {
    if (!ui.hand) return; const out = [], it = item(), W = S.doc.w, H = S.doc.h, at = (x, y, w, h) => `left:${x * z}px;top:${y * z}px;width:${w * z}px;height:${h * z}px`;
    if (S.safe) {
      const mx = r1(W * .078), my = r1(Math.max(W * .078, H * .062)); out.push(el("div", { class: "lc-margem", style: at(mx, my, W - 2 * mx, H - 2 * my) }), el("div", { class: "lc-conta", style: at(W - 190, 0, 190, 118) }, el("span", {}, "Page number")));
      const g = H * .75; if (!S.cur && g < W - 2) out.push(el("div", { class: "lc-grade", style: at((W - g) / 2, 0, g, H) }, el("span", {}, "Profile grid")));
    }
    for (const g of guides) out.push(el("div", { class: "lc-guia " + g.axis, style: g.axis === "x" ? `left:${g.at * z}px` : `top:${g.at * z}px` }));
    if (it) { const b = box(it), hs = it.kind === "text" ? ["nw", "ne", "se", "sw", "e", "w"] : it.kind === "logo" ? ["nw", "ne", "se", "sw"] : it.full ? [] : ["nw", "ne", "se", "sw", "n", "e", "s", "w"], m = it.kind === "text" ? 8 : 0; out.push(el("div", { class: "lc-sel" + (it.full ? " todo" : "") + (S.reframe === it.id ? " mira" : ""), style: `left:${b.x * z - m}px;top:${b.y * z - m}px;width:${b.w * z + 2 * m}px;height:${b.h * z + 2 * m}px` }, S.reframe === it.id ? [] : hs.map((h) => el("i", { "data-h": h })))); }
    ui.hand.replaceChildren(...out);
  }

  /* ── Slides: pôr, tirar, arrastar ── */
  function add(o = {}, at = S.cur + 1) { if (S.doc.slides.length >= C.MAX) { toast(`Instagram takes up to ${C.MAX} slides`); return; } act(() => { const s = C.slide(o); S.doc.slides.splice(at, 0, s); S.cur = at; S.sel = null; C.dress(pen, S.doc, null, { only: [s.id] }); }); $1("[aria-current]", ui.strip)?.scrollIntoView({ block: "nearest", inline: "nearest" }); }
  const copyOf = (s) => { const c = structuredClone(s); c.id = C.rid(); c.note = null; for (const it of c.items) it.id = C.rid(); return c; };
  function twin() { if (S.doc.slides.length >= C.MAX) { toast(`Instagram takes up to ${C.MAX} slides`); return; } act(() => { S.doc.slides.splice(S.cur + 1, 0, copyOf(slide())); S.cur++; S.sel = null; }); }
  function cut() { if (S.doc.slides.length === 1) { toast("A carousel needs at least one slide"); return; } act(() => { S.doc.slides.splice(S.cur, 1); S.cur = Math.min(S.cur, S.doc.slides.length - 1); S.sel = null; }); }
  function out() { const it = item(); if (!it) return; act(() => { const s = slide(); s.items = s.items.filter((x) => x !== it); S.sel = null; if (s.auto) tidy(s); }); }
  let dropped = 0;   // soltar uma miniatura não é clicar nela
  function lift(e) {
    if (e.button) return; const b = e.currentTarget, x0 = e.clientX, id = b.dataset.id; let going = false, to = -1; const bar = el("div", { class: "lc-cai" });
    const move = (ev) => {
      if (!going) { if (Math.abs(ev.clientX - x0) < 6) return; going = holding = true; b.setPointerCapture(e.pointerId); b.classList.add("vai"); ui.strip.append(bar); }
      const r = ui.strip.getBoundingClientRect(); if (ev.clientX < r.left + 40) ui.strip.scrollLeft -= 12; else if (ev.clientX > r.right - 40) ui.strip.scrollLeft += 12; b.style.transform = `translateX(${ev.clientX - x0}px)`;
      const all = $$(".lc-mini", ui.strip); to = all.findIndex((m) => m !== b && ev.clientX < m.offsetLeft + m.offsetWidth / 2 - ui.strip.scrollLeft + r.left); if (to < 0) to = all.length; bar.style.left = (to < all.length ? all[to].offsetLeft - 6 : all.at(-1).offsetLeft + all.at(-1).offsetWidth + 4) + "px";
    };
    const end = (ev) => {
      removeEventListener("pointermove", move); removeEventListener("pointerup", end); removeEventListener("pointercancel", end); if (!going) return; holding = false; bar.remove(); b.classList.remove("vai"); b.style.transform = ""; dropped = performance.now();
      const from = S.doc.slides.findIndex((s) => s.id === id); if (ev.type === "pointercancel" || to < 0) return show(); shift(from, to > from ? to - 1 : to);
    };
    addEventListener("pointermove", move); addEventListener("pointerup", end); addEventListener("pointercancel", end);
  }
  function shift(from, to) { to = clamp(to, 0, S.doc.slides.length - 1); if (from === to || from < 0) return show(); const on = slide().id; act(() => { const [s] = S.doc.slides.splice(from, 1); S.doc.slides.splice(to, 0, s); S.cur = S.doc.slides.findIndex((x) => x.id === on); }); }

  /* ── Imagens que entram ── */
  async function bring(asks, { replace = null } = {}) {   // asks: [{item}|{video,t}|{path}|File]
    const d = S.doc, sid = slide().id, got = []; page.classList.add("espera");
    try {
      for (const a of asks) try {
        if (a instanceof File) { if (!/^image\//.test(a.type) && !/\.(heic|heif|tiff?|jpe?g|png|webp|gif)$/i.test(a.name)) throw new Error(`${a.name} isn't a picture`); const at = window.LujanMac?.where(a) || ""; let p = at && await api(ID + "/imagem", { id: d.id, path: at }).catch(() => null); if (!p) { const r = await fetch(`/api/lujan/${ID}/imagem?id=${d.id}&name=${encodeURIComponent(a.name)}`, { method: "POST", headers: { "Content-Type": "application/octet-stream" }, body: a }); p = await r.json().catch(() => ({})); if (!r.ok) throw new Error(p.error || "The picture didn't arrive"); } got.push(p); }
        else got.push(await api(ID + "/imagem", { id: d.id, ...a }));
      } catch (e) { toast(e.message); }
    } finally { page.classList.remove("espera"); }
    if (!got.length || S.doc !== d && S.doc?.id !== d.id) return; const i = S.doc.slides.findIndex((s) => s.id === sid); if (i < 0) return; S.cur = i;
    act(() => {
      const s = slide(), old = replace && item(replace); if (old) { Object.assign(old, { faces: [], focus: null, map: "", name: "" }, got[0], { zoom: 1, fx: .5, fy: .5, hand: false }); if (got[0].focus?.box) { const b = got[0].focus.box; old.fx = (b[0] + b[2]) / 2; old.fy = (b[1] + b[3]) / 2; } got.splice(0, 1); S.sel = old.id; }
      for (const p of got) { const n = { id: C.rid(), kind: "picture", x: 0, y: 0, w: S.doc.w, h: S.doc.h, fx: .5, fy: .5, zoom: 1, ...p }; if (s.auto) { const k = C.portrait(n) ? 0 : C.picsOf(s).length; s.items.splice(k, 0, n); } else { const w = Math.min(S.doc.w * .6, S.doc.h * .5 * n.iw / n.ih); n.w = r1(w); n.h = r1(w * n.ih / n.iw); n.x = r1((S.doc.w - n.w) / 2); n.y = r1((S.doc.h - n.h) / 2); s.items.push(n); } S.sel = n.id; }
      if (s.auto) C.dress(pen, S.doc, null, { only: [s.id] });
    });
  }

  /* ── Teclado, copiar e colar ── */
  const typing = (t) => t?.matches?.("textarea, select, input:not([type=range]):not([type=checkbox]):not([type=color])");
  function key(e) {
    if (!S.doc) return; const cmd = e.metaKey || e.ctrlKey, k = e.key.toLowerCase(), t = e.target; if (cmd && !e.altKey && k === "z" && t !== ui.name) { e.preventDefault(); return e.shiftKey ? step(redo, undo) : step(undo, redo); }
    if (typing(t)) { if (e.key === "Escape") { t.blur(); page.focus({ preventScroll: true }); } return; }
    if (cmd && k === "d") { e.preventDefault(); const it = item(); if (it) act(() => { const n = { ...structuredClone(it), id: C.rid(), x: it.x + 40, y: it.y + 40, full: false, free: true }; if (it.full) Object.assign(n, { x: 200, y: 200, w: r1(S.doc.w * .5), h: r1(S.doc.h * .5) }); slide().items.push(n); slide().auto = false; S.sel = n.id; }); else twin(); return; }
    if (cmd && k === "e") { e.preventDefault(); return LC.exportAll(); } if (cmd) return;
    if (e.key === "Escape") { if (S.reframe) { S.reframe = null; marks(); LC.panel(); } else choose(null); return; }
    if (e.key === "Backspace" || e.key === "Delete") { e.preventDefault(); if (item()) out(); else if (t.closest?.(".lc-fita")) { cut(); $1("[aria-current]", ui.strip)?.focus(); } return; }
    if (e.key === "Enter" && item()?.kind === "text" && !t.closest?.("button")) { e.preventDefault(); return LC.write(); }
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (!d || t.matches?.("input")) return; e.preventDefault(); const it = item();
    if (it && !it.full && !t.closest?.(".lc-fita")) { const n = e.shiftKey ? 10 : 1; act(() => { it.x += d[0] * n; it.y += d[1] * n; slide().auto = false; }, { key: "nudge" + it.id }); }
    else if (d[0]) { if (e.altKey && t.closest?.(".lc-fita")) shift(S.cur, S.cur + d[0]); else pick(S.cur + d[0]); if (t.closest?.(".lc-fita")) $1("[aria-current]", ui.strip)?.focus(); }
  }
  const mine = (e) => here && S.doc && !typing(e.target) && !$1(".overlay:not(.hidden)"), TAG = "lujan-carousel:";
  for (const k of ["copy", "cut"]) document.addEventListener(k, (e) => { if (!mine(e)) return; e.preventDefault(); const it = item(); e.clipboardData.setData("text/plain", TAG + JSON.stringify(it ? { item: it } : { slide: slide() })); if (k === "cut") it ? out() : cut(); });
  document.addEventListener("paste", async (e) => {
    if (!mine(e)) return; const files = [...e.clipboardData.files].filter((f) => /^image\//.test(f.type)); if (files.length) { e.preventDefault(); return bring(files); } const text = e.clipboardData.getData("text/plain"); if (!text) return; e.preventDefault();
    if (!text.startsWith(TAG)) { act(() => { const n = C.slide({ body: text.trim().slice(0, 600) }).items[0]; place(n); }); return; } let o; try { o = JSON.parse(text.slice(TAG.length)); } catch { return; }
    const items = o.item ? [o.item] : o.slide.items, far = items.filter((x) => x.src && !x.src.includes(S.doc.id)); try { for (const x of far) x.src = (await api(ID + "/imagem", { id: S.doc.id, src: x.src, name: x.name })).src; } catch (er) { toast(er.message); return; }
    if (o.slide) { if (S.doc.slides.length >= C.MAX) { toast(`Instagram takes up to ${C.MAX} slides`); return; } act(() => { S.doc.slides.splice(S.cur + 1, 0, copyOf(o.slide)); S.cur++; S.sel = null; }); }
    else act(() => { const twinHere = slide().items.some((x) => x.id === o.item.id), n = { ...o.item, id: C.rid(), free: true }; if (twinHere && !n.full) { n.x += 40; n.y += 40; } slide().items.push(n); slide().auto = false; S.sel = n.id; });
  });
  /** Um texto a mais, solto no meio do slide. */
  function place(n) { const s = slide(); s.items.push(n); C.clothe(S.doc, S.cur, look()); n.free = true; n.w = r1(S.doc.w * .7); n.x = r1(S.doc.w * .15); n.y = r1(S.doc.h * .5); n.at = "middle"; s.auto = false; S.sel = n.id; }

  Object.defineProperties(LC, { pen: { get: () => pen }, ui: { get: () => ui }, undoing: { get: () => undo.length } }); Object.assign(LC, { slide, item, look, tidy, act, show, stage, choose, pick, add, twin, cut, out, bring, place, box, setTop, paint, small, large, hold, push, open, make, load, page: () => page, api: (u, b) => api(ID + (u ? "/" + u : ""), b), pickReframe: (id) => { S.reframe = id; marks(); LC.panel(); } });

  /* ── Início ── */
  function enter() { here = true; if (!C) { ready.then(() => { if (here) enter(); }); return; } if (S.doc) { size(); show(); } else { home(); load(); } }
  page = window.Lujan.addArea({ id: ID, label: "Carousels", title: "Instagram carousels", after: $1('#ljAreas [data-area="pesquisa"]') ? "pesquisa" : "refs", enter, leave: () => { here = false; push(); }, key });
  page.classList.add("lc"); page.addEventListener("dragover", (e) => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); e.dataTransfer.dropEffect = S.doc ? "copy" : "none"; page.classList.toggle("solta", !!S.doc); } }); page.addEventListener("dragleave", (e) => { if (!page.contains(e.relatedTarget)) page.classList.remove("solta"); });
  page.addEventListener("drop", (e) => { if (!e.dataTransfer.files.length) return; e.preventDefault(); e.stopPropagation(); page.classList.remove("solta"); dragDepth = 0; document.body.classList.remove("file-drag"); if (!S.doc) return; const on = ui.hand.contains(e.target) || e.target === ui.hand ? hit(spot(e)) : null, one = e.dataTransfer.files.length === 1; bring([...e.dataTransfer.files], { replace: one && on?.kind === "picture" ? on.id : null }); });
  const js = (f) => new Promise((ok, no) => { const s = el("script", { src: `lujan/${f}.js` }); s.async = false; s.onload = ok; s.onerror = no; document.body.append(s); });
  const ready = Promise.all([js("carrosseis-desenho"), js("carrosseis-painel")]).then(() => { C = window.Carrossel; pen = document.createElement("canvas").getContext("2d"); });
  /** Para a área Research: uma ideia vira um carrossel. */
  window.LujanCarrosseis = { open, fromIdea: async (o) => { const d = await api(ID, { action: "idea", ...o }); return { id: d.id, name: d.name }; } };
})();
