/* Lujan Resolve: a área Research, do lado do servidor.
   Tudo em JSON simples, em ~/Movies/Lujan Resolve/pesquisa:
     ideias.json     { revision, ideas: [...] }
     semana.json     { revision, goal, followers: [{ date, count }], tasks: [{ id, date, kind, idea | text, done }] }
     removidas.json  as ideias tiradas da lista (nada se perde)
     copias/         como cada arquivo estava antes da primeira mudança do dia (30 dias)
   GET  /api/lujan/pesquisa                           tudo
   POST /api/lujan/pesquisa { changes, label, from }  muda e devolve o caminho de volta (undo), que a página guarda para o Cmd+Z
   Uma mudança é uma destas: { idea, set } · { idea, put, at } · { idea, remove } · { task, set } · { task, put } · { task, remove }
   · { followers: "2026-12-30", count } · { goal }. Ou entram todas, ou nenhuma.
   ferramentas/pesquisa.js usa esta mesma loja quando o app está fechado. */
"use strict";
const fs = require("fs"), path = require("path"), crypto = require("crypto");

const STATES = ["new", "liked", "production", "posted", "discarded"], FORMATS = ["reel", "classic", "carousel"], KINDS = ["film", "edit", "post"], SURE = ["low", "medium", "high"];
const bad = (m, code = 400) => Object.assign(new Error(m), { code });
const newId = (p) => p + "_" + crypto.randomBytes(4).toString("hex");
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

/* ── O que cada campo aceita ── */
const line = (v, n) => String(v ?? "").normalize("NFC").replace(/\s+/g, " ").trim().slice(0, n);
const text = (v, n) => String(v ?? "").normalize("NFC").replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000b-\u001f]/g, " ").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, n);
const among = (v, list, what) => { if (!list.includes(v)) throw bad(`${what} is one of: ${list.join(", ")}`); return v; };
const rows = (v, n) => { if (v == null) return []; if (!Array.isArray(v)) throw bad("This field is a list"); return v.slice(0, n); };
const real = (y, m, d) => { const x = new Date(Date.UTC(y, m - 1, d)); return x.getUTCFullYear() === y && x.getUTCMonth() === m - 1 && x.getUTCDate() === d; };
/** Dia inteiro: 2027-01-04. */
function day(v) { if (v == null || v === "") return null; const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v); if (!m || !real(+m[1], +m[2], +m[3])) throw bad("Dates look like 2027-01-04"); return v; }
/** Data de uma fonte: o dia, ou só o mês ou o ano quando a página não diz mais que isso. */
function when(v) { if (v == null || v === "") return ""; const m = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/.exec(v); if (!m || !real(+m[1], +(m[2] || 1), +(m[3] || 1))) throw bad("A source's date looks like 2027-01-04, 2027-01 or 2027"); return v; }
function link(v) {
  let s = String(v ?? "").trim(); if (!s) return ""; if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) s = "https://" + s;
  let u; try { u = new URL(s); } catch { throw bad("That link doesn't look right"); } if (!/^https?:$/.test(u.protocol) || !u.hostname.includes(".")) throw bad("Links start with http"); return u.href.slice(0, 2000);
}
const count = (v) => { if (v == null || v === "") return null; const n = Math.round(Number(v)); if (!(n >= 0 && n < 1e11)) throw bad("That isn't a number"); return n; };
const code = (re) => (v) => { if (v == null || v === "") return null; if (!re.test(v)) throw bad("That isn't one of this app's ids"); return v; };

