/* Lujan Resolve: a parte do servidor que é nossa.
   1. /lib/…  mostra a biblioteca de referências (que roda em 127.0.0.1:4747) dentro do app.
   2. /api/lujan/usar  copia um item da biblioteca marcado como "posso usar" para o vídeo aberto.
   3. /api/lujan/pronto  guarda o vídeo exportado na pasta dele em Documentos/Claude, com o próximo número de versão.
   4. receive, /api/lujan/trazer e /converter  recebem os arquivos que a pessoa solta no app.
   O servidor do editor já recusa pedidos que não venham deste Mac antes de chegar aqui. */
"use strict";
const http = require("http");
const fs = require("fs");
const os = require("os");
const crypto = require("crypto");
const path = require("path");
const { spawn } = require("child_process");
const { pipeline } = require("stream/promises");
const { MEDIA_DIR, LIBRARY_DIR, ANALYSIS_DIR, EXPORTS_DIR, DATA_DIR } = require("../paths");
const { maybeFaststart } = require("../import-url");

const LIB = { host: "127.0.0.1", port: Number(process.env.LUJAN_BIBLIOTECA) || 4747 };
const LIB_FILES = path.join(os.homedir(), "Documents", "Claude", "Reference Library", "files");
const LIB_START = path.join(os.homedir(), ".edicao", "biblioteca", "servir.sh");
const LIB_HOST = `localhost:${LIB.port}`;
let child = null, starting = null;

function ping() {
  return new Promise((ok) => {
    const r = http.get({ ...LIB, path: "/api/health", headers: { Host: LIB_HOST }, timeout: 1500 }, (res) => {
      let s = ""; res.on("data", (c) => (s += c)); res.on("end", () => ok(s.includes("reference-library")));
    });
    r.on("error", () => ok(false)); r.on("timeout", () => { r.destroy(); ok(false); });
  });
}
/** A biblioteca responde? Se não, liga (só uma vez por vez) e espera até 20 s. */
function ensureLibrary() {
  if (starting) return starting;
  starting = (async () => {
    if (await ping()) return true;
    if (!fs.existsSync(LIB_START)) return false;
    if (!child || child.exitCode !== null) {
      child = spawn("/bin/zsh", [LIB_START], { stdio: "ignore", env: { ...process.env, PORTA: String(LIB.port) } });
      child.on("error", () => { child = null; });
    }
    for (let i = 0; i < 40; i++) { await new Promise((r) => setTimeout(r, 500)); if (await ping()) return true; }
    return false;
  })().finally(() => { starting = null; });
  return starting;
}
/** Desliga só a biblioteca que este servidor ligou. */
function stop() { if (child && child.exitCode === null) child.kill("SIGTERM"); child = null; }

function json(res, code, o) { res.writeHead(code, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }); res.end(JSON.stringify(o)); }

function forward(req, res, url) {
  const headers = {};
  for (const k of ["accept", "content-type", "content-length", "range", "x-library"]) if (req.headers[k]) headers[k] = req.headers[k];
  headers.host = LIB_HOST;
  if (req.headers.origin) headers.origin = `http://${LIB_HOST}`;   // a origem já foi conferida pelo editor
  const up = http.request({ ...LIB, method: req.method, path: url.pathname.slice(4) + url.search, headers }, (r) => {
    const h = { ...r.headers }; delete h.connection; delete h["transfer-encoding"];
    // a página da biblioteca só pode aparecer dentro do próprio app
    if (h["content-security-policy"]) h["content-security-policy"] = h["content-security-policy"].replace("frame-ancestors 'none'", "frame-ancestors 'self'");
    if (res.destroyed) { r.destroy(); return; }
    res.writeHead(r.statusCode, h); r.pipe(res);
  });
  up.on("error", () => { if (!res.headersSent) json(res, 502, { error: "library" }); else res.destroy(); });
  res.on("error", () => up.destroy()); res.on("close", () => up.destroy());
  req.pipe(up);
}
function item(id) {
  return new Promise((ok, no) => {
    http.get({ ...LIB, path: `/api/item/${id}`, headers: { Host: LIB_HOST } }, (r) => {
      let s = ""; r.on("data", (c) => (s += c)); r.on("end", () => { try { r.statusCode === 200 ? ok(JSON.parse(s)) : no(new Error("not found")); } catch (e) { no(e); } });
    }).on("error", no);
  });
}
const same = (a, b) => { try { return fs.statSync(a).size === fs.statSync(b).size; } catch { return false; } };

