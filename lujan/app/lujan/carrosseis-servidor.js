/* Lujan Resolve, área Carousels: a parte do servidor.
   carrosseis/<id>/carrossel.json   o carrossel (ver carrosseis-desenho.js)
   carrosseis/<id>/imagens/         cópias leves das imagens usadas; os originais do Kevin nunca mudam
   styles/carrossel-<id>.json       os estilos lidos das referências
   Tudo em /api/lujan/carrosseis/…; quem muda alguma coisa avisa as páginas abertas pelo evento "carousels". */
"use strict";
const fs = require("fs"), os = require("os"), path = require("path"), crypto = require("crypto");
const { spawn } = require("child_process"), { pipeline } = require("stream/promises");
const { DATA_DIR, MEDIA_DIR, ANALYSIS_DIR, PROJECT_FILE } = require("../paths");
const C = require("./carrosseis-desenho");
const TOOLS = path.join(os.homedir(), ".edicao"), DIR = path.join(DATA_DIR, "carrosseis"), STYLES = path.join(DATA_DIR, "styles"), PROJECTS = path.join(DATA_DIR, "projects"), READY = process.env.LUJAN_PRONTO || path.join(os.homedir(), "Documents", "Claude");
const IMAGE = process.env.LUJAN_IMAGEM || path.join(TOOLS, "bin", "imagem"), LIBRARY = path.join(os.homedir(), "Documents", "Claude", "Reference Library", "files"), API = "/api/lujan/carrosseis";
let T = null;   // as ferramentas que o servidor.js empresta (json, body, bad, run…)
const bad = (m, code = 400) => Object.assign(new Error(m), { code }), isId = (s) => /^c_[a-z0-9]{6,12}$/.test(s || ""), home = (id) => { if (!isId(id)) throw bad("No such carousel", 404); return path.join(DIR, id); };
const readJSON = (f) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return null; } };
const saveJSON = (f, o) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f + ".parte", JSON.stringify(o)); fs.renameSync(f + ".parte", f); };
const sum = (l, f) => l.reduce((n, x) => n + f(x), 0);
const clean = (s) => String(s || "").normalize("NFC").replace(/[/\\:*?"<>|\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").replace(/^[.\s]+|[.\s]+$/g, "").slice(0, 80);

/* ── Guardar ── */
function read(id) { const d = readJSON(path.join(home(id), "carrossel.json")); if (!d) throw bad("No such carousel", 404); return d; }
function write(d, from = "") { d.rev = (d.rev || 0) + 1; d.changed = new Date().toISOString(); saveJSON(path.join(home(d.id), "carrossel.json"), d); T?.broadcast?.("carousels", JSON.stringify({ id: d.id, rev: d.rev, from })); return d; }
const all = () => { try { return fs.readdirSync(DIR).filter(isId).map((id) => readJSON(path.join(DIR, id, "carrossel.json"))).filter(Boolean); } catch { return []; } };
const list = () => all().filter((d) => !d.making).sort((a, b) => (a.changed < b.changed ? 1 : -1)).map((d) => ({ id: d.id, name: d.name, w: d.w, h: d.h, format: C.formatOf(d), rev: d.rev, changed: d.changed, count: d.slides.length, slides: d.slides.slice(0, 4), style: d.style?.name || "", notes: d.slides.filter((s) => s.note?.text).length }));
function freeName(name) { const taken = new Set(all().map((d) => d.name)), base = clean(name) || "Carousel"; if (!taken.has(base)) return base; for (let n = 2; ; n++) if (!taken.has(`${base} ${n}`)) return `${base} ${n}`; }
function create({ name, format = "4:5", slides, from = null, style, colors, lang, making = false } = {}) {
  const [w, h] = C.FORMATS[format] || C.FORMATS["4:5"]; let n = 1; if (!name) { const taken = new Set(all().map((d) => d.name)); while (taken.has(`Carousel ${n}`)) n++; name = `Carousel ${n}`; }
  const d = { v: 1, id: "c_" + crypto.randomBytes(5).toString("hex").slice(0, 9), name: freeName(name), w, h, rev: 0, created: new Date().toISOString(), lang: lang || "pt", from, style: null, slides: (slides?.length ? slides : [{}]).slice(0, C.MAX).map((s) => (s.items ? s : C.slide(s))) };
  if (slides?.length || style) d.todo = [{ do: "dress", style: style || "lujan", colors: colors || "mine" }];   // quem abrir primeiro arruma (precisa medir as letras)
  if (making) d.making = true; fs.mkdirSync(path.join(home(d.id), "imagens"), { recursive: true }); return write(d);
}
/** Guarda o que veio da tela. Se o carrossel mudou por outro caminho no meio (um comando do Claude), junta slide por slide: vale a versão de quem mexeu em cada um. */
function save({ id, base, doc, touched = [], removed = [], from }) {
  const cur = read(id); if (!doc || !Array.isArray(doc.slides) || !doc.slides.length || doc.slides.length > C.MAX) throw bad("That isn't a carousel");
  const next = { ...cur, name: clean(doc.name) || cur.name, w: doc.w, h: doc.h, style: doc.style || null, lang: doc.lang || cur.lang, slides: doc.slides }; delete next.todo; let merged = false;
  if (!Object.values(C.FORMATS).some(([w, h]) => w === next.w && h === next.h)) throw bad("That format doesn't exist");
  if (base !== cur.rev) {
    merged = true; const theirs = new Map(cur.slides.map((s) => [s.id, s])), here = new Set(doc.slides.map((s) => s.id)), out = doc.slides.filter((s) => theirs.has(s.id) || touched.includes(s.id)).map((s) => (touched.includes(s.id) || !theirs.has(s.id) ? s : theirs.get(s.id)));
    cur.slides.forEach((s, i) => { if (here.has(s.id) || removed.includes(s.id)) return; const at = i ? out.findIndex((x) => x.id === cur.slides[i - 1].id) + 1 : 0; out.splice(at, 0, s); });
    next.slides = out.slice(0, C.MAX); if (!touched.includes("doc")) Object.assign(next, { name: cur.name, w: cur.w, h: cur.h, style: cur.style });
  }
  const d = write(next, from); return merged ? { rev: d.rev, doc: d } : { rev: d.rev };
}
function duplicate(id) {
  const d = read(id), name = d.name; d.id = "c_" + crypto.randomBytes(5).toString("hex").slice(0, 9); const to = home(d.id); fs.mkdirSync(to, { recursive: true });
  fs.cpSync(path.join(home(id), "imagens"), path.join(to, "imagens"), { recursive: true, mode: fs.constants.COPYFILE_FICLONE }); d.name = freeName(name + " copy"); d.created = new Date().toISOString(); d.rev = 0;
  const swap = (it) => { if (it.src) it.src = it.src.replace(id, d.id); return it; }; for (const s of d.slides) s.items.forEach(swap); return write(d);
}
/** Vai para o Lixo do Mac, de onde o Kevin pode trazer de volta. */
async function remove(id) { const d = read(id), from = home(id), to = path.join(DIR, `${clean(d.name) || "Carousel"} ${id}`); fs.renameSync(from, to); const r = await T.run("/usr/bin/trash", [to]); if (r.code !== 0) { fs.renameSync(to, from); throw bad("It couldn't be moved to the Trash", 500); } T.broadcast?.("carousels", JSON.stringify({ id, gone: true })); return { ok: true, name: d.name }; }

/* ── Imagens ── */
const srcOf = (id, file) => `${API}/img/${id}/${encodeURIComponent(file)}`;
async function look(args) { const r = await T.run(IMAGE, args); if (r.code !== 0) throw bad("This picture couldn't be opened", 415); return JSON.parse(r.s); }
/** Copia uma imagem para dentro do carrossel: em pé, em sRGB, leve, e com o rosto e o assunto já encontrados. */
async function ingest(id, file, extra = {}) {
  const dir = path.join(home(id), "imagens"); fs.mkdirSync(dir, { recursive: true }); if (!fs.existsSync(file)) throw bad("The file is missing", 404);
  const st = fs.statSync(file), key = crypto.createHash("sha1").update(`${path.resolve(file)}|${st.size}|${st.mtimeMs}|${extra.t ?? ""}`).digest("hex").slice(0, 12), info = path.join(dir, key + ".json"); let o = readJSON(info);
  if (!o || !fs.existsSync(path.join(dir, o.file))) {
    if (/\.svg$/i.test(file)) throw bad("SVG files aren't supported here. Use a PNG instead.", 415);
    o = await look(extra.t != null ? ["quadro", file, String(extra.t), path.join(dir, key)] : ["entrar", file, path.join(dir, key), "2600"]); saveJSON(info, o);
  }
  const p = { src: srcOf(id, o.file), iw: o.w, ih: o.h, faces: o.faces, focus: o.focus, map: o.map }; if (extra.name) p.name = extra.name; if (extra.from) p.from = extra.from; return p;
}
/** De onde vier: {item} da biblioteca, {video, t} de um vídeo do app, {src} de uma mídia do app ou {path} do Mac. */
async function picture(id, o) {
  if (o.item) {
    if (!(await T.ensureLibrary())) throw bad("The reference library didn't answer", 502); if (!/^[0-9a-f]{12}$/.test(o.item)) throw bad("No such item in References", 404); const m = await T.item(o.item); if (m.kind !== "image") throw bad("This one isn't a picture");
    if (!m.usable) throw bad("This one is only inspiration. If you have the right to use it, mark “Yes, I can use it” in References first.", 403);
    return ingest(id, path.join(LIBRARY, path.basename(m.file)), { name: m.title, from: { item: o.item, source: m.source || "" } });
  }
  if (o.video) { const file = T.localFile(o.video); if (!file) throw bad("This video isn't on this Mac any more", 404); const t = Math.max(0, Math.round((+o.t || 0) * 100) / 100); return ingest(id, file, { t, name: path.basename(file), from: { video: o.video, t } }); }
  if (o.src?.startsWith(API + "/img/")) { const [cid, name] = o.src.slice(API.length + 5).split("/"), file = path.join(home(cid), "imagens", path.basename(decodeURIComponent(name || ""))); return ingest(id, file, { name: o.name }); }   // colada de outro carrossel
  if (o.src) { const file = T.localFile(o.src); if (!file) throw bad("The file is missing", 404); return ingest(id, file, { name: path.basename(file), from: { src: o.src } }); }
  if (o.path) { const file = path.resolve(String(o.path).replace(/^~(?=\/)/, os.homedir())); return ingest(id, file, { name: path.basename(file), from: { file } }); }
  throw bad("Which picture?");
}
async function receive(req, id, name) {
  const dir = path.join(home(id), "imagens"), tmp = path.join(dir, ".chegando-" + crypto.randomBytes(4).toString("hex") + (path.extname(name || "").toLowerCase() || ".img")); fs.mkdirSync(dir, { recursive: true });
  try { await pipeline(req, fs.createWriteStream(tmp)); const p = await ingest(id, tmp, { name: path.basename(name || "Picture") }); return p; } finally { fs.rmSync(tmp, { force: true }); }
}
const making = new Map();
/** O arquivo de uma imagem do carrossel; com `w`, uma versão pequena para as miniaturas. */
async function imageFile(id, name, w) {
  const dir = path.join(home(id), "imagens"), f = path.join(dir, path.basename(name)); if (!fs.existsSync(f)) return null; const size = [160, 320, 640].find((x) => x >= w); if (!w || !size) return f;
  const out = path.join(dir, "mini", `${size}-${path.basename(name)}`); if (fs.existsSync(out)) return out;
  if (!making.has(out)) making.set(out, (async () => { fs.mkdirSync(path.dirname(out), { recursive: true }); const o = readJSON(path.join(dir, path.basename(name).replace(/\.\w+$/, ".json"))), tmp = out.replace(/(\.\w+)$/, ".parte$1"), side = o ? Math.round(size * Math.max(1, o.h / o.w)) : size * 2, r = await T.run("/usr/bin/sips", ["-Z", String(side), f, "--out", tmp]); if (r.code !== 0 || !fs.existsSync(tmp)) return f; fs.renameSync(tmp, out); return out; })().finally(() => making.delete(out)));
  return making.get(out);
}
/** Imagens que nenhum slide usa há uma semana saem da pasta do carrossel (são cópias), e rascunhos interrompidos no meio também. */
function tidy() {
  for (const d of all()) try { if (d.making && Date.now() - Date.parse(d.changed) > 36e5) { fs.rmSync(home(d.id), { recursive: true, force: true }); continue; } const dir = path.join(home(d.id), "imagens"), used = JSON.stringify(d.slides); for (const f of fs.readdirSync(dir)) { const p = path.join(dir, f), key = f.replace(/\.\w+$/, ""); if (f === "mini" || used.includes(key) || Date.now() - fs.statSync(p).mtimeMs < 7 * 864e5) continue; fs.rmSync(p, { force: true }); } } catch { /* pasta ainda não existe */ }
}

/* ── Estilos ── */
const styleFile = (id) => { if (!/^[a-z0-9_-]{1,40}$/.test(id || "")) throw bad("No such style", 404); return path.join(STYLES, `carrossel-${id}.json`); };
/** Os lidos de imagens ou carrosséis, os guardados pelo Kevin e, dos vídeos já lidos, a mesma receita em forma de carrossel. */
function styles() {
  const out = new Map([["lujan", C.HOUSE]]); let files = []; try { files = fs.readdirSync(STYLES); } catch { /* ainda não há estilos */ }
  for (const f of files) if (/^[a-z0-9_-]{1,40}\.json$/.test(f) && !f.startsWith("carrossel-")) { const o = readJSON(path.join(STYLES, f)); if (o?.captions && o.pictures && o.ref) { const id = f.slice(0, -5); out.set(id, C.fromVideo({ ...o, id })); } }
  for (const f of files) if (/^carrossel-[a-z0-9_-]{1,40}\.json$/.test(f)) { const o = readJSON(path.join(STYLES, f)); if (o?.kind === "carousel" && o.layouts && o.type) { const id = f.slice(10, -5); out.set(id, { ...o, id }); } }
  return [...out.values()];
}
function saveStyle(o) { if (!o?.layouts || !o.type || !o.colors) throw bad("That isn't a carousel style"); const id = o.id && o.id !== "lujan" && /^[a-z0-9_-]{1,40}$/.test(o.id) ? o.id : "my-" + crypto.randomBytes(4).toString("hex"), s = { ...o, v: 1, kind: "carousel", id, name: clean(o.name) || "My style" }; delete s.colorsFrom; saveJSON(styleFile(id), s); return s; }
function dropStyle(id) { const f = styleFile(id); if (!fs.existsSync(f)) throw bad("This style comes from a video. It leaves when the video leaves References.", 403); fs.mkdirSync(path.join(STYLES, "removed"), { recursive: true }); fs.renameSync(f, path.join(STYLES, "removed", `carrossel-${id} ${Date.now()}.json`)); return { ok: true }; }
/** Lê o visual de uma ou mais imagens da biblioteca, na ordem dos slides. */
async function readLook(ids, name, j) {
  if (!(await T.ensureLibrary())) throw new Error("The reference library didn't answer"); const list = []; for (const id of ids) list.push(await T.item(id));
  if (list.length === 1 && list[0].kind === "video") { const s = styles().find((x) => x.id === ids[0]); if (s) return s; throw bad("Read this video's style in References first"); }
  if (list.some((m) => m.kind !== "image")) throw bad("Choose pictures only, in the order of the slides");
  const dir = path.join(ANALYSIS_DIR, "leituras", "carrossel-" + crypto.randomBytes(4).toString("hex")); fs.mkdirSync(dir, { recursive: true });
  try {
    const out = path.join(dir, "estilo.json"), r = await steps("python", [path.join(TOOLS, "scripts", "ler_carrossel.py"), out, ...list.map((m) => path.join(LIBRARY, path.basename(m.file)))], (l) => { const f = parseFloat(l); if (f >= 0 && f <= 1) j.f = Math.max(j.f, Math.min(.98, f)); });
    const o = r.code === 0 && readJSON(out); if (!o) { console.error("ler_carrossel:", r.err); throw new Error("This look couldn't be read"); }
    return saveStyle({ ...o, id: ids.length === 1 ? ids[0] : crypto.createHash("sha1").update(ids.join()).digest("hex").slice(0, 12), ref: ids, name: clean(name) || list[0].title, by: list[0].author || "", read: new Date().toISOString().slice(0, 10) });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

/** Apaga uma pasta de trabalho minha. O navegador escondido às vezes ainda escreve nela: tenta de novo e nunca estraga uma entrega. */
function away(dir) { try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 6, retryDelay: 150 }); } catch { setTimeout(() => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* fica para o próximo início do Mac */ } }, 8000).unref(); } }