const FIELDS = {
  hook: (v) => line(v, 300), name: (v) => line(v, 80), topic: (v) => line(v, 40), format: (v) => among(v ?? "reel", FORMATS, "format"), state: (v) => among(v ?? "new", STATES, "state"),
  why: (v) => text(v, 1500), sure: (v) => (v ? { level: among(v.level ?? "low", SURE, "sure.level"), because: text(v.because, 800) } : null),
  sources: (v) => rows(v, 12).map((s) => ({ title: line(s?.title, 200), url: link(s?.url), date: when(s?.date), says: text(s?.says, 600), checked: day(s?.checked) })),
  points: (v) => rows(v, 20).map((p) => text(p, 1500)).filter(Boolean),
  shots: (v) => rows(v, 30).map((s) => (typeof s === "string" ? { what: text(s, 600), camera: "", why: "" } : { what: text(s?.what, 600), camera: text(s?.camera, 300), why: text(s?.why, 400) })).filter((s) => s.what || s.camera || s.why),
  cta: (v) => text(v, 800), notes: (v) => text(v, 4000), refs: (v) => [...new Set(rows(v, 12).filter((x) => /^[0-9a-f]{12}$/.test(x)))],
  project: code(/^p_[a-z0-9]{4,24}$/), carousel: code(/^[\w-]{1,60}$/), posted: day, link, by: (v) => (v === "claude" ? "claude" : "kevin"),
  numbers: (v) => { if (!v) return null; const n = { views: count(v.views), saves: count(v.saves), shares: count(v.shares), followers: count(v.followers) }; return Object.values(n).some((x) => x != null) ? { ...n, at: day(v.at) || today() } : null; },
  lesson: (v) => text(v, 800),
};
const blank = () => Object.fromEntries(Object.entries(FIELDS).map(([k, f]) => [k, f(null)]));
/** Junta os campos novos aos antigos. `calm`: um arquivo mexido à mão não derruba a página; o campo errado volta ao vazio. */
function shape(old, set, calm) {
  const out = { ...old };
  for (const [k, v] of Object.entries(set || {})) { if (!FIELDS[k]) { if (!calm && !["id", "created", "updated"].includes(k)) throw bad(`An idea has no “${k}”. It has: ${Object.keys(FIELDS).join(", ")}`); continue; } try { out[k] = FIELDS[k](v); } catch (e) { if (!calm) throw e; out[k] = FIELDS[k](null); } }
  return out;
}
const idea = (o, calm) => { const now = new Date().toISOString(); return { id: /^i_[a-z0-9]{4,24}$/.test(o.id || "") ? o.id : newId("i"), ...shape(blank(), o, calm), created: o.created || now, updated: o.updated || now }; };
function task(o) {
  const t = { id: /^t_[a-z0-9]{4,24}$/.test(o.id || "") ? o.id : newId("t"), date: day(o.date), kind: among(o.kind, KINDS, "kind"), idea: o.idea || null, text: line(o.text, 200), done: !!o.done };
  if (!t.date) throw bad("A plan item needs a day"); if (!t.idea && !t.text) throw bad("A plan item needs an idea or a text"); return t;
}
const GOAL = { count: 100000, by: "2027-03-30", from: "2026-12-30" };