/** Copia (sem gastar espaço no disco: clone do APFS) a referência para media/Referências. */
async function use(id) {
  if (!/^[0-9a-f]{12}$/.test(id || "")) throw Object.assign(new Error("no such item"), { code: 400 });
  const m = await item(id);
  if (!m.usable) throw Object.assign(new Error("This one is only inspiration. Change it in References first if you have the right to use it."), { code: 403 });
  if (!m.file) throw Object.assign(new Error("This item has no file"), { code: 400 });
  const from = path.join(LIB_FILES, path.basename(m.file));
  const dir = path.join(MEDIA_DIR, "References"); fs.mkdirSync(dir, { recursive: true });
  const ext = path.extname(m.file), base = path.basename(m.file, ext).normalize("NFC").replace(/[^\p{L}\p{N}.\- ()]+/gu, "_").slice(0, 100) || id;
  let name = base + ext, k = 2;
  while (fs.existsSync(path.join(dir, name)) && !same(path.join(dir, name), from)) name = `${base} ${k++}${ext}`;
  const to = path.join(dir, name);
  if (!fs.existsSync(to)) fs.copyFileSync(from, to, fs.constants.COPYFILE_FICLONE);
  return { name, kind: m.kind === "sound" ? "audio" : m.kind, src: "/media/" + ["References", name].map(encodeURIComponent).join("/"), title: m.title, source: m.source || "", reference: id };
}

/* Tira de miniaturas: um quadro por segundo do arquivo inteiro, numa imagem só (25 por linha, 96 px de altura).
   Um ffmpeg por vez, lendo apenas os quadros-chave, e o resultado fica guardado. A conta de passo e de
   quantidade é a mesma em app.js (lujanFilm). */