/* ── Vídeos do app ── */
const projectFile = (id) => (readJSON(path.join(PROJECTS, "index.json"))?.active === id ? PROJECT_FILE : path.join(PROJECTS, id, "project.json"));   // só leitura: um vídeo nunca é mudado daqui
function project(id) { if (!/^p_[a-z0-9]+$/.test(id || "")) throw bad("No such video", 404); const p = readJSON(projectFile(id)); if (!p) throw bad("No such video", 404); return p; }
function videos() {
  const seen = new Set(), out = []; let ids = []; try { ids = fs.readdirSync(PROJECTS).filter((x) => x.startsWith("p_")); } catch { /* nenhum vídeo ainda */ }
  const active = readJSON(path.join(PROJECTS, "index.json"))?.active; ids.sort((a, b) => (b === active) - (a === active));
  for (const id of ids) {
    const p = readJSON(projectFile(id)); if (!p?.clips?.length) continue; const used = new Map(); for (const c of p.clips) if (c.kind === "video" && c.mediaId) used.set(c.mediaId, (used.get(c.mediaId) || 0) + c.duration);
    const files = p.media.filter((m) => m.kind === "video" && used.has(m.id) && m.duration > 2 && T.localFile(m.src)).sort((a, b) => used.get(b.id) - used.get(a.id)).map((m) => ({ src: m.src, name: m.name, duration: m.duration, w: m.width, h: m.height })); if (!files.length) continue;
    const key = files.map((f) => f.src).join(); out.push({ id, name: p.name, seconds: Math.max(0, ...p.clips.map((c) => c.start + c.duration)), files, twin: seen.has(key), thumb: fs.existsSync(path.join(PROJECTS, id, "thumb.jpg")) ? `/api/projects/thumb?id=${id}` : "" }); seen.add(key);
  }
  return out;
}
function wordsOf(m) {   // a transcrição que já existe para este arquivo (o mesmo nome e a mesma duração)
  const dir = path.join(ANALYSIS_DIR, "transcripts"), stem = path.basename(decodeURIComponent(m.src)).replace(/\.\w+$/, ""); let files = []; try { files = fs.readdirSync(dir); } catch { return null; }
  for (const f of files) { if (!f.startsWith(stem.replace(/[^\w\-]+/g, "_").slice(0, 40))) continue; const d = readJSON(path.join(dir, f)); if (d?.words?.length && Math.abs(d.duration - m.duration) < .6) return d; } return null;
}
const FILLER = /^(né|tá|tipo|basicamente|enfim)[,.]?$/i, LEAD = /^(e|and|y|assim|então|bom|well|so|pues|bueno)[,.]?$/i, HELLO = /^(e aí|oi|olá|fala|bom dia|boa tarde|boa noite|hey|hi|hello|hola|prazer)\b/i, CALL = /(convid|acompanh|segu[ei]|siga|coment|particip|salv[ae]|compartilh[ae] com|follow|join|subscribe|sígueme|acompáñ)/i, TURN = /\b(mas|porém|só que|não (só|somente|apenas)|but|pero|sin embargo)\b/i;
const JOIN = /^(a|o|e|é|as|os|ao|de|da|do|das|dos|em|no|na|nos|nas|um|uma|com|por|que|quem|se|me|meu|minha|meus|minhas|pra|pro|para|the|an|of|to|in|and|or|y|el|la|un|en|los|las|con|del|al)$/i, LINK = /^(e|mas|que|pra|para|porque|inclusive|quando|and|but|because|when|y|pero|cuando)$/i;
const norm = (s) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, ""), bare = (w) => norm(w).replace(/[^\p{L}\p{N}]+/gu, ""), many = (s) => s.split(/\s+/).filter(Boolean);
/** As frases do vídeo editado, na ordem dele, com o instante no arquivo, as imagens que apareciam ali e as palavras em destaque.
    As legendas da edição valem mais que a transcrição, porque já foram corrigidas; dela vêm as vírgulas e o que não tem legenda. */