/* ── A loja ── */
function store(dir) {
  const at = (n) => path.join(dir, n), IDEAS = "ideias.json", WEEK = "semana.json", GONE = "removidas.json", COPIES = "copias"; let doc = null, stamp = "";
  const mark = () => [IDEAS, WEEK].map((n) => { try { const s = fs.statSync(at(n)); return `${s.size}:${s.mtimeMs}`; } catch { return "-"; } }).join("|");
  const parse = (f, ok) => { const o = JSON.parse(fs.readFileSync(f, "utf8").replace(/^\ufeff/, "")); if (!ok(o)) throw new Error("not ours"); return o; };
  /** Um arquivo que não abre nunca é escrito por cima: fica de lado, e a cópia boa mais nova toma o lugar. */
  function read(n, ok) {
    if (!fs.existsSync(at(n))) return null;
    try { return parse(at(n), ok); } catch (e) {
      const aside = at(n.replace(".json", ` quebrado ${Date.now()}.json`)); fs.copyFileSync(at(n), aside); console.error("pesquisa:", n, "não abre;", path.basename(aside), "guardado.", e.message);
      let old = []; try { old = fs.readdirSync(at(COPIES)).filter((f) => f.startsWith(n.replace(".json", " "))).sort().reverse(); } catch { /* ainda sem cópias */ }
      for (const f of old) try { return parse(at(path.join(COPIES, f)), ok); } catch { /* a anterior, então */ } return null;
    }
  }
  function load() {
    if (doc && mark() === stamp) return doc;
    const a = read(IDEAS, (o) => Array.isArray(o.ideas)), b = read(WEEK, (o) => Array.isArray(o.tasks)), seen = new Set(), tasks = [];
    const ideas = (a?.ideas || []).filter((o) => o && typeof o === "object").map((o) => idea(o, true)).filter((o) => !seen.has(o.id) && seen.add(o.id));
    for (const o of b?.tasks || []) try { tasks.push(task(o)); } catch { /* item sem dia: fica de fora */ }
    const followers = (b?.followers || []).filter((f) => { try { return day(f.date) && count(f.count) != null; } catch { return false; } }).map((f) => ({ date: f.date, count: count(f.count), ...(f.note ? { note: line(f.note, 120) } : {}) })).sort((x, y) => x.date.localeCompare(y.date));
    doc = { revision: Math.max(a?.revision || 0, b?.revision || 0, doc ? doc.revision + 1 : 0), ideas, goal: { ...GOAL, ...(b?.goal || {}) }, followers, tasks }; stamp = mark(); return doc;
  }
  const write = (n, o) => { const tmp = at(`${n}.${process.pid}.parte`); fs.writeFileSync(tmp, JSON.stringify(o, null, 1)); fs.renameSync(tmp, at(n)); };
  function save(next, which) {
    fs.mkdirSync(at(COPIES), { recursive: true });
    for (const n of which) {
      const copy = at(path.join(COPIES, n.replace(".json", ` ${today()}.json`))); if (fs.existsSync(at(n)) && !fs.existsSync(copy)) fs.copyFileSync(at(n), copy);
      write(n, n === IDEAS ? { revision: next.revision, ideas: next.ideas } : { revision: next.revision, goal: next.goal, followers: next.followers, tasks: next.tasks });
    }
    doc = next; stamp = mark();
    for (const f of fs.readdirSync(at(COPIES))) { const m = / (\d{4}-\d{2}-\d{2})\.json$/.exec(f); if (m && Date.now() - Date.parse(m[1]) > 31 * 864e5) fs.rmSync(at(path.join(COPIES, f)), { force: true }); }
  }
  /** Ideia que sai da lista fica em removidas.json; se voltar (Cmd+Z), sai de lá. */
  function gone(out, back) {
    if (!out.length && !back.length) return; let all = []; try { all = parse(at(GONE), Array.isArray); } catch { /* nenhuma ainda */ }
    const next = [...all.filter((o) => !back.includes(o.id) && !out.some((x) => x.id === o.id)), ...out.filter((o) => o.hook).map((o) => ({ ...o, removed: new Date().toISOString() }))]; if (next.length !== all.length || out.length) write(GONE, next);
  }

  function change(changes, { by } = {}) {
    if (!Array.isArray(changes) || !changes.length) throw bad("Nothing to change"); if (changes.length > 1000) throw bad("Too many changes at once");
    const was = load(), next = structuredClone(was), undo = [], touched = new Set(), out = [], back = [], now = new Date().toISOString(); let I = false, W = false;
    const add = (...steps) => undo.unshift(...steps);
    for (const c of changes) {
      if (!c || typeof c !== "object") throw bad("Unknown change");
      if (c.idea) {
        I = true; const k = next.ideas.findIndex((x) => x.id === c.idea), old = next.ideas[k];
        if (c.put) {
          const o = idea({ ...c.put, id: c.idea === "new" ? c.put.id : c.idea, ...(by && !c.put.by ? { by } : {}) }); if (c.idea === "new" && next.ideas.some((x) => x.id === o.id)) throw bad("There is already an idea with this id");
          if (old) { next.ideas[k] = o; add({ idea: o.id, put: old }); } else { next.ideas.splice(c.at ?? 0, 0, o); add({ idea: o.id, remove: true }); back.push(o.id); } touched.add(o.id); continue;
        }
        if (!old) throw bad("This idea isn't here any more", 404);
        if (c.remove) {
          const its = next.tasks.map((t, at) => ({ task: t.id, put: t, at })).filter((x) => x.put.idea === old.id); next.ideas.splice(k, 1); touched.delete(old.id); out.push(old); add({ idea: old.id, put: old, at: k }, ...its);
          if (its.length) { W = true; next.tasks = next.tasks.filter((t) => t.idea !== old.id); }
        } else if (c.set && typeof c.set === "object") {
          const o = { ...shape(old, c.set), updated: now }, prev = {}; for (const f of Object.keys(c.set)) if (FIELDS[f]) prev[f] = old[f]; next.ideas[k] = o; touched.add(o.id); add({ idea: old.id, set: prev });
        } else throw bad("Say what changes in this idea: set, put or remove");
      } else if (c.task) {
        W = true; const k = next.tasks.findIndex((x) => x.id === c.task), old = next.tasks[k];
        if (c.remove) { if (!old) throw bad("This isn't in the plan any more", 404); next.tasks.splice(k, 1); add({ task: old.id, put: old, at: k }); continue; }
        const o = task({ ...(c.put ? {} : old), ...(c.put || c.set), id: c.task === "new" ? null : c.task }); if (o.idea && !next.ideas.some((x) => x.id === o.idea)) throw bad("This idea isn't here any more", 404);
        if (old) { next.tasks[k] = o; add({ task: o.id, put: old }); } else { next.tasks.splice(c.at ?? next.tasks.length, 0, o); add({ task: o.id, remove: true }); }
      } else if (c.followers) {
        W = true; const d = day(c.followers), n = count(c.count), old = next.followers.find((f) => f.date === d); next.followers = next.followers.filter((f) => f.date !== d);
        if (n != null) next.followers.push({ date: d, count: n, ...(c.note ? { note: line(c.note, 120) } : {}) }); next.followers.sort((x, y) => x.date.localeCompare(y.date)); add({ followers: d, count: old ? old.count : null, ...(old?.note ? { note: old.note } : {}) });
      } else if (c.goal) {
        W = true; const g = { count: count(c.goal.count ?? next.goal.count), by: day(c.goal.by ?? next.goal.by), from: day(c.goal.from ?? next.goal.from) }; if (!g.count || !g.by || !g.from || g.from >= g.by) throw bad("The goal needs a number and a day after its start"); add({ goal: next.goal }); next.goal = g;
      } else throw bad("Unknown change");
    }
    next.revision = was.revision + 1; fs.mkdirSync(dir, { recursive: true }); save(next, [...(I ? [IDEAS] : []), ...(W ? [WEEK] : [])]); gone(out, back);
    return { revision: next.revision, undo, ideas: next.ideas.filter((x) => touched.has(x.id)), gone: out.map((o) => o.id).filter((id) => !next.ideas.some((x) => x.id === id)), order: next.ideas.map((x) => x.id), ...(W ? { week: { goal: next.goal, followers: next.followers, tasks: next.tasks } } : {}) };
  }
  return { dir, load, change };
}