const STRIPS = path.join(ANALYSIS_DIR, "tiras"), making = new Map(); let line = Promise.resolve();
const run = (cmd, args) => new Promise((ok) => { const p = spawn(cmd, args, { stdio: ["ignore", "pipe", "ignore"] }); let s = ""; p.stdout.on("data", (d) => (s += d)); p.on("error", () => ok({ code: -1, s })); p.on("close", (code) => ok({ code, s })); });
function localFile(src) {
  const [root, rel] = src.startsWith("/media/") ? [MEDIA_DIR, src.slice(7)] : src.startsWith("/library/") ? [LIBRARY_DIR, src.slice(9)] : [];
  if (!root) return null;
  let f; try { f = path.resolve(root, decodeURIComponent(rel)); } catch { return null; }
  return f.startsWith(root + path.sep) && fs.existsSync(f) ? f : null;
}
async function strip(src) {
  const file = localFile(src); if (!file) return null;
  const st = fs.statSync(file), key = crypto.createHash("sha1").update(`${file}|${st.size}|${st.mtimeMs}|2`).digest("hex").slice(0, 20), out = path.join(STRIPS, key + ".jpg");
  if (fs.existsSync(out)) { const now = new Date(); fs.utimes(out, now, now, () => {}); return out; }
  if (!making.has(key)) making.set(key, (line = line.then(async () => {
    fs.mkdirSync(STRIPS, { recursive: true });
    const tmp = path.join(STRIPS, key + ".parte.jpg"), still = /\.(jpe?g|png|webp|gif|avif|bmp|tiff?|heic)$/i.test(file);
    let args;
    if (still) args = ["-i", file, "-frames:v", "1", "-vf", "scale=-2:192"];
    else {
      const d = parseFloat((await run("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file])).s) || 1, step = Math.max(1, Math.ceil(d / 300)), n = Math.floor(d / step) + 1;
      args = [...(d > 30 ? ["-skip_frame", "nokey"] : ["-hwaccel", "auto"]), "-i", file, "-an", "-vf", `fps=1/${step}:round=down,scale=-2:96,tpad=stop_mode=clone:stop=-1,tile=25x${Math.ceil(n / 25)}`, "-frames:v", "1"];   // o último quadro vale até o fim do arquivo
    }
    const r = await run("ffmpeg", ["-y", "-v", "error", ...args, "-q:v", "5", "-update", "1", tmp]);
    if (r.code !== 0 || !fs.existsSync(tmp)) return null;
    fs.renameSync(tmp, out); return out;
  }).catch(() => null)));
  const done = await making.get(key); making.delete(key); return done;
}

/* Som de um vídeo num arquivo separado e leve. O editor lia o vídeo inteiro (centenas de MB) só para chegar no som;
   assim lê uns 10 MB por minuto. A amostra 0 é o instante 0 do vídeo, então o encaixe não muda. */
const SOUNDS = path.join(ANALYSIS_DIR, "sons");
async function sound(src) {
  const file = localFile(src); if (!file) return null;
  const st = fs.statSync(file), key = crypto.createHash("sha1").update(`${file}|${st.size}|${st.mtimeMs}`).digest("hex").slice(0, 20), out = path.join(SOUNDS, key + ".flac");
  if (fs.existsSync(out)) { const now = new Date(); fs.utimes(out, now, now, () => {}); return out; }
  if (!making.has(out)) making.set(out, (async () => {
    if (!(await run("ffprobe", ["-v", "error", "-select_streams", "a:0", "-show_entries", "stream=codec_type", "-of", "csv=p=0", file])).s.includes("audio")) return "";
    fs.mkdirSync(SOUNDS, { recursive: true }); const tmp = path.join(SOUNDS, key + ".parte.flac");
    const r = await run("ffmpeg", ["-y", "-v", "error", "-i", file, "-map", "0:a:0", "-vn", "-af", "aresample=48000:async=1:first_pts=0", "-sample_fmt", "s16", "-c:a", "flac", "-compression_level", "2", tmp]);
    if (r.code !== 0 || !fs.existsSync(tmp)) return null;
    fs.renameSync(tmp, out); return out;
  })().catch(() => null).finally(() => making.delete(out)));
  return making.get(out);
}
/* Miniaturas e sons separados são só atalhos: os que ninguém usa há 30 dias saem, e voltam a ser feitos se precisar. */
function tidy() {
  try { for (const f of fs.readdirSync(COMING)) { const p = path.join(COMING, f); if (Date.now() - fs.statSync(p).mtimeMs > 864e5) fs.unlinkSync(p); } } catch { /* nada pela metade */ }
  const out = EXPORTS_DIR;   // exportação interrompida: o arquivo pela metade e a pasta de trabalho
  try { for (const f of fs.readdirSync(out)) { if (!/ \w{6,10}\.part\.\w+$|^fablecut-\w{6}$/.test(f)) continue; const p = path.join(out, f); if (Date.now() - fs.statSync(p).mtimeMs > 864e5) fs.rmSync(p, { recursive: true, force: true }); } } catch { /* nada interrompido */ }
  for (const dir of [STRIPS, SOUNDS]) try { for (const f of fs.readdirSync(dir)) { const p = path.join(dir, f); if (Date.now() - fs.statSync(p).mtimeMs > 30 * 864e5) fs.unlinkSync(p); } } catch { /* pasta ainda não existe */ }
}

/* Vídeo pronto. pastas.json liga cada projeto à sua pasta (o nome da pasta não muda se o projeto mudar de nome). */
const READY = path.join(os.homedir(), "Documents", "Claude"), FOLDERS = path.join(DATA_DIR, "pastas.json"), delivered = new Map();
const clean = (s) => String(s || "").normalize("NFC").replace(/[/\\:*?"<>|\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").replace(/^[.\s]+|[.\s]+$/g, "").slice(0, 100);
const folders = () => { try { return JSON.parse(fs.readFileSync(FOLDERS, "utf8")); } catch { return {}; } };
const folderOf = (id, project) => clean(folders()[id]) || clean(project) || "Video";
const shown = (dir) => path.relative(os.homedir(), dir).split(path.sep).join(" › ");
function next(id, project) {
  const dir = path.join(READY, folderOf(id, project)); let n = 0;
  try { for (const f of fs.readdirSync(dir)) { const m = /\bv(\d{1,3})\b[^/]*\.(mp4|mov|mkv|webm)$/i.exec(f); if (m) n = Math.max(n, +m[1]); } } catch { /* a pasta nasce com a primeira exportação */ }
  return { name: `${clean(project) || "Video"} v${String(n + 1).padStart(2, "0")}`, folder: shown(dir) };
}
function ready({ src, name, id, project }) {
  const file = path.basename(decodeURIComponent(String(src || ""))), from = path.join(EXPORTS_DIR, file);
  if (!file || !fs.existsSync(from)) throw Object.assign(new Error("That export is not on this Mac any more"), { code: 404 });
  const ext = path.extname(file), base = clean(name) || next(id, project).name; let to = from, saved = true;
  try {
    const folder = folderOf(id, project), dir = path.join(READY, folder); fs.mkdirSync(dir, { recursive: true });
    to = path.join(dir, base + ext); for (let k = 2; fs.existsSync(to); k++) to = path.join(dir, `${base} (${k})${ext}`);
    try { fs.renameSync(from, to); } catch (e) { if (e.code !== "EXDEV") throw e; fs.copyFileSync(from, to, fs.constants.COPYFILE_EXCL); fs.unlinkSync(from); }
    const all = folders(); if (id && all[id] !== folder) { all[id] = folder; fs.writeFileSync(FOLDERS + ".parte", JSON.stringify(all, null, 2)); fs.renameSync(FOLDERS + ".parte", FOLDERS); }
  } catch { to = from; saved = false; }   // sem acesso a Documentos: o vídeo continua em exports/
  const key = crypto.randomUUID(); delivered.set(key, to);
  return { key, file: path.basename(to), folder: shown(path.dirname(to)), size: fs.statSync(to).size, saved, path: to };
}
async function body(req) { const all = []; let n = 0; for await (const c of req) { n += c.length; if (n > 1e6) throw Object.assign(new Error("too big"), { code: 413 }); all.push(c); } return JSON.parse(Buffer.concat(all).toString("utf8") || "{}"); }

/* ── Estilos: a "receita" de edição de cada vídeo de referência ──
   ler_referencia.py mede o vídeo (legendas, imagens que aparecem, ritmo, transições) e grava styles/<id>.json.
   Nenhuma imagem da referência entra no vídeo do Kevin: só as medidas. */
const STYLES = path.join(DATA_DIR, "styles"), TOOLS = path.join(os.homedir(), ".edicao"), OWN = path.join(__dirname, "estilos"), jobs = new Map(); let working = Promise.resolve();
const bad = (m, code = 400) => Object.assign(new Error(m), { code });
const readJSON = (f) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return null; } };
const saveJSON = (f, o) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f + ".parte", JSON.stringify(o, null, 1)); fs.renameSync(f + ".parte", f); };
function styles() {   // as que vêm com o app e as lidas ou guardadas por ele; a dele vale mais
  const all = new Map();
  for (const dir of [OWN, STYLES]) try { for (const f of fs.readdirSync(dir)) if (/^[a-z0-9_-]{1,40}\.json$/.test(f)) { const o = readJSON(path.join(dir, f)); if (o && o.captions && o.pictures) all.set(f.slice(0, -5), { ...o, id: f.slice(0, -5) }); } } catch { /* pasta ainda não existe */ }
  return [...all.values()];
}
/** Um trabalho demorado por vez (o Mac tem pouca memória); a página pergunta como vai em /tarefa. */
function job(key, work) {
  const now = jobs.get(key); if (now && !now.done) return key;
  const j = { f: 0, done: false, error: "", result: null }; jobs.set(key, j);
  working = working.then(() => work(j)).then((r) => { j.result = r ?? null; j.f = 1; }, (e) => { j.error = e.message || "It didn't work"; }).finally(() => { j.done = true; });
  return key;
}
const steps = (cmd, args, onLine) => new Promise((ok) => {
  const p = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"] }); let rest = "", err = "";
  p.stdout.on("data", (d) => { rest += d; const l = rest.split("\n"); rest = l.pop(); l.forEach((x) => onLine?.(x)); }); p.stderr.on("data", (d) => (err = (err + d).slice(-2000)));
  p.on("error", (e) => ok({ code: -1, err: e.message })); p.on("close", (code) => { if (rest) onLine?.(rest); ok({ code, err }); });
});
function fetchVideo(id, to) {   // pela própria biblioteca, que já tem acesso à pasta dela
  return new Promise((ok, no) => http.get({ ...LIB, path: `/media/${id}/play`, headers: { Host: LIB_HOST } }, (r) => {
    if (r.statusCode !== 200) { r.resume(); no(new Error("The library didn't send this video")); return; }
    const w = fs.createWriteStream(to); r.pipe(w); w.on("finish", ok); w.on("error", no); r.on("error", no);
  }).on("error", no));
}
async function readStyle(id, j) {
  if (!(await ensureLibrary())) throw new Error("The reference library didn't answer");
  const m = await item(id); if (m.kind !== "video") throw new Error("Only videos have an editing style to read");
  if (m.status !== "done") throw new Error("The library is still preparing this video. Try again in a minute.");
  const dir = path.join(ANALYSIS_DIR, "leituras"), v = path.join(dir, id + ".mp4"), it = path.join(dir, id + ".item.json"), out = path.join(dir, id + ".json"); fs.mkdirSync(dir, { recursive: true });
  try {
    await fetchVideo(id, v); fs.writeFileSync(it, JSON.stringify(m)); j.f = .04;
    const r = await steps("python", [path.join(TOOLS, "scripts", "ler_referencia.py"), v, out, "--item", it], (l) => { const f = parseFloat(l); if (f >= 0 && f <= 1) j.f = Math.max(j.f, Math.min(.98, f)); });
    const o = r.code === 0 && readJSON(out); if (!o) { console.error("ler_referencia:", r.err); throw new Error("This video couldn't be read"); }
    o.name = m.title; o.ref = id; o.read = new Date().toISOString(); saveJSON(path.join(STYLES, id + ".json"), o); return { ...o, id };
  } finally { for (const f of [v, it, out]) fs.rmSync(f, { force: true }); }
}
function saveStyle(o) {
  if (!o || typeof o !== "object" || !o.captions || !o.pictures || !o.pace) throw bad("That isn't a style");
  const id = /^[a-z0-9_-]{1,40}$/.test(o.id || "") ? o.id : "my-" + crypto.randomBytes(4).toString("hex");
  const style = { ...o, id, name: clean(o.name) || "My style" }; saveJSON(path.join(STYLES, id + ".json"), style); return style;
}
function dropStyle(id) {   // sai da lista, mas fica guardado em styles/removed
  if (!/^[a-z0-9_-]{1,40}$/.test(id || "")) throw bad("No such style"); const f = path.join(STYLES, id + ".json"); if (!fs.existsSync(f)) throw bad("This style comes with the app", 403);
  fs.mkdirSync(path.join(STYLES, "removed"), { recursive: true }); fs.renameSync(f, path.join(STYLES, "removed", `${id} ${Date.now()}.json`)); return { ok: true };
}
/** Onde está o rosto nos instantes pedidos (segundos do arquivo). O que já foi visto fica guardado. */
async function faces(src, times) {
  const file = localFile(src); if (!file) throw bad("no file", 404);
  const st = fs.statSync(file), f = path.join(ANALYSIS_DIR, "rostos", crypto.createHash("sha1").update(`${file}|${st.size}|${st.mtimeMs}`).digest("hex").slice(0, 20) + ".json"), known = readJSON(f) || {};
  const ask = [...new Set((Array.isArray(times) ? times : []).filter((t) => t >= 0 && t < 86400).map((t) => (Math.round(t * 2) / 2).toFixed(1)))].slice(0, 400), missing = ask.filter((t) => !(t in known));
  if (missing.length) {
    const r = await run(path.join(TOOLS, "bin", "rostos_em"), [file, missing.join(",")]); if (r.code !== 0) throw bad("The face finder didn't run", 500);
    for (const t of missing) known[t] = null; for (const l of r.s.split("\n")) { try { const [t, ...b] = JSON.parse(l); known[t.toFixed(1)] = b; } catch { /* linha vazia */ } }
    saveJSON(f, known);
  }
  return Object.fromEntries(ask.map((t) => [t, known[t]]));
}
/** Onde está o assunto de cada imagem (rosto, pessoa, objeto). O que já foi visto fica guardado. */
async function subjects(srcs) {
  const out = {}, ask = []; for (const src of [...new Set(Array.isArray(srcs) ? srcs : [])].slice(0, 200)) { const file = localFile(String(src)); if (!file || !/\.(jpe?g|png|webp|heic|tiff?|gif|avif)$/i.test(file)) continue; const st = fs.statSync(file), f = path.join(ANALYSIS_DIR, "foco", crypto.createHash("sha1").update(`${file}|${st.size}|${st.mtimeMs}`).digest("hex").slice(0, 20) + ".json"), known = readJSON(f); if (known && (known.scene || known.kind === "none")) out[src] = known; else ask.push({ src, file, f }); }
  for (let i = 0; i < ask.length; i += 20) {
    const part = ask.slice(i, i + 20), r = await run(path.join(TOOLS, "bin", "foco"), part.map((a) => a.file)); if (r.code !== 0) throw bad("The subject finder didn't run", 500);
    const got = JSON.parse(r.s); for (const a of part) { out[a.src] = got[a.file] || { kind: "none" }; saveJSON(a.f, out[a.src]); }
  }
  return out;
}
/** Classe de cada palavra falada (substantivo, nome próprio, lugar…), com o dicionário do próprio macOS. */
function kinds(words, lang) {
  const list = (Array.isArray(words) ? words : []).slice(0, 20000).map((w) => String(w).slice(0, 80)); if (!list.length) return Promise.resolve([]);
  return new Promise((ok, no) => {
    const c = spawn(path.join(TOOLS, "bin", "nomes"), [], { stdio: ["pipe", "pipe", "ignore"] }); let s = ""; const late = setTimeout(() => c.kill(), 20000);
    c.on("error", () => { clearTimeout(late); no(bad("The word finder didn't run", 500)); }); c.stdout.on("data", (d) => { s += d; }); c.stdin.on("error", () => {});
    c.on("close", () => { clearTimeout(late); try { ok(JSON.parse(s)); } catch { no(bad("The word finder didn't run", 500)); } }); c.stdin.end(JSON.stringify({ words: list, lang: /^[a-z]{2}$/.test(lang || "") ? lang : null }));
  });
}
/** Nomes que a pessoa ensinou a escrever (o dela, o da marca…). */
const PREFS = path.join(DATA_DIR, "ajustes.json"), names = () => { const l = readJSON(PREFS)?.names; return Array.isArray(l) ? l.filter((x) => typeof x === "string") : []; };
function saveNames(list) {
  if (!Array.isArray(list)) throw bad("That isn't a list of names"); const clear = [...new Set(list.map((x) => String(x).normalize("NFC").replace(/\s+/g, " ").trim().slice(0, 60)).filter(Boolean))].slice(0, 60);
  saveJSON(PREFS, { ...(readJSON(PREFS) || {}), names: clear }); return clear;
}
/** Fala em texto, com o tempo de cada palavra, só neste Mac. */
async function listen(src, language, j) {
  const file = localFile(src); if (!file) throw bad("The file is missing", 404);
  const dir = path.join(ANALYSIS_DIR, "escuta", crypto.randomBytes(5).toString("hex")); fs.mkdirSync(dir, { recursive: true });
  const secs = parseFloat((await run("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file])).s) || 60, t0 = Date.now(), beat = setInterval(() => { j.f = .95 * (1 - Math.exp(-(Date.now() - t0) / 1000 / (6 + secs / 6))); }, 400);
  try {
    const r = await steps("python", [path.join(TOOLS, "scripts", "transcrever.py"), dir, file, "--idioma", /^[a-z]{2}$/.test(language || "") ? language : "auto", ...(names().length ? ["--termos", names().join(", ")] : [])]);
    const o = r.code === 0 && fs.readdirSync(dir).filter((x) => x.endsWith(".palavras.json")).map((x) => readJSON(path.join(dir, x)))[0]; if (!o) { console.error("transcrever:", r.err); throw new Error("The speech couldn't be read"); }
    const words = []; for (const w of o.palavras) { const t = String(w.t); if (words.length && !/^\s/.test(t) && !/^[^\p{L}\p{N}]*$/u.test(words[words.length - 1][0])) { words[words.length - 1][0] += t.trim(); words[words.length - 1][2] = w.fim; } else if (t.trim()) words.push([t.trim(), w.ini, w.fim]); }
    return { src, model: "whisper-large-v3-turbo", language: o.idioma, duration: o.duracao, words };
  } finally { clearInterval(beat); fs.rmSync(dir, { recursive: true, force: true }); }
}

/* ── Arquivos que chegam: gravação da câmera, foto do celular, som ──
   Vão direto para o disco, sem passar pela memória: um clipe em 4K passa fácil de 1 GB.
   No app do Mac a cópia é um clone do APFS: sai na hora e não ocupa espaço de novo. */
const COMING = path.join(ANALYSIS_DIR, "chegando"), PHOTO = /\.(hei[cf]|tiff?)$/i;
const KNOWN = /\.(mp4|mov|webm|mkv|m4v|avi|mpe?g|mts|m2ts|mxf|3gp|mp3|wav|m4a|aac|ogg|flac|wma|aiff?|png|jpe?g|gif|webp|bmp|avif|svg|hei[cf]|tiff?)$/i;
const temp = () => { fs.mkdirSync(COMING, { recursive: true }); return path.join(COMING, crypto.randomUUID()); };
const srcOf = (f) => "/media/" + path.relative(MEDIA_DIR, f).split(path.sep).map(encodeURIComponent).join("/");
const why = (e) => e.code === "ENOSPC" ? bad("There is no room left on this Mac for it", 507) : e;
async function settle(tmp, name, ready) {
  name = path.basename(String(name || "")).normalize("NFC").replace(/[^\p{L}\p{N}_.\- ()\[\]]+/gu, "_").replace(/^[.\s]+/, "").slice(-120) || "file";
  if (PHOTO.test(name)) {   // o editor não abre HEIC: vira JPEG, com a cor e a posição da foto
    const jpg = tmp + ".jpg", r = await run("/usr/bin/sips", ["-s", "format", "jpeg", "-s", "formatOptions", "92", tmp, "--out", jpg]); fs.rmSync(tmp, { force: true });
    if (r.code !== 0 || !fs.existsSync(jpg)) throw bad("this photo couldn't be opened", 415);
    tmp = jpg; name = name.replace(PHOTO, ".jpg");
  }
  const ext = path.extname(name), base = path.basename(name, ext); let to = path.join(MEDIA_DIR, name);
  for (let i = 2; fs.existsSync(to); i++) to = path.join(MEDIA_DIR, `${base} ${i}${ext}`);
  fs.renameSync(tmp, to); if (!ready && fs.statSync(to).size < 2e8) await maybeFaststart(to);   // o que é maior toca pela cópia leve
  return { src: srcOf(to), name: path.basename(to) };
}
async function receive(req, name) {
  const tmp = temp();
  try { await pipeline(req, fs.createWriteStream(tmp)); return await settle(tmp, name); } catch (e) { fs.rmSync(tmp, { force: true }); throw why(e); }
}
async function bring(from) {
  const real = path.resolve(String(from || "")); if (!KNOWN.test(real)) throw bad("the editor doesn't know this type", 415);
  if (!(await fs.promises.stat(real)).isFile()) throw bad("this is a folder", 415);
  if (real.startsWith(MEDIA_DIR + path.sep) && !PHOTO.test(real)) return { src: srcOf(real), name: path.basename(real) };   // já está no app
  const tmp = temp();
  try { await fs.promises.copyFile(real, tmp, fs.constants.COPYFILE_FICLONE); return await settle(tmp, real); } catch (e) { fs.rmSync(tmp, { force: true }); throw why(e); }
}
/** Gravação que o editor não toca (ProRes, 10 bits 4:2:2, MTS…): vira H.264 de boa qualidade. O arquivo que chegou continua lá. */
async function convert(src, j) {
  const file = localFile(src); if (!file) throw bad("The file is missing", 404);
  let o = {}; try { o = JSON.parse((await run("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height,avg_frame_rate:format=duration", "-of", "json", file])).s); } catch { /* sem imagem */ }
  const v = o.streams?.[0]; if (!v?.width) throw new Error("There is no picture in it");
  const [a, b] = String(v.avg_frame_rate).split("/").map(Number), fps = Math.min(60, a / b || 30), secs = +o.format?.duration || 1, k = Math.min(1, 4096 / Math.max(v.width, v.height));
  const rate = Math.round(Math.min(9e7, Math.max(8e6, v.width * v.height * k * k * fps * .2))), tmp = temp() + ".mp4";
  const r = await steps("ffmpeg", ["-y", "-v", "error", "-nostdin", "-nostats", "-progress", "pipe:1", "-i", file, "-map", "0:v:0", "-map", "0:a:0?", ...(k < 1 ? ["-vf", "scale=4096:4096:force_original_aspect_ratio=decrease:force_divisible_by=2"] : []),
    "-fps_mode", "passthrough", "-pix_fmt", "yuv420p", "-c:v", "h264_videotoolbox", "-allow_sw", "1", "-profile:v", "high", "-b:v", String(rate), "-g", "15", "-c:a", "aac", "-b:a", "256k", "-movflags", "+faststart", tmp],
    (l) => { const t = /^out_time_us=(\d+)/.exec(l); if (t) j.f = Math.max(j.f, Math.min(.98, t[1] / 1e6 / secs)); });
  if (r.code !== 0) { fs.rmSync(tmp, { force: true }); console.error("converter:", r.err); throw new Error("This video couldn't be converted"); }
  return settle(tmp, path.basename(file, path.extname(file)) + ".mp4", true);
}

/* Research e Carousels têm as rotas em arquivos próprios, pesquisa-servidor.js e carrosseis-servidor.js:
   module.exports = { handle(req, res, p, url, tools) }, que devolve true quando o pedido era dela.
   tools.broadcast("research" | "carousels", texto) avisa as páginas abertas (chega lá como evento "lujan-research" ou "lujan-carousels"). */
const AREAS = ["pesquisa", "carrosseis"].map((a) => path.join(__dirname, a + "-servidor.js")).filter((f) => fs.existsSync(f)).flatMap((f) => { try { return [require(f)]; } catch (e) { console.error("área:", f, e); return []; } });
const SHARED = { json, body, bad, readJSON, saveJSON, item, ensureLibrary, clean, run, localFile, DATA_DIR, MEDIA_DIR };

/** Devolve true quando o pedido era nosso. */
async function handle(req, res, p, url, serveFile, broadcast) {
  if (p.startsWith("/api/lujan/")) for (const a of AREAS) if (await a.handle(req, res, p, url, { ...SHARED, serveFile, broadcast })) return true;
  if (p === "/api/lujan/quem") { json(res, 200, { app: "Lujan Resolve", pid: process.pid }); return true; }
  if (p === "/api/lujan/proximo" && req.method === "GET") { json(res, 200, next(url.searchParams.get("id") || "", url.searchParams.get("project") || "")); return true; }
  if (p === "/api/lujan/pasta" && req.method === "POST") {   // a versão em outro formato sai na mesma pasta do original
    try { const { from, to } = await body(req), all = folders(); if (typeof to === "string" && to && all[from] && !all[to]) { all[to] = all[from]; fs.writeFileSync(FOLDERS, JSON.stringify(all, null, 1)); } json(res, 200, { ok: true }); }
    catch (e) { json(res, 500, { error: e.message }); }
    return true;
  }
  if (p === "/api/lujan/pronto" && req.method === "POST") {
    try { json(res, 200, ready(await body(req))); } catch (e) { json(res, e.code >= 400 && e.code < 600 ? e.code : 500, { error: e.message }); }
    return true;
  }
  if (p === "/api/lujan/pronto" && req.method === "GET") {
    const f = delivered.get(url.searchParams.get("key")); if (!f) { json(res, 404, { error: "not found" }); return true; }
    serveFile(req, res, f); return true;
  }
  if (p === "/api/lujan/mostrar" && req.method === "POST") {
    try { const f = delivered.get((await body(req)).key); if (!f || !fs.existsSync(f)) throw new Error("The file was moved"); spawn("/usr/bin/open", ["-R", f], { stdio: "ignore" }).on("error", () => {}); json(res, 200, { ok: true }); }
    catch (e) { json(res, 404, { error: e.message }); }
    return true;
  }
  const mine = { "/api/lujan/estilos": 1, "/api/lujan/ler": 1, "/api/lujan/ouvir": 1, "/api/lujan/tarefa": 1, "/api/lujan/rostos": 1, "/api/lujan/nomes": 1, "/api/lujan/foco": 1, "/api/lujan/trazer": 1, "/api/lujan/converter": 1, "/api/lujan/grafia": 1 }[p];
  if (mine) {
    try {
      const b = req.method === "POST" ? await body(req) : null;
      if (p === "/api/lujan/estilos") json(res, 200, b ? (b.remove ? dropStyle(b.remove) : saveStyle(b.style)) : { styles: styles() });
      else if (p === "/api/lujan/grafia") json(res, 200, { names: b ? saveNames(b.names) : names() });
      else if (p === "/api/lujan/tarefa") { const j = jobs.get(url.searchParams.get("id") || ""); if (!j) throw bad("no such job", 404); json(res, 200, j); }
      else if (!b) throw bad("post it");
      else if (p === "/api/lujan/ler") { if (!/^[0-9a-f]{12}$/.test(b.id || "")) throw bad("no such item"); json(res, 200, { job: job("ler:" + b.id, (j) => readStyle(b.id, j)) }); }
      else if (p === "/api/lujan/ouvir") { if (!localFile(b.src || "")) throw bad("The file is missing", 404); json(res, 200, { job: job("ouvir:" + b.src, (j) => listen(b.src, b.language, j)) }); }
      else if (p === "/api/lujan/trazer") json(res, 200, await bring(b.path));
      else if (p === "/api/lujan/converter") { if (!localFile(b.src || "")) throw bad("The file is missing", 404); json(res, 200, { job: job("converter:" + b.src, (j) => convert(b.src, j)) }); }
      else if (p === "/api/lujan/foco") json(res, 200, { focus: await subjects(b.srcs) });
      else if (p === "/api/lujan/nomes") json(res, 200, { kinds: await kinds(b.words, b.lang) });
      else json(res, 200, { faces: await faces(b.src || "", b.times) });
    } catch (e) { json(res, e.code >= 400 && e.code < 600 ? e.code : 500, { error: e.message }); }
    return true;
  }
  if (p === "/lib") { res.writeHead(302, { Location: "/lib/" }); res.end(); return true; }
  if (p.startsWith("/lib/")) {
    if (!(await ping()) && !(await ensureLibrary())) { json(res, 503, { error: "library" }); return true; }
    forward(req, res, url); return true;
  }
  if (p === "/api/lujan/tira" && req.method === "GET") {
    const f = await strip(url.searchParams.get("src") || "");
    if (res.destroyed) return true;
    if (!f) { json(res, 404, { error: "no pictures" }); return true; }
    res.writeHead(200, { "Content-Type": "image/jpeg", "Cache-Control": "max-age=86400" }); fs.createReadStream(f).on("error", () => res.destroy()).pipe(res); return true;
  }
  if (p === "/api/lujan/som" && req.method === "GET") {
    const f = await sound(url.searchParams.get("src") || "");
    if (res.destroyed) return true;
    if (f === "") { json(res, 415, { error: "no sound" }); return true; }
    if (!f) { json(res, 404, { error: "no file" }); return true; }
    serveFile(req, res, f); return true;
  }
  if (p === "/api/lujan/usar" && req.method === "POST") {
    const chunks = []; for await (const c of req) { chunks.push(c); if (chunks.length > 64) break; }
    try { json(res, 200, await use(JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}").id)); }
    catch (e) { json(res, e.code >= 400 && e.code < 600 ? e.code : 500, { error: e.message }); }
    return true;
  }
  return false;
}
module.exports = { handle, ensureLibrary, stop, tidy, receive };