function speech(id) {
  const p = project(id), media = new Map(p.media.map((m) => [m.id, m])), off = new Set(p.disabledTracks || []), on = (c) => !c.disabled && !off.has(c.track), shots = p.clips.filter((c) => c.kind === "video" && c.track === "V1" && on(c)).sort((a, b) => a.start - b.start), heard = [], lost = new Set(); let lang = "pt";
  for (const c of shots) {
    const m = media.get(c.mediaId), d = m && wordsOf(m); if (!d) { if (m && m.duration > 4) lost.add(m.src); continue; } lang = d.language || lang; const sp = +c.props?.speed || 1, end = c.in + c.duration * sp;
    for (const [w, a, b] of d.words) if (Math.min(b, end) - Math.max(a, c.in) > (b - a) * .45) heard.push({ w, t: c.start + (Math.max(a, c.in) - c.in) / sp, u: c.start + (Math.min(b, end) - c.in) / sp });
  }
  const inside = p.clips.filter((c) => c.kind === "comp" && on(c)).flatMap((c) => (p.comps?.find((x) => x.id === c.compId)?.clips || []).filter((x) => x.kind === "text").map((x) => ({ ...x, start: c.start + x.start - (c.in || 0), big: true })));   // a palavra grande atrás da pessoa
  const caps = [...p.clips.filter((c) => c.kind === "text" && on(c)), ...inside].filter((c) => c.props?.text?.trim() && c.duration < 9 && many(c.props.text).length <= 14).sort((a, b) => a.start - b.start), sizes = caps.map((c) => c.props.fontSize || 0).sort((a, b) => a - b), usual = sizes[Math.floor(sizes.length / 3)] || 60, isKey = (c) => c.big || c.props.italic || c.props.fontSize > usual * 1.35;
  const say = (c) => c.props.text.replace(/\s+/g, " ").trim().replace(/\p{Lu}{4,}/gu, (w) => (heard.some((h) => bare(h.w) === norm(w) && /^\p{Lu}\p{Ll}/u.test(h.w)) || c.big ? w[0] + w.slice(1).toLowerCase() : w)), keys = [...new Set(caps.filter(isKey).map(say))]; let words = [], use = heard;
  if (caps.length >= 6 && sum(caps, (c) => many(c.props.text).length) > heard.length * .4) {
    let end = 0; const hole = (a, b) => { if (b - a > .45) for (const h of heard) if ((h.t + h.u) / 2 > a + .08 && (h.t + h.u) / 2 < b - .08) words.push(h); };
    caps.forEach((c, i) => {
      hole(end, c.start); const ws = many(say(c)), before = words.at(-1), first = /^\p{Lu}/u.test(ws[0]) && !isKey(c) && !(before && JOIN.test(before.w));
      ws.forEach((w, k) => { const t = c.start + c.duration * k / ws.length; words.push({ w, t, u: c.start + c.duration * (k + 1) / ws.length, first: k === 0 && (first || !i), clip: k === 0 }); }); end = Math.max(end, c.start + c.duration);
    }); hole(end, Math.max(0, ...heard.map((h) => h.u))); use = words;
    words.forEach((x, i) => { const n = words[i + 1], h = n && /[\p{L}\p{N}]$/u.test(x.w) ? heard.findIndex((y) => Math.abs(y.t - x.t) < 1 && bare(y.w) === bare(x.w)) : -1; if (h >= 0 && /[,;:]$/.test(heard[h].w) && bare(heard[h + 1]?.w || "") === bare(n.w)) x.w += ","; });
  }
  if (!use.length) return { lang, sentences: [], keys: [], listen: [...lost], name: p.name };
  const at = (t) => { const c = shots.find((x) => t >= x.start - .01 && t < x.start + x.duration) || shots.at(-1); return { src: media.get(c.mediaId)?.src, s: c.in + Math.max(0, Math.min(c.duration, t - c.start)) * (+c.props?.speed || 1) }; };
  const stills = p.clips.filter((c) => c.kind === "image" && on(c)).map((c) => ({ a: c.start, b: c.start + c.duration, m: media.get(c.mediaId) })).filter((x) => x.m), groups = []; let now = [];
  use.forEach((x, i) => { const captioned = use === words, last = use[i - 1], stop = last && (captioned ? x.first || (now.length > 11 && x.clip && LINK.test(x.w)) : /[.?!…]$/.test(last.w) || (now.length > 9 && (x.t - last.u > .45 || /[,;:]$/.test(last.w))) || (now.length > 20 && LINK.test(x.w))); if (stop && now.length) { groups.push(now); now = []; } now.push(x); }); if (now.length) groups.push(now);
  for (let i = 1; i < groups.length; i++) if (groups[i].length < 4) { groups[i - 1].push(...groups.splice(i--, 1)[0]); }
  const sentences = groups.map((ws) => { const t = ws[0].t, u = ws.at(-1).u, a = at(t), b = at(u - .02); return { text: ws.map((x) => x.w).join(" ").replace(/,$/, ""), src: a.src, a: a.s, b: b.src === a.src && b.s > a.s && b.s - a.s < (u - t) * 1.5 + 1 ? b.s : a.s + Math.min(2, u - t), t, u, pictures: [...new Set(stills.filter((s) => s.a < u - .1 && s.b > t + .1).map((s) => s.m.src))] }; });
  return { lang, sentences, keys, listen: [...lost], name: p.name };
}
/** Tira o que é só de fala: "e aí", "né", o "E" do começo. */
function tidyLine(s) { let w = s.replace(/\s+/g, " ").trim().split(" ").filter((x) => !FILLER.test(x)); while (w.length > 3 && LEAD.test(w[0])) w = w.slice(1); let t = w.join(" ").replace(/[,;:]$/, ""); return t.charAt(0).toUpperCase() + t.slice(1); }
/** Marca com *asteriscos* a palavra em destaque: a mesma que foi destacada na edição do vídeo, se houver. */
function star(text, keys) {
  const flat = norm(text), best = keys.filter((k) => k.length > 2).map((k) => ({ k, at: flat.search(new RegExp("(^|[^\\p{L}\\p{N}])" + norm(k).replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(?![\\p{L}\\p{N}])", "u")) })).filter((x) => x.at >= 0).sort((a, b) => b.k.length - a.k.length)[0]; let at, len;
  if (best) { at = best.at + (/[\p{L}\p{N}]/u.test(flat[best.at]) ? 0 : 1); len = best.k.length; }
  else { const words = [...text.replace(/\[[^\]]*\]/g, (m) => " ".repeat(m.length)).matchAll(/[\p{L}\p{N}-]+(?:[.,]\d+)*%?/gu)].filter((m) => m[0].length > 5 || /\d{2}/.test(m[0])); const m = words.find((x) => /\d/.test(x[0])) || words.sort((a, b) => b[0].length - a[0].length)[0]; if (!m) return text; at = m.index; len = m[0].length; }
  return text.slice(0, at) + "*" + text.slice(at, at + len) + "*" + text.slice(at + len);
}
function halves(text, max = 13) {   // frase longa: a primeira parte vira título, o resto vira texto
  const w = text.split(" "); if (w.length <= max) return [text.replace(/[.]$/, ""), ""];
  let cut = 0; w.forEach((x, i) => { if (i >= 3 && i < max && !JOIN.test(x) && (/[,;:]$/.test(x) || /^(mas|porque|que|e|para|pra|quando|but|because|and|when|pero|cuando)$/i.test(w[i + 1] || "")) && Math.abs(i - 8) <= Math.abs(cut - 8)) cut = i + 1; }); if (!cut) cut = 10;
  const rest = w.slice(cut).join(" "); return [w.slice(0, cut).join(" ").replace(/[,;:.]$/, ""), rest.charAt(0).toUpperCase() + rest.slice(1)];
}
const CTA = { pt: "Acompanhe *essa jornada*", es: "Acompaña *este camino*", en: "Follow *the journey*" };
/** Os quadros bons perto dos instantes pedidos: rosto nítido e olhos abertos. */
async function goodFrames(src, spans) {
  const file = T.localFile(src); if (!file) throw bad("This video isn't on this Mac any more", 404); const ask = []; spans.forEach(([a, b], n) => { const step = Math.max(.24, (b - a) / 9); for (let t = a + .12; t < b; t += step) ask.push([n, Math.round(t * 100) / 100]); });
  const r = await T.run(IMAGE, ["quadros", file, ask.slice(0, 400).map((x) => x[1]).join(",")]), seen = new Map(); for (const l of r.s.split("\n")) try { const o = JSON.parse(l); seen.set(o.t, o); } catch { /* aviso do sistema */ }
  return spans.map((s, n) => ask.filter((x) => x[0] === n).map((x) => seen.get(x[1])).filter(Boolean).map((o) => ({ t: o.t, face: o.face || null, good: (o.q || 0) + (o.olhos > .2 ? .4 : o.olhos > .15 ? .1 : -.5) - Math.max(0, (o.boca || 0) - .06) * 3 + Math.min(.15, (o.nitidez || 0) / 1500) })).sort((a, b) => b.good - a.good));
}
/** Um rascunho a partir de um vídeo: gancho no primeiro slide, as ideias mais fortes no meio e o convite no fim. */
async function draft(id, { count = 7, format = "4:5", style, colors, name } = {}, j) {
  const S = speech(id);
  count = Math.max(3, Math.min(C.MAX, Math.round(count) || 7)); const lines = S.sentences.map((s, i) => ({ ...s, i, line: tidyLine(s.text) })).filter((s) => s.line.split(" ").length >= 3), keyIn = (s) => S.keys.some((k) => norm(s.line).includes(norm(k)));
  for (const s of lines) { const n = s.line.split(" ").length; s.call = CALL.test(s.line) && s.i > S.sentences.length * .45; s.score = (keyIn(s) ? 2 : 0) + (/\d/.test(s.line) ? 1.4 : 0) + (TURN.test(s.line) ? 1.2 : 0) + (s.pictures.length ? .8 : 0) + (/\?$/.test(s.line) ? 1 : 0) - (HELLO.test(s.text) ? 4 : 0) - (LINK.test(s.text.split(" ")[0]) && !/^(mas|but|pero|e|and|y)$/i.test(s.text.split(" ")[0]) ? 1.5 : 0) - (n < 4 ? 2 : 0) - Math.max(0, n - 24) * .12; }
  const strong = (s) => s.score + (/\d/.test(s.line) ? 1 : 0) + (s.i < S.sentences.length * .4 ? 1 : 0) - Math.max(0, s.line.split(" ").length - 12) * .3, hook = [...lines].filter((s) => !s.call).sort((a, b) => strong(b) - strong(a))[0] || lines[0], end = lines.filter((s) => s.call && s !== hook).sort((a, b) => a.line.length - b.line.length)[0];
  const ideas = lines.filter((s) => s !== hook && s !== end && !HELLO.test(s.text)).sort((a, b) => b.score - a.score).slice(0, count - 2).sort((a, b) => a.i - b.i), chosen = [hook, ...ideas], doc = create({ name: name || `${S.name} carousel`, format, from: { project: id, name: S.name }, lang: S.lang, making: true }); j.f = .1;
  try {
    const bySrc = new Map(), S1 = styles().find((x) => x.id === style) || C.HOUSE, onTop = !!S1.layouts.person; chosen.forEach((s, n) => { const need = n === 0 || !s.pictures.length || (onTop && n % 2 === 0); if (need) bySrc.set(s.src, [...(bySrc.get(s.src) || []), { n, span: [s.a, Math.max(s.b, s.a + 1)] }]); }); const frame = new Map();
    for (const [src, l] of bySrc) { const got = await goodFrames(src, l.map((x) => x.span)); l.forEach((x, k) => { if (got[k][0]) frame.set(x.n, { video: src, t: got[k][0].t }); }); } j.f = .45;
    const slides = []; let talking = 0; const used = new Set();
    for (const [n, s] of chosen.entries()) {
      const [title, body] = halves(s.line, n ? 13 : 12), o = { role: n ? "" : "cover", title: star(title, S.keys), body: n ? body : "", pictures: [] }, art = s.pictures.find((x) => !used.has(x));
      if (n && art) { used.add(art); if (frame.has(n)) o.pictures.push(await picture(doc.id, frame.get(n))); o.pictures.push(await picture(doc.id, { src: art })); }   // ora a imagem sozinha, ora por cima do Kevin, como nos vídeos de referência
      else if (frame.has(n) && (n === 0 || talking++ % 2 === 0)) o.pictures.push(await picture(doc.id, frame.get(n)));   // nem todo slide leva o rosto: alternar dá ritmo
      if (!n) o.mark = "letters"; slides.push(C.slide(o)); j.f = .45 + .5 * (n + 1) / (chosen.length + 1);
    }
    slides.push(C.slide({ role: "cta", title: end && end.line.split(" ").length <= 9 ? star(end.line.replace(/[.]$/, ""), S.keys) : CTA[S.lang] || CTA.en, body: "@kevinslujan", pill: true, star: true, mark: "letters" })); const d = read(doc.id); delete d.making; d.slides = slides.slice(0, C.MAX); d.todo = [{ do: "dress", style: style || "lujan", colors: colors || "mine" }]; return { id: write(d).id };
  } catch (e) { fs.rmSync(home(doc.id), { recursive: true, force: true }); throw e; }
}

/** Uma ideia da área Research vira um carrossel: o gancho, um slide por ponto e o convite. */
/** Um ponto da ideia em título e texto: "antes → depois", ou a primeira frase e o resto. */
function point(l) {
  const up = (x) => x.charAt(0).toUpperCase() + x.slice(1), arrow = l.split(/\s*(?:→|->)\s*/); if (arrow.length === 2 && arrow[0] && arrow[1]) return [arrow[0], up(arrow[1])];
  const m = /^(.+?[.!?])\s+(\S.*)$/.exec(l); return m && m[1].split(" ").length <= 14 ? [m[1].replace(/[.]$/, ""), m[2]] : halves(l);
}
async function fromIdea(o) {
  const all = (Array.isArray(o.points) ? o.points : []).map((x) => String(x?.text ?? x ?? "").trim()).filter(Boolean), COVER = /^(capa|cover|portada)\s*:/i, about = [...all.filter((l) => COVER.test(l)), o.notes].filter(Boolean).join("\n"), lines = all.filter((l) => !COVER.test(l)).slice(0, C.MAX - 2), hook = String(o.hook || o.name || "").trim(); if (!hook) throw bad("Write the hook first"); const d = create({ name: o.name || hook.split(" ").slice(0, 6).join(" "), from: { idea: String(o.id || "") }, making: true }), arts = [];
  try {
    for (const r of (o.refs || []).slice(0, 20)) try { arts.push(await picture(d.id, { item: String(r?.id ?? r) })); } catch { /* só inspiração, ou não é imagem: não entra */ }
    const slides = [C.slide({ role: "cover", title: star(hook.replace(/[.]$/, ""), []), mark: "letters", note: about, pictures: arts.splice(0, 1) }), ...lines.map((l) => { const [title, body] = point(l); return C.slide({ title: star(title, []), body, pictures: arts.splice(0, 1) }); }), C.slide({ role: "cta", title: o.cta ? star(String(o.cta).replace(/[.]$/, ""), []) : CTA.pt, body: "@kevinslujan", pill: true, star: true, mark: "letters" })];
    const f = read(d.id); delete f.making; f.slides = slides; f.todo = [{ do: "dress", style: "lujan", colors: "mine" }]; write(f); return { id: f.id, name: f.name };
  } catch (e) { fs.rmSync(home(d.id), { recursive: true, force: true }); throw e; }
}

/* ── Mudar por comando ── o que o Claude faz pelo terminal; a página (ou a janela escondida) arruma os slides depois */
async function change(id, ops) {
  const d = read(id), todo = d.todo || [], tidy = new Set(), fresh = new Set(), spot = (x) => { const n = typeof x === "number" || /^\d+$/.test(x) ? +x - 1 : d.slides.findIndex((s) => s.id === x); if (!d.slides[n]) throw bad(`There is no slide ${x}`); return n; };
  const thing = (s, x) => { const it = s.items.find((i) => i.id === x) || s.items.find((i) => i.kind === "text" && i.part === x) || s.items.filter((i) => i.kind === (x === "logo" ? "logo" : "picture"))[(/^picture(\d)$/.exec(x || "") || [0, 1])[1] - 1]; if (!it) throw bad(`There is no "${x}" on that slide`); return it; };
  for (const o of Array.isArray(ops) ? ops : [ops]) {
    const s = o.slide != null && o.op !== "add" ? d.slides[spot(o.slide)] : null; if (["text", "set", "remove", "move", "duplicate", "picture", "look", "note", "tidy"].includes(o.op) && !s) throw bad(`"${o.op}" needs the slide's number`);
    if (o.op === "add") { if (d.slides.length >= C.MAX) throw bad(`Instagram takes up to ${C.MAX} slides`); const c = o.content || {}, n = C.slide({ ...c, pictures: [] }); for (const [k, p] of [c.picture, ...(c.pictures || [])].filter(Boolean).entries()) n.items.splice(k, 0, { id: C.rid(), kind: "picture", x: 0, y: 0, w: d.w, h: d.h, zoom: 1, ...await picture(id, p) }); d.slides.splice(o.at ? Math.max(0, Math.min(d.slides.length, o.at - 1)) : d.slides.length, 0, n); fresh.add(n.id); }
    else if (o.op === "text") { const it = s.items.find((i) => i.kind === "text" && (i.id === o.part || i.part === (o.part || "title"))); if (it) { if (o.text) it.text = o.text; else s.items = s.items.filter((x) => x !== it); if (s.auto) tidy.add(s.id); } else if (o.text) { s.items.push(C.slide({ [o.part || "title"]: o.text }).items[0]); fresh.add(s.id); } }
    else if (o.op === "set") { const { id: _, kind, ...props } = o.props || {}; Object.assign(o.item ? thing(s, o.item) : s, props); if (s.auto && !["x", "y", "w", "h", "at"].some((k) => k in props)) tidy.add(s.id); else if (o.item) s.auto = false; }
    else if (o.op === "remove") { if (o.item) { const it = thing(s, o.item); s.items = s.items.filter((x) => x !== it); if (s.auto) tidy.add(s.id); } else { if (d.slides.length === 1) throw bad("A carousel needs at least one slide"); d.slides = d.slides.filter((x) => x !== s); } }
    else if (o.op === "move") { d.slides = d.slides.filter((x) => x !== s); d.slides.splice(Math.max(0, Math.min(d.slides.length, o.to - 1)), 0, s); }
    else if (o.op === "duplicate") { if (d.slides.length >= C.MAX) throw bad(`Instagram takes up to ${C.MAX} slides`); const c = structuredClone(s); c.id = C.rid(); c.note = null; for (const it of c.items) it.id = C.rid(); d.slides.splice(d.slides.indexOf(s) + 1, 0, c); }
    else if (o.op === "picture") { const p = await picture(id, o.picture || o), old = o.item ? thing(s, o.item) : null; if (old) Object.assign(old, { faces: [], focus: null, ...p, zoom: 1, hand: false }); else s.items.unshift({ id: C.rid(), kind: "picture", x: 0, y: 0, w: d.w, h: d.h, zoom: 1, ...p }); fresh.add(s.id); }
    else if (o.op === "look") { if (o.look && !C.LOOKS[o.look]) throw bad(`Looks: ${Object.keys(C.LOOKS).join(", ")}`); s.look = o.look || ""; fresh.add(s.id); }
    else if (o.op === "tidy") fresh.add(s.id);
    else if (o.op === "note") s.note = o.text ? { text: o.text, at: Date.now() } : null;
    else if (o.op === "style") { if (!styles().some((x) => x.id === (o.style || "lujan"))) throw bad("No such style"); todo.push({ do: "dress", style: o.style || "lujan", colors: o.colors || "mine", only: o.only }); }
    else if (o.op === "format") { if (!C.FORMATS[o.format]) throw bad("Formats: 4:5, 1:1, 3:4"); todo.push({ do: "format", key: o.format }); }
    else if (o.op === "name") d.name = freeName(o.name);
    else throw bad(`I don't know "${o.op}"`);
  }
  if (fresh.size) todo.push({ do: "dress", only: [...fresh] }); if (tidy.size) todo.push({ do: "tidy", only: [...tidy] }); if (todo.length) d.todo = todo; return write(d);
}

/* ── Exportar ── arquivos numerados numa pasta nova a cada vez, dentro da pasta do vídeo (ou do carrossel) em Documentos/Claude */
const going = new Map(), done = new Map(), two = (n) => String(n).padStart(2, "0"), shown = (dir) => path.relative(os.homedir(), dir).split(path.sep).join(" › ");
function folderOf(d) {
  const known = readJSON(path.join(DATA_DIR, "pastas.json")) || {}; if (d.from?.project) return clean(known[d.from.project]) || clean(readJSON(projectFile(d.from.project))?.name || d.from.name) || clean(d.name);
  const f = path.join(home(d.id), "pasta.json"), mine = clean(readJSON(f)?.folder); if (mine) return mine; const name = clean(d.name) || "Carousel"; saveJSON(f, { folder: name }); return name;   // a pasta não muda se o carrossel mudar de nome
}
function version(dir, base) { let n = 0; const rx = new RegExp("^" + base.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + " v(\\d{1,3})\\b", "i"); try { for (const f of fs.readdirSync(dir)) { const m = rx.exec(f.normalize("NFC")); if (m) n = Math.max(n, +m[1]); } } catch { /* a pasta nasce agora */ } return n + 1; }
function plan(id) { const d = read(id), dir = path.join(READY, folderOf(d)), base = clean(d.name) || "Carousel"; return { name: `${base} v${two(version(dir, base))}`, folder: shown(dir), dir, base }; }
function begin({ id, type, count }) {
  const { dir, base, name, folder } = plan(id), key = crypto.randomUUID(), tmp = path.join(dir, `.${key}.parte`); if (!(count >= 1 && count <= C.MAX)) throw bad("How many slides?");
  try { fs.mkdirSync(tmp, { recursive: true }); } catch (e) { throw bad(e.code === "EPERM" || e.code === "EACCES" ? "The app can't write in Documents" : "The folder couldn't be made", 500); } going.set(key, { tmp, dir, base, count, ext: type === "jpg" ? "jpg" : "png", got: new Set() }); return { key, name, folder };
}
async function put(req, key, n) {
  const o = going.get(key); if (!o) throw bad("This export was stopped", 404); if (!(n >= 1 && n <= o.count)) throw bad("No such slide"); const f = path.join(o.tmp, `${two(n)}.${o.ext}`); await pipeline(req, fs.createWriteStream(f));
  const head = Buffer.alloc(4), h = fs.openSync(f, "r"); fs.readSync(h, head, 0, 4, 0); fs.closeSync(h); if (!(o.ext === "png" ? head.toString("latin1").slice(1) === "PNG" : head[0] === 255 && head[1] === 216)) throw bad(`Slide ${n} didn't arrive whole`, 500); o.got.add(n); return { ok: true };
}
function finish(key) {
  const o = going.get(key); if (!o) throw bad("This export was stopped", 404); if (o.got.size !== o.count) throw bad("Some slides are missing", 409);
  for (let v = version(o.dir, o.base); ; v++) {
    const name = `${o.base} v${two(v)}`, to = path.join(o.dir, name); try { fs.mkdirSync(to); } catch (e) { if (e.code === "EEXIST") continue; throw e; }   // nunca grava por cima
    const files = []; let size = 0; for (const f of fs.readdirSync(o.tmp).sort()) { const file = `${name} - ${f}`; fs.renameSync(path.join(o.tmp, f), path.join(to, file)); files.push(file); size += fs.statSync(path.join(to, file)).size; }
    away(o.tmp); going.delete(key); done.set(key, path.join(to, files[0])); return { key, name, folder: shown(to), files, size, path: to };
  }
}
function drop(key) { const o = going.get(key); if (o) { away(o.tmp); going.delete(key); } return { ok: true }; }

/* ── Janela escondida ── desenha sem usar a janela do app: para os comandos do Claude */
const sheets = new Map();
function browser() { const root = path.join(TOOLS, "cache", "hyperframes", "chrome", "chrome-headless-shell"); try { for (const v of fs.readdirSync(root).sort().reverse()) { const f = path.join(root, v, "chrome-headless-shell-mac-arm64", "chrome-headless-shell"); if (fs.existsSync(f)) return f; } } catch { /* não instalado */ } return path.join(TOOLS, "lujan", "mac", "oculto.sh"); }
async function paint(id, { slides, width = 1080, type = "jpg", sheet = false, files = true } = {}) {
  read(id); const key = crypto.randomUUID(), dir = path.join(os.tmpdir(), "lujan-carrossel-" + key.slice(0, 8)), profile = path.join(dir, "perfil"); fs.mkdirSync(profile, { recursive: true }); let proc, late;
  try {
    return await new Promise((ok, no) => {
      sheets.set(key, { id, opts: { slides, width: Math.max(120, Math.min(2160, width)), type: type === "png" ? "png" : "jpg", sheet, files }, dir, ok, no, got: [] }); late = setTimeout(() => no(bad("The slides took too long to draw", 500)), 150000);
      proc = spawn(browser(), ["--headless", "--disable-gpu", "--no-first-run", "--mute-audio", "--hide-scrollbars", "--disable-background-networking", "--remote-debugging-port=0", `--user-data-dir=${profile}`, `http://localhost:${process.env.PORT || 4750}/lujan/carrosseis-folha.html?job=${key}`], { stdio: "ignore" });
      proc.on("error", (e) => no(bad("The hidden window didn't open: " + e.message, 500))); proc.on("exit", () => setTimeout(() => no(bad("The hidden window closed too soon", 500)), 300));
    });
  } finally { clearTimeout(late); sheets.delete(key); if (proc && proc.exitCode === null) { proc.kill("SIGTERM"); setTimeout(() => { if (proc.exitCode === null) proc.kill("SIGKILL"); }, 2000).unref(); } setTimeout(() => away(profile), 2500).unref(); }
}
/** Desenha tudo escondido e entrega como uma exportação de verdade. */
async function deliver(id, type) { const got = await paint(id, { width: 1080, type }), o = begin({ id, type, count: got.files.length }), g = going.get(o.key); try { got.files.forEach((f, i) => { fs.copyFileSync(f, path.join(g.tmp, `${two(i + 1)}.${g.ext}`)); g.got.add(i + 1); }); return { ...finish(o.key), problems: got.problems }; } catch (e) { drop(o.key); throw e; } finally { away(path.dirname(got.files[0])); } }

/* ── Trabalhos demorados ── um por vez, na mesma fila do resto do app */
const jobs = new Map(); let line = Promise.resolve();
function job(key, work) {
  const now = jobs.get(key); if (now && !now.done) return key; const j = { f: 0, done: false, error: "", result: null }; jobs.set(key, j);
  const go = () => Promise.resolve().then(() => work(j)).then((r) => { j.result = r ?? null; j.f = 1; }, (e) => { console.error("carrosséis:", e.message); j.error = e.message || "It didn't work"; }).finally(() => { j.done = true; });
  if (T.job) T.job("carrosseis:" + key, go); else line = line.then(go); return key;
}
const steps = (cmd, args, onLine) => new Promise((ok) => { const p = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"] }); let rest = "", err = ""; p.stdout.on("data", (d) => { rest += d; const l = rest.split("\n"); rest = l.pop(); l.forEach((x) => onLine?.(x)); }); p.stderr.on("data", (d) => (err = (err + d).slice(-2000))); p.on("error", (e) => ok({ code: -1, err: e.message })); p.on("close", (code) => { if (rest) onLine?.(rest); ok({ code, err }); }); });

const TYPES = { ".jpg": "image/jpeg", ".png": "image/png" }; let swept = false;
async function route(req, res, p, q) {
  const get = req.method === "GET", at = p.slice(API.length), send = (o) => T.json(res, 200, o), raw = !get && !/json/.test(req.headers["content-type"] || ""), b = get || raw ? {} : await T.body(req);
  if (get && at.startsWith("/img/")) {
    const [, , id, file] = at.split("/"), f = await imageFile(id, decodeURIComponent(file || ""), +q.get("w") || 0); if (!f || !TYPES[path.extname(f)]) throw bad("This picture isn't here any more", 404); if (res.destroyed) return;
    res.writeHead(200, { "Content-Type": TYPES[path.extname(f)], "Content-Length": fs.statSync(f).size, "Cache-Control": "max-age=31536000, immutable" }); fs.createReadStream(f).on("error", () => res.destroy()).pipe(res); return;
  }
  if (!at) {
    if (get) { if (!swept) { swept = true; setTimeout(tidy, 5000).unref(); } return send({ list: list() }); }
    if (b.action === "new") return send(create(b)); if (b.action === "idea") return send(await fromIdea(b)); if (b.action === "duplicate") return send(duplicate(b.id)); if (b.action === "remove") return send(await remove(b.id)); if (b.action === "change") return send(await change(b.id, b.ops)); throw bad("What should happen?");
  }
  if (at === "/doc") return send(get ? read(q.get("id")) : save(b));
  if (at === "/imagem" && !get) return send(raw ? await receive(req, q.get("id"), q.get("name")) : await picture(b.id, b));
  if (at === "/videos" && get) return send({ videos: videos() });
  if (at === "/falas" && get) return send(speech(q.get("id")));
  if (at === "/quadros" && !get) return send({ frames: await goodFrames(b.src, (b.spans || []).slice(0, 40).map((s) => [+s[0] || 0, +s[1] || 0])) });
  if (at === "/rascunho" && !get) { const s = speech(b.project); if (!s.sentences.length) throw Object.assign(bad(s.listen.length ? "This video hasn't been heard yet" : "No speech was found in this video", 409), { listen: s.listen }); return send({ job: job("rascunho:" + b.project, (j) => draft(b.project, b, j)) }); }
  if (at === "/estilos") return send(get ? { styles: styles() } : b.remove ? dropStyle(b.remove) : saveStyle(b.style));
  if (at === "/ler" && !get) { const ids = (b.ids || []).filter((x) => /^[0-9a-f]{12}$/.test(x)).slice(0, C.MAX); if (!ids.length) throw bad("Choose at least one picture"); return send({ job: job("visual:" + ids.join(), (j) => readLook(ids, b.name, j)) }); }
  if (at === "/tarefa" && get) { const j = jobs.get(q.get("id") || ""); if (!j) throw bad("no such job", 404); return send(j); }
  if (at === "/exportar") { if (get) { const { name, folder } = plan(q.get("id")); return send({ name, folder }); } return send(b.hidden ? await deliver(b.id, b.type) : begin(b)); }
  if (at === "/exportar/foto" && !get) return send(await put(req, q.get("key"), +q.get("n")));
  if (at === "/exportar/fim" && !get) return send(finish(b.key)); if (at === "/exportar/sair" && !get) return send(drop(b.key));
  if (at === "/mostrar" && !get) { const f = done.get(b.key); if (!f || !fs.existsSync(f)) throw bad("The files were moved", 404); spawn("/usr/bin/open", ["-R", f], { stdio: "ignore" }).on("error", () => {}); return send({ ok: true }); }
  if (at === "/desenhar" && !get) return send(await paint(b.id, b));
  if (at.startsWith("/folha")) {   // conversa com a janela escondida
    const s = sheets.get(q.get("job")); if (!s) throw bad("no such sheet", 404);
    if (get) return send({ doc: read(s.id), styles: Object.fromEntries(styles().map((x) => [x.id, x])), ...s.opts });
    if (at === "/folha/foto") { const f = path.join(s.dir, `${q.get("n") === "folha" ? "folha" : two(+q.get("n"))}.${q.get("n") === "folha" ? "jpg" : s.opts.type}`); await pipeline(req, fs.createWriteStream(f)); if (q.get("n") === "folha") s.sheet = f; else s.got.push(f); return send({ ok: true }); }
    if (at === "/folha/fim") { send({ ok: true }); if (b.error) s.no(bad(b.error, 500)); else s.ok({ files: s.got.sort(), sheet: s.sheet || null, problems: b.problems || [], slides: b.slides || [] }); return; }
  }
  throw bad("not found", 404);
}
/** Devolve true quando o pedido era desta área. */
async function handle(req, res, p, url, tools) {
  if (p !== API && !p.startsWith(API + "/")) return false; T = tools;
  try { await route(req, res, p, url.searchParams); } catch (e) { if (!(e.code >= 400 && e.code < 600)) console.error("carrosséis:", e); if (!res.headersSent) T.json(res, e.code >= 400 && e.code < 600 ? e.code : 500, { error: e.message, ...(e.listen ? { listen: e.listen } : {}) }); else res.destroy(); }
  return true;
}
module.exports = { handle };