/** O que cada post trouxe, por mil visualizações, do que mais trouxe seguidores ao que menos trouxe. */
function results(doc) {
  const all = doc.ideas.filter((i) => i.state === "posted").map((i) => {
    const n = i.numbers || {}, per = (k) => (n.views > 0 && n[k] != null ? +(n[k] / n.views * 1000).toFixed(1) : null);
    return { id: i.id, name: i.name || i.hook, hook: i.hook, format: i.format, topic: i.topic, posted: i.posted, link: i.link, ...{ views: null, saves: null, shares: null, followers: null }, ...i.numbers, per: { saves: per("saves"), shares: per("shares"), followers: per("followers") }, lesson: i.lesson };
  }).sort((a, b) => (b.per.followers ?? -1) - (a.per.followers ?? -1));
  const mid = (list) => { const s = list.filter((x) => x != null).sort((a, b) => a - b); return s.length ? +((s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2).toFixed(1) : null; };
  const usual = (list) => ({ posts: list.length, views: mid(list.map((r) => r.views)), saves: mid(list.map((r) => r.per.saves)), shares: mid(list.map((r) => r.per.shares)), followers: mid(list.map((r) => r.per.followers)) });
  const by = (k) => Object.fromEntries([...new Set(all.map((r) => r[k]).filter(Boolean))].map((v) => [v, usual(all.filter((r) => r[k] === v))]));
  return { posts: all, usual: usual(all), byFormat: by("format"), byTopic: by("topic") };
}

let mine = null;
async function handle(req, res, p, url, t) {
  if (p !== "/api/lujan/pesquisa") return false;
  try {
    mine ||= store(path.join(t.DATA_DIR, "pesquisa"));
    if (req.method === "GET") t.json(res, 200, mine.load());
    else if (req.method === "POST") {
      const b = await t.body(req), by = b.by === "claude" ? "claude" : "kevin", r = mine.change(b.changes, { by }); t.json(res, 200, r);
      t.broadcast?.("research", JSON.stringify({ revision: r.revision, from: String(b.from || ""), by, label: line(b.label, 120), undo: r.undo }));
    } else t.json(res, 405, { error: "get it or post it" });
  } catch (e) { if (!(e.code >= 400 && e.code < 600)) console.error("pesquisa:", e); t.json(res, e.code >= 400 && e.code < 600 ? e.code : 500, { error: e.code >= 400 && e.code < 600 ? e.message : "Your change couldn't be saved" }); }
  return true;
}
module.exports = { handle, store, results, today, STATES, FORMATS, KINDS, SURE, FIELDS: Object.keys(FIELDS) };
