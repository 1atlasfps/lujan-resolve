/* Lujan Resolve: a área Research. As ideias em cartões, cada uma com o seu roteiro; a semana desenhada como a linha do
   tempo do editor (Film, Edit e Post são as trilhas, as ideias são os clipes, a agulha roxa é agora); e o que cada post trouxe.
   Os dados moram no servidor (pesquisa-servidor.js). Tudo se guarda sozinho, e cada ação é um passo do Cmd+Z,
   também as que o Claude faz com a página aberta. */
(function () {
  "use strict";
  const { $1, $$, el, api, seg } = LJ, ID = "pesquisa", me = "p" + Math.random().toString(36).slice(2, 10), SVG = "http://www.w3.org/2000/svg";
  const STATES = [["new", "New"], ["liked", "Liked"], ["production", "In production"], ["posted", "Posted"], ["discarded", "Discarded"]], STATE = Object.fromEntries(STATES);
  const FORMATS = { reel: { name: "Reel", size: "9:16", ratio: "9/16", template: "vertical-1080" }, classic: { name: "4:3 video", size: "4:3", ratio: "4/3", template: "classic-1080" }, carousel: { name: "Carousel", size: "4:5", ratio: "4/5" } };
  const KINDS = [["film", "Film"], ["edit", "Edit"], ["post", "Post"]], SURE = { low: ["A guess", 1], medium: ["Fairly sure", 2], high: ["Quite sure", 3] };
  const NUMBERS = [["views", "Views"], ["saves", "Saves"], ["shares", "Shares"], ["followers", "New followers"]];
  let doc = null, failed = false, undo = [], redo = [], queue = Promise.resolve(), waiting = 0, pending = null, visits = 0, menu = null, projects = new Map(), draft = null, page = null, ruler = null;
  const view = { tab: "ideas", state: "all", format: "all", text: "", open: null, week: 0 }, scrolls = new Map();

  /* ── Datas e números ── */
  const pad = (n) => String(n).padStart(2, "0"), iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, today = () => iso(new Date());
  const date = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, (m || 1) - 1, d || 1, 12); }, plus = (s, n) => { const d = date(s); d.setDate(d.getDate() + n); return iso(d); }, days = (a, b) => Math.round((date(b) - date(a)) / 864e5);
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"], WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const dayName = (s) => WEEKDAYS[date(s).getDay()], short = (s) => { const d = date(s); return `${d.getDate()} ${MONTHS[d.getMonth()]}`; };
  const full = (s) => { if (!s) return ""; const [y, m, d] = s.split("-"); return [d && String(+d), m && MONTHS[m - 1], y].filter(Boolean).join(" "); };   // 8 Jan 2026, Jan 2026 ou 2026
  const monday = (n = 0) => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - (d.getDay() + 6) % 7 + n * 7); return iso(d); };
  const num = (n) => (n == null ? "" : Number(n).toLocaleString("en-US")), many = (n, a, b = a + "s") => `${num(n)} ${n === 1 ? a : b}`;
  /** O número como o Instagram mostra: 12.3K, 1,2 mil, 12.345. Devolve null se estiver vazio, NaN se não for um número. */
  function parse(s) {
    s = String(s).trim().toLowerCase(); if (!s) return null; const m = /^([\d.,\s]+)(k|mil|mi|m|b|bi)?$/.exec(s); if (!m) return NaN; const by = { k: 1e3, mil: 1e3, m: 1e6, mi: 1e6, b: 1e9, bi: 1e9 }[m[2]];
    return Math.round(by ? parseFloat(m[1].replace(/\s/g, "").replace(",", ".")) * by : Number(m[1].replace(/[.,\s]/g, "")));
  }
  const plain = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase(), nid = (p) => p + "_" + [...crypto.getRandomValues(new Uint8Array(4))].map((b) => b.toString(16).padStart(2, "0")).join("");

  /* ── Dados ── */
  const find = (id) => (draft?.id === id ? draft : doc?.ideas.find((i) => i.id === id)), title = (i) => i.name || i.hook || "Untitled idea";
  const planOf = (id, kind) => doc.tasks.filter((t) => t.idea === id && (!kind || t.kind === kind)).sort((a, b) => a.date.localeCompare(b.date)), ideaOf = (project) => (project && doc ? doc.ideas.find((i) => i.project === project) : null);
  const nameOf = (i) => { if (i.name) return i.name; const w = i.hook.replace(/[/\\:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim(); return w.length <= 42 ? w || "New video" : w.slice(0, 42).replace(/\s+\S*$/, ""); };   // sem nome, as primeiras palavras do gancho
  async function load() { try { doc = await api("pesquisa"); failed = false; } catch { failed = true; } mark(); }
  async function loadProjects() { try { const r = await fetch("/api/projects?archived=all", { cache: "no-store" }); projects = new Map((await r.json()).projects.map((p) => [p.id, p])); } catch { /* fica com o que já sabia */ } }
  /** A mudança aparece na hora; a resposta do servidor só confirma. */
  function local(changes) {
    for (const c of changes) {
      if (c.idea) {
        const k = doc.ideas.findIndex((x) => x.id === c.idea);
        if (c.put) { if (k < 0) doc.ideas.splice(c.at ?? 0, 0, { ...c.put, id: c.idea }); else doc.ideas[k] = { ...c.put, id: c.idea }; } else if (k < 0) continue;
        else if (c.remove) { doc.ideas.splice(k, 1); doc.tasks = doc.tasks.filter((t) => t.idea !== c.idea); } else doc.ideas[k] = { ...doc.ideas[k], ...c.set };
      } else if (c.task) {
        const k = doc.tasks.findIndex((x) => x.id === c.task); if (c.remove) { if (k >= 0) doc.tasks.splice(k, 1); continue; }
        const t = { idea: null, text: "", done: false, ...(k < 0 || c.put ? {} : doc.tasks[k]), ...(c.put || c.set), id: c.task }; if (k < 0) doc.tasks.splice(c.at ?? doc.tasks.length, 0, t); else doc.tasks[k] = t;
      } else if (c.followers) { doc.followers = doc.followers.filter((f) => f.date !== c.followers); if (c.count != null) doc.followers.push({ date: c.followers, count: c.count, ...(c.note ? { note: c.note } : {}) }); doc.followers.sort((a, b) => a.date.localeCompare(b.date)); }
      else if (c.goal) doc.goal = c.goal;
    }
  }
  function merge(r) {
    doc.revision = r.revision; if (waiting > 1) return;   // há outra mudança a caminho: a resposta dela é a que vale
    for (const i of r.ideas) { const k = doc.ideas.findIndex((x) => x.id === i.id); if (k >= 0) doc.ideas[k] = i; } if (r.week) Object.assign(doc, r.week);
  }
  const post = (changes, label) => { waiting++; return api("pesquisa", { changes, label, from: me }).then((r) => { merge(r); return r; }).finally(() => { waiting--; }); };
  const inLine = (work) => (queue = queue.then(work).catch(async (e) => { toast(e.message); await load(); paint(); return null; }));
  /** Uma ação: muda na tela, guarda, e vira um passo do Cmd+Z. `join`: o que se digita numa mesma visita ao campo é um passo só. */
  function act(changes, label, { keep = true, join = null } = {}) {
    local(changes); mark();
    return inLine(async () => {
      const r = await post(changes, label); if (!keep) return r;
      if (!(join && undo.at(-1)?.join === join)) { undo.push({ label, changes: r.undo, join }); if (undo.length > 200) undo.shift(); } redo.length = 0; return r;
    });
  }
  const still = (c) => { const o = c.idea && c.set && find(c.idea); return !!o && Object.entries(c.set).every(([k, v]) => JSON.stringify(o[k]) === JSON.stringify(v)); };   // desfazer isto não mudaria nada
  async function step(from, to, word) {
    flush(); await queue; let s; while ((s = from.pop()) && s.changes.length && s.changes.every(still)); if (!s) { toast(word === "Undone" ? "Nothing to undo here" : "Nothing to redo here"); return; }
    local(s.changes); mark(); paint(); toast(`${word}: ${s.label || "last change"}`);
    inLine(async () => { const r = await post(s.changes, `${word}: ${s.label}`); to.push({ label: s.label, changes: r.undo }); });
  }
  const back = () => step(undo, redo, "Undone"), forward = () => step(redo, undo, "Redone"), flush = () => pending?.();
  const setIdea = (i, set, label, opts) => {
    if (i !== draft) return act([{ idea: i.id, set }], label, opts); const o = { ...draft, ...set }; if (!o.hook.trim() && !o.points.length && !o.why) { Object.assign(draft, set); return queue; } draft = null; return act([{ idea: o.id, put: o }], "idea added", opts);   // a ideia nova só existe depois da primeira palavra
  };
  function setState(i, state) {
    if (i.state === state) return; const set = { state }, more = []; if (state === "posted" && !i.posted) { const t = planOf(i.id, "post")[0]; set.posted = t && t.date <= today() ? t.date : today(); }
    if (state === "posted") for (const t of planOf(i.id)) if (!t.done && t.date <= today()) more.push({ task: t.id, set: { done: true } }); return more.length ? act([{ idea: i.id, set }, ...more], `moved to ${STATE[state]}`) : setIdea(i, set, `moved to ${STATE[state]}`);
  }

  /* ── Peças ── */
  const star = () => { const s = document.createElementNS(SVG, "svg"), u = document.createElementNS(SVG, "use"); s.setAttribute("aria-hidden", "true"); u.setAttribute("href", "#ljEstrela"); s.append(u); return s; };
  const svg = (tag, a = {}, ...kids) => { const e = document.createElementNS(SVG, tag); for (const [k, v] of Object.entries(a)) if (v != null) e.setAttribute(k, v); e.append(...kids.flat().filter((x) => x != null)); return e; };
  function frame(i, size = "") {   // a forma do formato; quando o vídeo existe, a capa dele
    const p = i.project && projects.get(i.project);
    return el("i", { class: `lj-pq-quadro ${i.format} ${size}`, style: `aspect-ratio:${FORMATS[i.format].ratio}`, "aria-hidden": "true" }, p?.thumb && size !== "mini" ? el("img", { src: `/api/projects/thumb?id=${encodeURIComponent(p.id)}&v=${p.thumb}`, alt: "", draggable: "false" }) : null);
  }
  const btn = (text, onclick, more = {}) => el("button", { type: "button", class: "btn tiny", onclick, ...more }, text), quiet = (text, onclick, more = {}) => el("button", { type: "button", class: "lj-link", onclick, ...more }, text);
  const cross = (label, onclick) => el("button", { type: "button", class: "lj-pq-x", "aria-label": label, title: label, onclick }, svg("svg", { viewBox: "0 0 10 10", "aria-hidden": "true" }, svg("path", { d: "M1.5 1.5l7 7M8.5 1.5l-7 7" })));
  const sure = (i) => (i.sure ? el("span", { class: "lj-pq-certeza", title: i.sure.because || null }, el("span", { "aria-hidden": "true" }, [1, 2, 3].map((n) => el("i", { class: n <= SURE[i.sure.level][1] ? "on" : null }))), SURE[i.sure.level][0]) : null);
  function pickState(i) {
    const s = el("select", { class: "lj-pq-estado", "aria-label": "State", "data-k": `${i.id}.estado` }, STATES.map(([k, t]) => el("option", { value: k }, t))); s.value = i.state;
    s.addEventListener("change", () => { setState(i, s.value); paint(); }); return s;
  }
  const like = (i) => (["new", "liked"].includes(i.state) ? el("button", { type: "button", class: "lj-pq-estrela", "data-k": `${i.id}.estrela`, "aria-pressed": String(i.state === "liked"), "aria-label": i.state === "liked" ? "Liked. Take the star off" : "Like this idea", title: i.state === "liked" ? "Liked" : "Like", onclick: () => { setState(i, i.state === "liked" ? "new" : "liked"); paint(); } }, star()) : null);
  const sourceLink = (s) => (s.url ? el("a", { href: s.url, target: "_blank", rel: "noreferrer noopener", title: s.url }, s.title || s.url.replace(/^https?:\/\/(www\.)?/, "").split("/")[0]) : el("span", {}, s.title));
  /** Um campo que se guarda sozinho: 0,6 s depois da última tecla, e ao sair. */
  function field(k, value, save, { tag = "textarea", ...more } = {}) {
    const f = el(tag, { "data-k": k, spellcheck: "false", autocomplete: "off", ...(tag === "textarea" ? { rows: "1" } : {}), ...more }); f.value = value ?? ""; let from = f.value, last = f.value, timer = 0, visit = 0;
    const store = () => { clearTimeout(timer); if (pending === store) pending = null; if (f.value === last) return; last = f.value; save(f.value, `${k}#${visit}`, f); };
    f.addEventListener("focus", () => { from = last = f.value; visit = ++visits; }); f.addEventListener("input", () => { clearTimeout(timer); pending = store; timer = setTimeout(store, 600); }); f.addEventListener("blur", store);
    f.dirty = () => f.value !== from; f.reset = () => { f.value = from; }; return f;
  }
  const textOf = (i, key, label, more) => field(`${i.id}.${key}`, i[key], (v, join) => { setIdea(find(i.id) || i, { [key]: v }, label, { join }); }, more);
  /** Um número que aceita 12.3K ou 1,2 mil. */
  function number(k, value, save, more = {}) {
    const f = el("input", { type: "text", inputmode: "numeric", autocomplete: "off", spellcheck: "false", "data-k": k, ...more }); let from; const show = (v) => { f.value = num(v); from = f.value; }; show(value);
    const store = (enter) => { const v = parse(f.value); if (Number.isNaN(v)) { toast("Type a number, like 1,261 or 12.3K"); show(value); return; } const same = v === value; value = v; show(v); if (!same || enter) save(v, enter); };
    f.addEventListener("focus", () => f.select()); f.addEventListener("change", () => store(false)); f.dirty = () => f.value !== from; f.reset = () => { f.value = from; }; f.enter = () => store(true); return f;
  }

  /* ── Ideias ── */
  const nextDay = (i) => { const now = today(), t = planOf(i.id).filter((x) => !x.done && x.date >= now); return (t.find((x) => x.kind === "post") || t.at(-1))?.date || null; };
  function shown() {
    const words = plain(view.text).split(/\s+/).filter(Boolean), hay = (i) => plain([i.hook, i.name, i.topic, i.why, i.cta, i.notes, FORMATS[i.format].name, STATE[i.state], ...i.points, ...i.shots.map((s) => s.what), ...i.sources.map((s) => s.title)].join(" "));
    return doc.ideas.map((i, n) => [i, n]).filter(([i]) => (view.state === "all" ? i.state !== "discarded" : i.state === view.state) && (view.format === "all" || i.format === view.format) && (!words.length || words.every((w) => hay(i).includes(w))))
      .sort(([a, x], [b, y]) => (nextDay(a) || "9").localeCompare(nextDay(b) || "9") || x - y).map(([i]) => i);   // primeiro o que vai ao ar antes
  }
  function card(i) {
    const post = planOf(i.id, "post").find((t) => !t.done && t.date >= today()), extra = i.sources.length - 2;
    return el("article", { class: `lj-pq-carta ${i.state}`, "data-id": i.id }, frame(i),
      el("div", { class: "lj-pq-corpo" }, el("h3", {}, el("button", { type: "button", class: "lj-pq-abrir", "data-k": `${i.id}.abrir`, onclick: () => open(i.id) }, i.hook || "Untitled idea")), i.why ? el("p", { class: "lj-pq-porque" }, i.why) : null,
        i.sources.length ? el("ul", { class: "lj-pq-fontes" }, i.sources.slice(0, 2).map((s) => el("li", {}, sourceLink(s), s.date ? el("time", { datetime: s.date }, full(s.date)) : null)), extra > 0 ? el("li", {}, `${extra} more`) : null) : null,
        el("div", { class: "lj-pq-pe" }, pickState(i), el("span", {}, FORMATS[i.format].name), sure(i), post ? el("span", {}, `Posts ${dayName(post.date)} ${short(post.date)}`) : i.state === "posted" && i.posted ? el("span", {}, `Posted ${short(i.posted)}`) : null, like(i))));
  }
  function ideas() {
    const list = shown(), n = Object.fromEntries(STATES.map(([k]) => [k, doc.ideas.filter((i) => i.state === k).length])), all = doc.ideas.length - n.discarded;
    const tab = (k, t, c) => el("button", { type: "button", "aria-pressed": String(view.state === k), "data-k": `estado.${k}`, onclick: () => { view.state = k; paint(); } }, t, el("b", {}, String(c)));
    const box = el("div", { class: "lj-pq-rola", "data-rola": "ideias" }, list.length ? el("div", { class: "lj-pq-cartas" }, list.map(card)) : !doc.ideas.length
      ? el("div", { class: "lj-pq-vazio" }, el("p", {}, "No ideas yet."), el("p", { class: "hint" }, "Ask Claude to research your niche, or write the first one yourself."), btn("New idea", create, { class: "btn" }))
      : el("div", { class: "lj-pq-vazio" }, el("p", {}, view.text ? `Nothing matches “${view.text}”.` : `Nothing ${view.state === "all" ? "here" : `is ${STATE[view.state].toLowerCase()}`}${view.format === "all" ? "" : ` as ${FORMATS[view.format].name.toLowerCase()}`} yet.`), view.text || view.format !== "all" || view.state !== "all" ? btn("Show every idea", () => { Object.assign(view, { text: "", format: "all", state: "all" }); paint(); }) : null));
    return [el("div", { class: "lj-pq-estados", role: "group", "aria-label": "State" }, tab("all", "All", all), STATES.map(([k, t]) => tab(k, t, n[k]))), box];
  }
  function create() {
    flush(); draft = { id: nid("i"), hook: "", name: "", topic: "", format: view.format === "all" ? "reel" : view.format, state: "new", why: "", sure: null, sources: [], points: [], shots: [], cta: "", notes: "", refs: [], project: null, carousel: null, posted: null, link: "", numbers: null, lesson: "", by: "kevin", created: new Date().toISOString() };
    view.open = draft.id; paint(); $1(".lj-pq-gancho", page)?.focus();
  }
  function open(id) { flush(); view.tab = "ideas"; view.open = id; if (draft && draft.id !== id) draft = null; paint(); $1(".lj-pq-ficha", page)?.focus({ preventScroll: true }); }
  function close() { flush(); const id = view.open; view.open = null; draft = null; paint(); $1(`[data-k="${id}.abrir"]`, page)?.focus({ preventScroll: true }); }

  /* ── Uma ideia ── */
  /** Lista de linhas que a pessoa escreve, reordena e apaga: os pontos e as tomadas. */
  function list(i, key, cols, { label, add, empty }) {
    const rowsOf = () => { const v = (find(i.id) || i)[key]; return v.length ? v : [null]; }, box = el(key === "points" ? "ol" : "ul", { class: `lj-pq-linhas ${key}`, "aria-label": label }), wrap = el("div", {}, box);
    const read = () => [...box.children].map((r) => { const v = $$("textarea", r).map((t) => t.value); return cols.length > 1 ? Object.fromEntries(cols.map((c, n) => [c.key, v[n]])) : v[0]; }).filter((v) => (typeof v === "string" ? v.trim() : Object.values(v).some((x) => x.trim())));
    const save = (what, join) => { const v = read(), o = find(i.id) || i; if (JSON.stringify(v) !== JSON.stringify(o[key])) setIdea(o, { [key]: v }, what, { join }); }, numbers = () => [...box.children].forEach((r, n) => { $1(".lj-pq-n", r).textContent = n + 1; });
    const fresh = (after, first = "") => { const r = row(cols.length > 1 ? {} : first, box.children.length); after ? after.after(r) : box.append(r); numbers(); $1("textarea", r).focus(); return r; };
    const move = (r, by) => { const to = by < 0 ? r.previousElementSibling : r.nextElementSibling; if (!to) return; const at = document.activeElement; flush(); by < 0 ? to.before(r) : to.after(r); numbers(); save(`${label.toLowerCase()} reordered`); at?.focus(); };
    const drop = (r) => { flush(); const near = r.previousElementSibling || r.nextElementSibling; r.remove(); if (!box.children.length) box.append(row(null, 0)); numbers(); save(`${add.toLowerCase()} removed`); const t = $1("textarea", near || box); t.focus(); t.setSelectionRange(t.value.length, t.value.length); };
    function row(v, n) {
      const r = el("li", {}, el("span", { class: "lj-pq-n", draggable: "true", title: "Drag to change the order" }, String(n + 1)), cols.map((c, k) => { const t = field(`${i.id}.${key}.${n}.${k}`, cols.length > 1 ? v?.[c.key] : v, (_, join) => save(`${add.toLowerCase()} edited`, join), { placeholder: v == null && n === 0 ? c.empty || "" : "", "aria-label": `${add} ${n + 1}${c.name ? `, ${c.name.toLowerCase()}` : ""}` }); return t; }), cross(`Remove this ${add.toLowerCase()}`, () => drop(r)));
      for (const t of $$("textarea", r)) t.line = r;
      r.keys = (e, t) => {   // Enter: outra linha; Backspace numa linha vazia: apaga; Option+seta: muda de lugar
        if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); if (cols.length === 1 && t.selectionStart < t.value.length) { const rest = t.value.slice(t.selectionStart).trimStart(); t.value = t.value.slice(0, t.selectionStart).trimEnd(); const nr = fresh(r, rest); $1("textarea", nr).setSelectionRange(0, 0); save(`${add.toLowerCase()} split`); } else { flush(); fresh(r); } return true; }
        if (e.key === "Backspace" && !e.repeat && box.children.length > 1 && $$("textarea", r).every((x) => !x.value)) { e.preventDefault(); drop(r); return true; }
        if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) { e.preventDefault(); move(r, e.key === "ArrowUp" ? -1 : 1); return true; } return false;
      };
      const grip = $1(".lj-pq-n", r); grip.addEventListener("dragstart", (e) => { flush(); e.dataTransfer.setData("text/lujan-linha", key); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setDragImage(r, 12, 12); requestAnimationFrame(() => r.classList.add("vai")); }); grip.addEventListener("dragend", () => { r.classList.remove("vai"); numbers(); save(`${label.toLowerCase()} reordered`); }); return r;
    }
    box.addEventListener("dragover", (e) => { const going = $1(".vai", box), over = e.target.closest("li"); if (!going) return; e.preventDefault(); if (!over || over === going) return; const b = over.getBoundingClientRect(); e.clientY < b.top + b.height / 2 ? over.before(going) : over.after(going); }); box.addEventListener("drop", (e) => { if ($1(".vai", box)) e.preventDefault(); });
    box.append(...rowsOf().map(row)); wrap.append(btn(`Add a ${add.toLowerCase()}`, () => { flush(); fresh(box.lastElementChild); }, { class: "btn tiny lj-pq-mais" })); return wrap;
  }
  function sources(i) {
    const now = () => (find(i.id) || i).sources, put = (list, what, opts) => setIdea(find(i.id) || i, { sources: list }, what, opts), editing = view.source;
    const one = (s, n) => {
      if (editing !== n) return el("li", {}, el("div", {}, sourceLink(s), s.date ? el("time", { datetime: s.date }, full(s.date)) : null, quiet("Edit", () => { view.source = n; paint(); $1(`[data-k="${i.id}.fonte.${n}.title"]`, page)?.focus(); }, { "aria-label": `Edit the source ${s.title}` })), s.says ? el("p", {}, s.says) : null, s.checked ? el("small", {}, `Checked ${full(s.checked)}`) : null);
      const part = (key, name, more) => el("label", {}, el("span", {}, name), field(`${i.id}.fonte.${n}.${key}`, s[key], (v, join, f) => { if (key === "date" && v && !/^\d{4}(-\d{2}(-\d{2})?)?$/.test(v)) { toast("Write the date as 2027-01-04, 2027-01 or 2027"); f.reset(); return; } put(now().map((x, k) => (k === n ? { ...x, [key]: v } : x)), "source edited", { join }); }, { tag: "input", type: "text", ...more }));
      return el("li", { class: "aberta" }, part("title", "Title"), part("url", "Link", { placeholder: "https://" }), part("date", "Date", { placeholder: "2027-01-04" }), el("label", {}, el("span", {}, "What it says"), field(`${i.id}.fonte.${n}.says`, s.says, (v, join) => put(now().map((x, k) => (k === n ? { ...x, says: v } : x)), "source edited", { join }))),
        el("div", { class: "lj-pq-botoes" }, btn("Done", () => { flush(); view.source = null; paint(); }), quiet("Remove", () => { flush(); view.source = null; put(now().filter((_, k) => k !== n), "source removed"); paint(); })));
    };
    return el("section", {}, el("h3", {}, "Sources"), i.sources.length ? el("ul", { class: "lj-pq-provas" }, i.sources.map(one)) : el("p", { class: "hint" }, "No source yet. An idea without one is only an opinion."),
      btn("Add a source", () => { flush(); const n = now().length; view.source = n; put([...now(), { title: "", url: "", date: "", says: "", checked: null }], "source added"); paint(); $1(`[data-k="${i.id}.fonte.${n}.title"]`, page)?.focus(); }));
  }
  function references(i) {
    const items = Lujan.items, chosen = i.refs.map((id) => items?.find((m) => m.id === id) || { id, title: items ? "Not in the library any more" : "", gone: !!items }), poster = (m) => (m.gone || !["video", "image"].includes(m.kind) ? el("span", { class: "lj-pq-sem" }) : el("img", { src: `/lib/media/${m.id}/poster`, alt: "", loading: "lazy", draggable: "false" }));
    const toggle = (id) => { const o = find(i.id) || i, on = o.refs.includes(id); setIdea(o, { refs: on ? o.refs.filter((x) => x !== id) : [...o.refs, id] }, on ? "reference taken off" : "reference added"); paint(); };
    return el("section", {}, el("h3", {}, "Edited like"), chosen.length ? el("ul", { class: "lj-pq-refs" }, chosen.map((m) => el("li", {}, el("button", { type: "button", class: "lj-pq-ref", onclick: () => openRef(m.id), title: m.gone ? null : "Open it in References", disabled: m.gone }, poster(m), el("span", {}, m.title || "")), cross("Take this reference off", () => toggle(m.id))))) : el("p", { class: "hint" }, "Point to a reference and the video starts with that style beside it."),
      view.refs ? el("div", { class: "lj-pq-escolha" }, items ? items.filter((m) => ["video", "image"].includes(m.kind)).sort((a, b) => (b.kind === "video") - (a.kind === "video")).map((m) => el("button", { type: "button", class: "lj-pq-ref", "aria-pressed": String(i.refs.includes(m.id)), "data-k": `${i.id}.ref.${m.id}`, onclick: () => toggle(m.id) }, poster(m), el("span", {}, m.title))) : el("p", { class: "hint" }, Lujan.failed ? "The reference library didn't answer." : "Opening your library")) : null,
      btn(view.refs ? "Done" : "Choose references", async () => { view.refs = !view.refs; paint(); if (view.refs) { await Lujan.loadRefs(); if (view.refs) paint(); } }, { "data-k": `${i.id}.refs` }));
  }
  function openRef(id) {   // a biblioteca abre um item pelo endereço
    Lujan.go("refs"); const f = $1("#ljRefs iframe"), to = () => { try { f.contentWindow.location.hash = id; } catch { /* a biblioteca não abriu */ } }; if (!f) return; let there = false; try { there = f.contentDocument.readyState === "complete" && f.contentWindow.location.pathname === "/lib/"; } catch { /* ainda abrindo */ } there ? to() : f.addEventListener("load", to, { once: true });
  }
  function inWeek(i) {
    const pick = ([kind, name]) => { const t = planOf(i.id, kind)[0], f = el("input", { type: "date", "data-k": `${i.id}.dia.${kind}`, "aria-label": `${name} day` }); f.value = t?.date || "";
      f.addEventListener("change", () => { const now = planOf(i.id, kind)[0]; if (f.value === (now?.date || "")) return; if (!f.value) act([{ task: now.id, remove: true }], `${name.toLowerCase()} day taken off`); else act([{ task: now?.id || nid("t"), set: now ? { date: f.value } : { date: f.value, kind, idea: i.id } }], `${name.toLowerCase()} day set to ${short(f.value)}`); paint(); }); return el("label", { class: t?.done ? "feito" : null }, el("span", {}, name), f); };
    return el("section", {}, el("h3", {}, "In the week"), i === draft ? el("p", { class: "hint" }, "Write the hook first.") : el("div", { class: "lj-pq-dias" }, KINDS.map(pick)));
  }
  function howItDid(i) {
    const set = (n) => setIdea(find(i.id) || i, { numbers: { ...((find(i.id) || i).numbers || {}), ...n, at: today() } }, "numbers typed"), n = i.numbers || {}, day = el("input", { type: "date", max: today(), "data-k": `${i.id}.posted`, "aria-label": "Posted on" }); day.value = i.posted || ""; day.addEventListener("change", () => setIdea(find(i.id) || i, { posted: day.value || null }, "posting day changed"));
    return el("section", { class: "lj-pq-numeros" }, el("h3", {}, "How it did"), el("div", { class: "lj-pq-quatro" }, NUMBERS.map(([k, t]) => el("label", {}, el("span", {}, t), number(`${i.id}.n.${k}`, n[k], (v) => { set({ [k]: v }); paint(); }, {})))), n.views > 0 && n.followers != null ? el("p", {}, `${rate(n.followers, n.views)} new followers for every 1,000 views.`) : el("p", { class: "hint" }, "They are in the post's insights, in the Instagram app."), n.at ? el("small", {}, `Typed ${full(n.at)}`) : null,
      el("label", {}, el("span", {}, "Posted on"), day), el("label", {}, el("span", {}, "Link to the post"), field(`${i.id}.link`, i.link, (v, join) => setIdea(find(i.id) || i, { link: v }, "post link edited", { join }), { tag: "input", type: "text", placeholder: "https://" })), el("label", {}, el("span", {}, "What did it teach us?"), textOf(i, "lesson", "lesson edited", { placeholder: "One line for the next ideas" })));
  }
  const rate = (a, views) => { const v = a / views * 1000; return v >= 10 ? num(Math.round(v)) : String(+v.toFixed(1)); };
  function maker(i) {
    const kind = i.format === "carousel" ? "carousel" : "video", made = kind === "video" ? i.project && projects.has(i.project) : !!i.carousel;
    if (made) return el("div", { class: "lj-pq-fazer" }, btn(`Open the ${kind}`, () => (kind === "video" ? openVideo(i.project) : openCarousel(i)), { class: "btn primary" }), el("p", { class: "hint" }, kind === "video" ? projects.get(i.project).name : "It is in Carousels."));
    return el("div", { class: "lj-pq-fazer" }, btn(`Make this ${kind}`, () => make(i.id), { class: "btn primary", "data-k": `${i.id}.fazer` }), el("label", {}, el("span", {}, `Name of the ${kind}`), field(`${i.id}.name`, i.name, (v, join) => setIdea(find(i.id) || i, { name: v }, "name edited", { join }), { tag: "input", type: "text", maxlength: "80", placeholder: i.hook ? nameOf({ ...i, name: "" }) : "" })), i.project && kind === "video" ? el("p", { class: "hint" }, "The first video of this idea isn't in Home any more.") : null);
  }
  function sheet(i) {
    const order = shown(), at = order.findIndex((x) => x.id === i.id), go = (n) => (order[n] ? btn(n < at ? "Previous" : "Next", () => open(order[n].id), { title: order[n].hook }) : null), sec = (name, ...kids) => el("section", {}, el("h3", {}, name), ...kids), levels = Object.entries(SURE).map(([k, v]) => [k, v[0]]);
    const top = el("header", { class: "lj-pq-topo" }, btn("All ideas", close), at >= 0 ? [go(at - 1), go(at + 1)] : null, el("span", { class: "flex-spacer" }), i === draft ? null : quiet("Remove this idea", () => { flush(); const id = i.id; view.open = null; act([{ idea: id, remove: true }], "idea removed"); paint(); toast("Idea removed. Cmd+Z brings it back"); }));
    const body = el("div", { class: "lj-pq-ficha", tabindex: "-1" },
      el("div", { class: "lj-pq-roteiro", "data-rola": `roteiro.${i.id}` }, textOf(i, "hook", "hook edited", { class: "lj-pq-gancho", "aria-label": "Hook", placeholder: "The first line you say. One sentence.", maxlength: "300" }),
        sec("The points, in order", list(i, "points", [{ key: "text", empty: "What you say first, after the hook" }], { label: "Points", add: "Point" })),
        el("section", {}, el("h3", {}, "Shot list"), el("div", { class: "lj-pq-colunas", "aria-hidden": "true" }, el("span"), el("span", {}, "What we see"), el("span", {}, "Camera"), el("span", {}, "Why"), el("span")), list(i, "shots", [{ key: "what", name: "What we see", empty: "You walk in, already talking" }, { key: "camera", name: "Camera", empty: "Close, on the gimbal" }, { key: "why", name: "Why", empty: "Starts in the middle of the action" }], { label: "Shots", add: "Shot" })),
        sec("Call to action", textOf(i, "cta", "call to action edited", { class: "lj-pq-texto", "aria-label": "Call to action", placeholder: "One thing you ask of whoever watched to the end" })), sec("Notes", textOf(i, "notes", "notes edited", { class: "lj-pq-texto", "aria-label": "Notes", placeholder: "Other hooks, music, what to bring" }))),
      el("aside", { class: "lj-pq-lado", "data-rola": `lado.${i.id}` }, maker(i), i.state === "posted" ? howItDid(i) : null,
        sec("State", seg(STATES, i.state, (k) => { setState(find(i.id) || i, k); paint(); }, "State")),
        sec("Format", el("div", { class: "lj-pq-formatos" }, Object.entries(FORMATS).map(([k, f]) => el("button", { type: "button", "aria-pressed": String(i.format === k), "data-k": `${i.id}.formato.${k}`, onclick: () => { if (i.format !== k) setIdea(find(i.id) || i, { format: k }, `format changed to ${f.name}`); paint(); } }, frame({ format: k }, "pequeno"), el("span", {}, f.name), el("small", {}, f.size))))),
        sec("Why it could work", textOf(i, "why", "reason edited", { "aria-label": "Why it could work", placeholder: "What makes someone stop, stay and send it to a friend" })),
        sec("How sure we are", seg(levels, i.sure?.level, (k) => { const o = find(i.id) || i; setIdea(o, { sure: { because: "", ...o.sure, level: k } }, `marked as ${SURE[k][0].toLowerCase()}`); paint(); }, "How sure we are"), field(`${i.id}.because`, i.sure?.because, (v, join) => { const o = find(i.id) || i; setIdea(o, { sure: { level: "low", ...o.sure, because: v } }, "reason edited", { join }); }, { "aria-label": "Why we are this sure", placeholder: "What we know, and what we don't" })),
        sources(i), references(i), inWeek(i), sec("Theme", textOf(i, "topic", "theme edited", { tag: "input", type: "text", maxlength: "40", "aria-label": "Theme", placeholder: "Business, faith, running, marriage" })),
        i === draft ? null : el("p", { class: "hint" }, `Added by ${i.by === "claude" ? "Claude" : "you"} on ${full(iso(new Date(i.created)))}.`)));
    return [top, body];
  }

  /* ── Da ideia ao vídeo ── */
  function notes(i) {   // o roteiro vai junto, nas notas do projeto
    const refs = i.refs.map((id) => Lujan.items?.find((m) => m.id === id)?.title).filter(Boolean), part = (t, v) => (v && v.length ? `${t}\n${Array.isArray(v) ? v.map((x, n) => `${n + 1}. ${x}`).join("\n") : v}` : "");
    const out = [part("Hook", i.hook), part("Points", i.points), part("Shots", i.shots.map((s) => [s.what, s.camera, s.why].filter(Boolean).join(" | "))), part("Call to action", i.cta), part("Notes", i.notes), part("Edited like", refs)].filter(Boolean).join("\n\n");
    return out.length <= 3950 ? out : out.slice(0, 3880).replace(/\s+\S*$/, "") + "\n\nThe rest of the script is in Research.";
  }
  /** Troca o vídeo aberto pelo mesmo caminho da Home: guarda, tira a foto da capa, abre. */
  async function switchTo(body) {
    if (pj.busy) return null; if (exportBusy()) { toast("Wait for the export to finish first"); return null; } pj.busy = true;
    try { if (!(await flushSaveBeforeSwitch())) return null; await pjSnapThumb(); pj.selfSwitch = true; const out = await pjPost(body); if (!out) return null; await syncFromServer(true); return out; } finally { pj.busy = false; pj.selfSwitch = false; }
  }
  async function make(id) {
    flush(); await queue; const i = find(id); if (!i) return; if (i === draft) { toast("Write the hook first"); return; } if (i.format === "carousel") return makeCarousel(i);
    await loadProjects(); if (i.project && projects.has(i.project)) return openVideo(i.project); if (!Lujan.items && i.refs.length) await Lujan.loadRefs();
    const base = nameOf(i), taken = new Set([...projects.values()].map((p) => p.name)); let name = base, n = 2; while (taken.has(name)) name = `${base} ${n++}`;
    const out = await switchTo({ action: "new", name, template: FORMATS[i.format].template, fps: Lujan.rate, notes: notes(i), tags: i.topic ? [i.topic] : [], open: true }); if (!out) return;
    await act([{ idea: i.id, set: { project: out.id } }], "", { keep: false }); if (["new", "liked", "discarded"].includes(i.state)) setState(find(i.id), "production"); loadProjects(); landed(i, name, true);
  }
  function landed(i, name, fresh) {   // na edição, com o estilo da referência já ao lado
    Lujan.go("edit"); const style = i?.refs.find((r) => window.LujanEstilos?.styles.has(r)); if (style) LujanEstilos.open(style); toast(fresh ? `${name} is open, with the script in its notes. Drop your footage in.` : `${name} is open.`);
  }
  async function openVideo(id) { const name = projects.get(id)?.name || "The video"; if (runtime.projectId !== id && !(await switchTo({ action: "open", id }))) return; landed(null, name, false); }
  async function makeCarousel(i) {
    if (!window.LujanCarrosseis?.fromIdea) { toast("The Carousels area isn't in this app yet"); return; }
    try { const out = await LujanCarrosseis.fromIdea({ id: i.id, name: nameOf(i), hook: i.hook, points: i.points, cta: i.cta, notes: i.notes, refs: i.refs, sources: i.sources }); if (!out?.id) return; await act([{ idea: i.id, set: { carousel: out.id } }], "", { keep: false }); if (["new", "liked", "discarded"].includes(i.state)) setState(find(i.id), "production"); LujanCarrosseis.open?.(out.id); } catch (e) { toast(e.message || "The carousel couldn't be made"); }
  }
  function openCarousel(i) { if (window.LujanCarrosseis?.open) LujanCarrosseis.open(i.carousel); else toast("The Carousels area isn't in this app yet"); }

  /* ── Semana ── */
  function goal() {
    const g = doc.goal, last = doc.followers.at(-1), now = today(), left = last ? g.count - last.count : null, rest = days(now, g.by);
    const box = number("seguidores", last?.count ?? null, (v) => { if (v == null) return; act([{ followers: today(), count: v }], `followers today: ${num(v)}`); paint(); }, { class: "lj-pq-agora", "aria-label": "Followers today", placeholder: "Type it" }), old = last && [...doc.followers].reverse().find((f) => days(f.date, last.date) >= 6) || doc.followers[0], span = last && old ? days(old.date, last.date) : 0;
    const facts = !last ? "Your own line starts with the first number." : left <= 0 ? `You passed ${num(g.count)}.` : rest <= 0 ? `${num(left)} short of ${num(g.count)}, and the day has come.` : `${num(left)} to go in ${many(rest, "day")}. A steady pace would be ${num(Math.ceil(left / rest))} a day.`;
    const line = el("div", { class: "lj-pq-caminho" }), counts = el("details", { class: "lj-pq-contas" }, el("summary", {}, "Every count you typed"), el("table", {}, el("tbody", {}, [...doc.followers].reverse().map((f) => el("tr", {}, el("th", { scope: "row" }, full(f.date)), el("td", {}, number(`conta.${f.date}`, f.count, (v) => { act([{ followers: f.date, count: v }], v == null ? "count removed" : "count corrected"); paint(); }, { "aria-label": `Followers on ${full(f.date)}` })), el("td", {}, f.note || ""), el("td", {}, cross("Remove this count", () => { act([{ followers: f.date, count: null }], "count removed"); paint(); })))))));
    counts.open = !!view.counts; counts.addEventListener("toggle", () => { view.counts = counts.open; }); queueMicrotask(() => chart(line));
    return el("section", { class: "lj-pq-meta" }, el("div", { class: "lj-pq-conta" }, el("label", {}, el("span", {}, last && last.date !== now ? `Followers, counted ${short(last.date)}` : "Followers today"), box), el("p", {}, facts), span >= 1 && last.count !== old.count ? el("p", { class: "hint" }, `${last.count > old.count ? "Up" : "Down"} ${num(Math.abs(last.count - old.count))} since ${short(old.date)}, about ${num(Math.round(Math.abs(last.count - old.count) / span))} a day.`) : last?.note ? el("p", { class: "hint" }, last.note) : null, doc.followers.length ? counts : null), el("figure", {}, line, el("figcaption", {}, "The dotted line is a steady pace to the goal. It is arithmetic, not a forecast.")));
  }
  /** Os dias até a meta, como uma régua: a linha branca é o que o Kevin digitou, a pontilhada é o ritmo, a agulha é hoje. */
  function chart(box) {
    if (!box.isConnected) return; const g = doc.goal, all = doc.followers, W = box.clientWidth, H = 150, R = 58, T = 18, B = 26; if (W < 160) return;
    const a = all[0] && all[0].date < g.from ? all[0].date : g.from, total = days(a, g.by), x = (s) => 5 + days(a, s) / total * (W - R - 5), top = Math.max(g.count, ...all.map((f) => f.count)), y = (n) => H - B - n / top * (H - B - T), start = all[0]?.count || 0, first = all[0]?.date || a, pace = (s) => start + (g.count - start) * Math.max(0, days(first, s)) / Math.max(1, days(first, g.by)), now = today();
    const s = svg("svg", { width: W, height: H, role: "img", "aria-label": `Followers from ${full(a)} to ${full(g.by)}. ${all.length ? `Last count: ${num(all.at(-1).count)} on ${full(all.at(-1).date)}.` : "No count yet."} Goal: ${num(g.count)}.` });
    s.append(svg("line", { class: "regua", x1: 0, x2: W - R, y1: H - B, y2: H - B }));
    for (let d = a; d <= g.by; d = plus(d, 1)) { const D = date(d), m = D.getDate() === 1; if (!m && D.getDay() !== 1) continue; s.append(svg("line", { class: "regua", x1: x(d), x2: x(d), y1: H - B, y2: H - B + (m ? 9 : 4) })); if (m && x(d) < W - R - 30) s.append(svg("text", { x: x(d) + 4, y: H - B + 17 }, MONTHS[D.getMonth()])); }
    s.append(svg("line", { class: "ritmo", x1: x(first), y1: y(start), x2: x(g.by), y2: y(g.count) }), svg("text", { class: "forte", x: W - R + 7, y: y(g.count) + 4 }, num(g.count)), svg("text", { x: W - R + 7, y: H - B + 17 }, short(g.by)));
    if (all.length) { if (all.length > 1) s.append(svg("path", { class: "seguidores", d: "M" + all.map((f) => `${x(f.date).toFixed(1)} ${y(f.count).toFixed(1)}`).join("L") })); for (const f of all) s.append(svg("circle", { class: "ponto", cx: x(f.date), cy: y(f.count), r: 4 })); }
    if (now >= a && now <= g.by) { const X = x(now); s.append(svg("line", { class: "agulha", x1: X, x2: X, y1: T - 8, y2: H - B }), svg("path", { class: "agulha-topo", d: `M${X - 5} ${T - 14}h10v5l-5 5l-5 -5z` })); }
    const guide = svg("line", { class: "guia", y1: T, y2: H - B, visibility: "hidden" }), tip = el("div", { class: "lj-pq-dica", hidden: true }); s.append(guide); box.replaceChildren(s, tip);
    box.onpointermove = (e) => { const px = e.clientX - box.getBoundingClientRect().left, d = plus(a, Math.max(0, Math.min(total, Math.round((px - 5) / (W - R - 5) * total)))), mine = all.find((f) => f.date === d); guide.setAttribute("x1", x(d)); guide.setAttribute("x2", x(d)); guide.setAttribute("visibility", "visible"); tip.hidden = false; tip.replaceChildren(el("b", {}, `${dayName(d)} ${short(d)}`), ...(mine ? [el("span", {}, `You had ${num(mine.count)}`)] : []), ...(d >= first ? [el("span", {}, `Steady pace ${num(Math.round(pace(d)))}`)] : [])); tip.style.left = `${Math.min(W - tip.offsetWidth - 4, Math.max(0, x(d) + 10))}px`; };
    box.onpointerleave = () => { guide.setAttribute("visibility", "hidden"); tip.hidden = true; };
  }
  function clip(t) {
    const i = t.idea && find(t.idea), name = i ? title(i) : t.text, done = el("button", { type: "button", class: "lj-pq-feito", role: "checkbox", "aria-checked": String(t.done), "aria-label": `Done: ${name}`, title: t.done ? "Done" : "Mark as done", "data-k": `${t.id}.feito`, onclick: (e) => { e.stopPropagation(); finish(t); } }, svg("svg", { viewBox: "0 0 12 12", "aria-hidden": "true" }, svg("path", { d: "M2.5 6.4l2.4 2.4 4.6-5.2" })));
    const box = el("div", { class: `lj-pq-clipe${t.done ? " feito" : ""}`, draggable: "true", "data-task": t.id }, done, el("button", { type: "button", class: "lj-pq-nome", "data-k": `${t.id}.nome`, title: i ? i.hook : null, onclick: () => (i ? open(i.id) : rename(t, box)) }, i ? frame(i, "mini") : null, el("span", {}, name)), cross("Take it off the week", () => { act([{ task: t.id, remove: true }], "taken off the week"); paint(); }));
    box.addEventListener("dragstart", (e) => { e.dataTransfer.setData("text/lujan-plano", t.id); e.dataTransfer.effectAllowed = "move"; box.classList.add("vai"); }); box.addEventListener("dragend", () => box.classList.remove("vai")); return box;
  }
  function finish(t) {   // feito: filmar ou editar põe a ideia em produção; postar põe em Posted
    const i = t.idea && find(t.idea), on = !t.done, set = !on || !i ? null : t.kind === "post" ? { state: "posted", posted: i.posted || (t.date <= today() ? t.date : today()) } : ["new", "liked"].includes(i.state) ? { state: "production" } : null, kind = Object.fromEntries(KINDS)[t.kind].toLowerCase();
    act([{ task: t.id, set: { done: on } }, ...(set ? [{ idea: i.id, set }] : [])], on ? `${kind} done` : `${kind} not done`); paint(); if (on && t.kind === "post" && i) toast("Posted. In a day or two, type its numbers in Results.");
  }
  function rename(t, box) { const f = el("input", { type: "text", class: "lj-pq-escreve", maxlength: "200", "data-k": `${t.id}.texto`, "aria-label": "What is it" }); f.value = t.text; f.dirty = () => f.value !== t.text; f.reset = () => { f.value = t.text; }; f.enter = () => f.blur(); f.addEventListener("blur", () => { const v = f.value.trim(); if (v !== t.text) act([v ? { task: t.id, set: { text: v } } : { task: t.id, remove: true }], v ? "text edited" : "taken off the week"); paint(); }); $1(".lj-pq-nome", box).replaceWith(f); f.focus(); f.select(); }
  function choose(cell, kind, day) {   // o + de um dia
    shut(); const free = doc.ideas.filter((i) => !["discarded", "posted"].includes(i.state)), when = (i) => planOf(i.id, kind)[0], rank = (i) => (when(i) ? 2 : i.state === "new" ? 1 : 0), name = Object.fromEntries(KINDS)[kind];
    const put = (set, label) => { shut(); act([{ task: nid("t"), set: { date: day, kind, ...set } }], label); paint(); }, other = el("input", { type: "text", maxlength: "200", placeholder: "Something else, then Enter", "aria-label": "Something else" }); other.dirty = () => !!other.value; other.enter = () => { if (other.value.trim()) put({ text: other.value.trim() }, `added to ${dayName(day)}`); };
    menu = el("div", { class: "lj-pq-menu", role: "dialog", "aria-label": `${name} on ${dayName(day)} ${short(day)}` }, el("p", {}, `${name} on ${dayName(day)} ${short(day)}`), el("div", {}, free.length ? [...free].sort((a, b) => rank(a) - rank(b)).map((i) => el("button", { type: "button", onclick: () => put({ idea: i.id }, `${title(i)}: ${kind} on ${dayName(day)}`) }, frame(i, "mini"), el("span", {}, title(i)), when(i) ? el("small", {}, `${dayName(when(i).date)} ${short(when(i).date)}`) : null)) : el("p", { class: "hint" }, "No ideas to plan yet.")), other);
    page.append(menu); const c = cell.getBoundingClientRect(), p = page.getBoundingClientRect(), m = menu.getBoundingClientRect(); menu.style.left = `${Math.max(12, Math.min(c.left - p.left, p.width - m.width - 12))}px`; menu.style.top = `${c.bottom - p.top + 4 + m.height > p.height ? Math.max(8, c.top - p.top - m.height - 4) : c.bottom - p.top + 4}px`; ($1("button", menu) || other).focus();
  }
  function shut() { menu?.remove(); menu = null; }
  function weekView() {
    const from = monday(view.week), list = Array.from({ length: 7 }, (_, n) => plus(from, n)), now = today(), waitingIdeas = doc.ideas.filter((i) => ["new", "liked", "production"].includes(i.state) && !planOf(i.id).some((t) => !t.done && t.date >= now));
    const drop = (cell, kind, day) => { cell.addEventListener("dragover", (e) => { const y = e.dataTransfer.types; if (!y.includes("text/lujan-plano") && !y.includes("text/lujan-ideia")) return; e.preventDefault(); e.dataTransfer.dropEffect = "move"; cell.classList.add("aqui"); }); cell.addEventListener("dragleave", (e) => { if (!cell.contains(e.relatedTarget)) cell.classList.remove("aqui"); });
      cell.addEventListener("drop", (e) => { e.preventDefault(); cell.classList.remove("aqui"); const t = doc.tasks.find((x) => x.id === e.dataTransfer.getData("text/lujan-plano")), id = e.dataTransfer.getData("text/lujan-ideia"); if (t) { if (t.date === day && t.kind === kind) return; act([{ task: t.id, set: { date: day, kind } }], t.kind === kind ? `moved to ${dayName(day)} ${short(day)}` : `moved to ${kind} on ${dayName(day)}`); } else if (id && find(id)) act([{ task: nid("t"), set: { date: day, kind, idea: id } }], `${title(find(id))}: ${kind} on ${dayName(day)}`); else return; paint(); }); };
    const grid = el("div", { class: "lj-pq-trilhos" }, el("div", { class: "canto" }), list.map((d) => el("div", { class: "dia", "aria-current": d === now ? "date" : null }, el("b", {}, dayName(d)), short(d))),
      KINDS.map(([kind, name]) => [el("div", { class: "trilha" }, name), list.map((d) => { const cell = el("div", { class: "celula", role: "group", "aria-label": `${name}, ${dayName(d)} ${short(d)}` }, doc.tasks.filter((t) => t.date === d && t.kind === kind).map(clip)); cell.append(el("button", { type: "button", class: "lj-pq-por", "aria-label": `Add to ${name}, ${dayName(d)} ${short(d)}`, title: "Add", "data-k": `por.${kind}.${d}`, onclick: () => choose(cell, kind, d) }, svg("svg", { viewBox: "0 0 12 12", "aria-hidden": "true" }, svg("path", { d: "M6 1.5v9M1.5 6h9" })))); drop(cell, kind, d); return cell; })]));
    ruler = list.includes(now) ? el("div", { class: "lj-pq-agulha", "aria-hidden": "true" }) : null; if (ruler) { grid.append(ruler); needle(); }
    const tray = waitingIdeas.length ? el("section", { class: "lj-pq-espera" }, el("h3", {}, "Not in the week yet"), el("div", {}, waitingIdeas.map((i) => { const b = el("button", { type: "button", draggable: "true", title: i.hook, onclick: () => open(i.id) }, frame(i, "mini"), el("span", {}, title(i))); b.addEventListener("dragstart", (e) => { e.dataTransfer.setData("text/lujan-ideia", i.id); e.dataTransfer.effectAllowed = "copyMove"; }); return b; }))) : null;
    return [el("div", { class: "lj-pq-rola", "data-rola": "semana" }, goal(), el("div", { class: "lj-pq-regua" }, btn("Previous", () => { view.week--; paint(); }, { "aria-label": "Previous week", "data-k": "semana.antes" }), btn("This week", () => { view.week = 0; paint(); }, { class: `btn tiny${view.week ? "" : " on"}`, "data-k": "semana.agora" }), btn("Next", () => { view.week++; paint(); }, { "aria-label": "Next week", "data-k": "semana.depois" }), el("h3", {}, `${short(list[0])} to ${full(list[6])}`)), grid, tray)];
  }
  const needle = () => { if (!ruler) return; const n = new Date(); ruler.style.setProperty("--agora", (((n.getDay() + 6) % 7) + (n.getHours() * 60 + n.getMinutes()) / 1440).toFixed(4)); ruler.dataset.dia = today(); };

  /* ── O que cada post trouxe ── */
  function results() {
    const list = doc.ideas.filter((i) => i.state === "posted").sort((a, b) => (b.posted || "").localeCompare(a.posted || "")), per = (i) => (i.numbers?.views > 0 && i.numbers.followers != null ? i.numbers.followers / i.numbers.views * 1000 : null), rated = list.filter((i) => per(i) != null).sort((a, b) => per(b) - per(a)), top = rated[0] ? per(rated[0]) : 0, mid = rated.length ? per(rated[(rated.length - 1) >> 1]) : 0;
    if (!list.length) return [el("div", { class: "lj-pq-rola", "data-rola": "resultados" }, el("div", { class: "lj-pq-vazio" }, el("p", {}, "Nothing posted yet."), el("p", { class: "hint" }, "When a video goes out, mark its Post clip as done in Week, or set the idea to Posted. Then type its numbers here, and the next ideas start from what worked.")))];
    const say = rated.length < 3 ? "With the numbers of three posts or more, you can start to compare them." : `“${title(rated[0])}” brought the most followers for its views: ${rate(rated[0].numbers.followers, rated[0].numbers.views)} per 1,000. Your middle post brings ${mid >= 10 ? Math.round(mid) : +mid.toFixed(1)}.`;
    return [el("div", { class: "lj-pq-rola", "data-rola": "resultados" }, el("p", { class: "lj-pq-diz" }, say), el("table", { class: "lj-pq-tabela" }, el("thead", {}, el("tr", {}, ["Idea", "Posted", ...NUMBERS.map((n) => n[1]), "Followers per 1,000 views"].map((t) => el("th", { scope: "col" }, t)))), el("tbody", {}, list.map((i) => el("tr", {}, el("th", { scope: "row" }, frame(i, "mini"), el("div", {}, el("button", { type: "button", class: "lj-link", onclick: () => open(i.id), title: i.hook }, title(i)), i.lesson ? el("p", {}, i.lesson) : null)), el("td", {}, i.posted ? short(i.posted) : ""),
      NUMBERS.map(([k, t]) => el("td", {}, number(`tabela.${i.id}.${k}`, i.numbers?.[k], (v) => { const o = find(i.id); setIdea(o, { numbers: { ...(o.numbers || {}), [k]: v, at: today() } }, "numbers typed"); paint(); }, { "aria-label": `${t}, ${title(i)}` }))), el("td", { class: "taxa" }, per(i) == null ? "" : [rate(i.numbers.followers, i.numbers.views), rated.length < 3 ? null : el("i", { style: `width:${(top ? per(i) / top * 100 : 0).toFixed(1)}%` })]))))))];
  }

  /* ── A página ── */
  function header() {
    const find = el("input", { type: "search", class: "pj-search lj-pq-busca", placeholder: "Search ideas, scripts, sources", "aria-label": "Search ideas", spellcheck: "false", autocomplete: "off", "data-k": "busca" }); find.value = view.text; find.dirty = () => !!find.value; find.reset = () => { find.value = view.text = ""; }; find.addEventListener("input", () => { view.text = find.value; paint(); });
    const shape = el("select", { class: "pj-sort", "aria-label": "Format", "data-k": "formato" }, el("option", { value: "all" }, "Every format"), Object.entries(FORMATS).map(([k, f]) => el("option", { value: k }, f.name))); shape.value = view.format; shape.addEventListener("change", () => { view.format = shape.value; paint(); });
    return el("header", { class: "lj-pq-topo" }, el("h2", {}, "Research"), seg([["ideas", "Ideas"], ["week", "Week"], ["results", "Results"]], view.tab, (t) => { flush(); view.tab = t; paint(); }, "Research"), view.tab === "ideas" ? [find, shape] : el("span", { class: "flex-spacer" }), btn("New idea", create, { class: "btn tiny accent" }));
  }
  function paint() {
    if (!page || Lujan.area !== ID) return; flush(); shut(); keep(); const f = document.activeElement, k = page.contains(f) ? f.dataset.k : null, sel = k && "selectionStart" in f && f.type !== "date" ? [f.selectionStart, f.selectionEnd] : null; ruler = null;
    if (!doc) { page.replaceChildren(el("header", { class: "lj-pq-topo" }, el("h2", {}, "Research")), el("div", { class: "lj-pq-vazio" }, el("p", {}, failed ? "Your ideas couldn't be opened. They are safe on this Mac." : "Opening your ideas"), failed ? btn("Try again", enter) : null)); return; }
    const i = view.open && find(view.open); if (view.open && !i) view.open = null; if (!i) { view.source = null; view.refs = false; }
    for (const s of $$("[data-rola]", page)) scrolls.set(s.dataset.rola, s.scrollTop);
    page.replaceChildren(...(i ? sheet(i) : [header(), ...(view.tab === "week" ? weekView() : view.tab === "results" ? results() : ideas())]));
    for (const s of $$("[data-rola]", page)) s.scrollTop = scrolls.get(s.dataset.rola) || 0;
    const to = k && $1(`[data-k="${CSS.escape(k)}"]`, page); if (to) { to.focus({ preventScroll: true }); if (sel) try { to.setSelectionRange(...sel); } catch { /* campo sem seleção */ } }
  }
  function key(e) {
    const cmd = e.metaKey || e.ctrlKey, k = e.key.toLowerCase(), f = e.target, typing = isTypingTarget(f) && f.tagName !== "SELECT";
    if (cmd && !e.altKey && k === "z") { if (typing && f.dirty?.()) return; e.preventDefault(); if (!e.repeat) e.shiftKey ? forward() : back(); return; }   // com texto recém-digitado, quem desfaz é o próprio campo
    if (cmd && !e.altKey && !e.shiftKey && k === "f") { e.preventDefault(); if (view.open || view.tab !== "ideas") { flush(); view.open = null; view.tab = "ideas"; paint(); } const s = $1(".lj-pq-busca", page); s?.focus(); s?.select(); return; }
    if (cmd && !e.altKey && k === "s") { e.preventDefault(); flush(); toast("Research saves by itself"); return; }
    if (f.line?.keys(e, f)) return;
    if (e.key === "Escape") { e.preventDefault(); if (menu) { shut(); return; } if (typing) { if (f.type === "search" && f.value) { f.reset(); paint(); return; } if (f.tagName === "INPUT" && f.dirty?.()) f.reset(); f.blur(); return; } if (view.refs || view.source != null) { view.refs = false; view.source = null; paint(); return; } if (view.open) close(); return; }
    if (e.key === "Enter" && f.tagName === "INPUT" && f.type !== "search" && !e.isComposing) { e.preventDefault(); if (f.enter) f.enter(); else f.blur(); return; }
    if (e.key === "Enter" && f.classList?.contains("lj-pq-gancho") && !e.isComposing) { e.preventDefault(); $1(".lj-pq-linhas.points textarea", page)?.focus(); return; }   // o gancho é uma linha só
    const box = f.closest?.("[data-task]"); if (!box || typing) return; const t = doc.tasks.find((x) => x.id === box.dataset.task); if (!t) return;   // no clipe: setas mudam o dia, Delete tira
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") { e.preventDefault(); const d = plus(t.date, e.key === "ArrowLeft" ? -1 : 1); act([{ task: t.id, set: { date: d } }], `moved to ${dayName(d)} ${short(d)}`); if (d < monday(view.week)) view.week--; else if (d > plus(monday(view.week), 6)) view.week++; paint(); }
    else if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); act([{ task: t.id, remove: true }], "taken off the week"); paint(); }
  }
  const keep = () => { try { sessionStorage.setItem("lujan-pesquisa", JSON.stringify({ ...view, source: null, refs: false })); } catch { /* sem lugar para guardar */ } };
  async function enter() { paint(); await Promise.all([load(), loadProjects(), Lujan.items ? null : Lujan.loadRefs()]); paint(); }

  try { Object.assign(view, JSON.parse(sessionStorage.getItem("lujan-pesquisa") || "{}")); } catch { /* primeira vez */ }
  page = Lujan.addArea({ id: ID, label: "Research", title: "Ideas, scripts and the week", after: "refs", enter, leave: () => { flush(); shut(); draft = null; }, key });
  document.addEventListener("pointerdown", (e) => { if (menu && !menu.contains(e.target)) shut(); }, true);
  addEventListener("pagehide", flush); document.addEventListener("visibilitychange", () => { if (document.hidden) flush(); });
  new ResizeObserver(() => { const c = $1(".lj-pq-caminho", page); if (c && doc) chart(c); }).observe(page);
  setInterval(() => { if (Lujan.area !== ID || !ruler) return; if (ruler.dataset.dia !== today()) paint(); else needle(); }, 60000);
  // o Claude (ou outra janela) mudou alguma coisa: entra na página como um passo do Cmd+Z
  addEventListener("lujan-research", async (e) => {
    let d; try { d = JSON.parse(e.detail); } catch { return; } if (d.from === me) return; await queue; if (!doc || d.revision <= doc.revision) return; flush(); await queue; await load(); undo.push({ label: d.label || "a change by Claude", changes: d.undo || [] }); redo.length = 0; paint(); if (Lujan.area === ID && d.label) toast(d.by === "claude" ? `Claude: ${d.label}` : d.label);
  });
  addEventListener("lujan-live", async () => { if (!doc) return; await queue; const had = doc.revision; await load(); if (doc.revision !== had) paint(); });

  /* ── O caminho de volta: do vídeo para a ideia ── */
  const script = el("button", { type: "button", class: "btn tiny hidden", id: "ljRoteiro", title: "The idea and the script this video came from", onclick: () => show(ideaOf(runtime.projectId)?.id) }, "Script"); $1(".topbar-right").prepend(script);
  function mark() { script.classList.toggle("hidden", !ideaOf(runtime.projectId)); }
  const switched = onProjectSwitched; window.onProjectSwitched = function (...a) { const r = switched(...a); mark(); return r; };
  async function show(id) { if (!id) return; if (!doc) await load(); if (!find(id)) { toast("This idea isn't here any more"); return; } flush(); Object.assign(view, { tab: "ideas", open: id }); if (Lujan.area === ID) paint(); else Lujan.go(ID); }
  const details = pjDetailHtml;   // na Home, o vídeo diz de que ideia veio
  window.pjDetailHtml = function (p) { const html = details(p), i = p && ideaOf(p.id); return i ? html.replace('<label class="pj-field"><span>Notes</span>', `<p class="lj-pq-veio">From the idea <button type="button" class="lj-link" data-lj-ideia="${i.id}">${escapeHtml(title(i))}</button></p><label class="pj-field"><span>Notes</span>`) : html; };
  $1("#projectsOverlay").addEventListener("click", (e) => { const b = e.target.closest("[data-lj-ideia]"); if (b) { e.stopPropagation(); show(b.dataset.ljIdeia); } }, true);
  load();
  window.LujanPesquisa = { open: show, reload: async () => { await load(); paint(); }, get doc() { return doc; }, get undo() { return undo; }, view };
})();
