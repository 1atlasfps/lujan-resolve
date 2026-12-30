#!/usr/bin/env node
/* As mãos do Claude dentro do Lujan Resolve: chama as ferramentas do editor (mcp-server.js) pela linha de comando.
   node lujan.js lista                         nomes das ferramentas
   node lujan.js <ferramenta> '<json>' [saida] chama uma (o prefixo fablecut_ é opcional); imagens vão para o arquivo saida
   node lujan.js <ferramenta> @args.json       os argumentos vêm de um arquivo
   node lujan.js novo "Nome" projeto.json      cria um vídeo no app com esse projeto e abre
   node lujan.js trocar projeto.json           troca o conteúdo do vídeo aberto por esse projeto (guarda uma versão antes)
   node lujan.js capa [segundos]               refaz a capa do vídeo aberto (tela inicial) com o quadro desse instante
   node lujan.js exportar ['{"nome":…,"onde":"auto|headless","preset":…,"de":8,"ate":12,"fps":30,"guardar":true}']
                                               exporta o vídeo aberto e guarda na pasta dele em Documentos/Claude com a próxima versão
   node lujan.js recados                       recados que o Kevin deixou na timeline (marcadores roxos)
   Research (ideias, roteiros e a semana; funciona também com o app fechado):
   node lujan.js ideias [estado] [formato] [--busca palavras]   lista (estados: new liked production posted discarded; formatos: reel classic carousel)
   node lujan.js ideia <id>                                    uma ideia inteira, com o plano dela
   node lujan.js ideia-nova @ideias.json                       uma ou várias: {"hook","name","topic","format","why","sure":{"level":"low|medium|high","because"},
                                                               "sources":[{"title","url","date","says","checked"}],"points":[],"shots":[{"what","camera","why"}],"cta","notes","refs":[ids da biblioteca]}
   node lujan.js ideia-mudar <id> '{"state":"liked"}'           muda só esses campos
   node lujan.js ideia-tirar <id>
   node lujan.js semana [2027-01-04]                           o que há para gravar, editar e postar
   node lujan.js plano '[{"date","kind":"film|edit|post","idea" ou "text","done"}]'   põe itens (com "id" muda; com "id" e "remove":true tira)
   node lujan.js seguidores [número|tirar] [data] [nota]       o que o Kevin contou, e a meta
   node lujan.js resultados                                    o que cada post trouxe, por mil visualizações
   Carousels (carrosséis; precisa do app aberto; <c> é o id, o nome ou "ultimo"):
   node lujan.js carrosseis                                    lista
   node lujan.js carrossel <c>                                 o que há em cada slide, com os ids e os recados do Kevin
   node lujan.js carrossel-do-video [vídeo|aberto] '{"count":8,"format":"4:5","style":"<id>","colors":"mine|reference"}'   rascunho a partir da fala
   node lujan.js carrossel-novo @c.json                        {"name","format","style","colors","slides":[{"role":"cover|cta","title":"com *destaque*","body","small",
                                                               "picture":{"path"} ou {"item": id da biblioteca} ou {"video": arquivo em media,"t": segundos},"note"}]}
   node lujan.js carrossel-da-ideia <id da ideia>              a ideia da Research vira carrossel
   node lujan.js carrossel-mudar <c> '[{"op":…}]'              op: add {at,content} | text {slide,part,text} | set {slide,item,props} | remove {slide,item} | move {slide,to} | duplicate {slide}
                                                               | picture {slide,item,picture} | look {slide,look} | tidy {slide} | note {slide,text} | style {style,colors} | format {format} | name {name}
   node lujan.js carrossel-ver <c> saida.jpg [slide]           desenha e aponta o que está ruim de ler, cortado ou em cima do rosto
   node lujan.js carrossel-exportar <c> [jpg|png]              imagens numeradas em Documentos/Claude/<nome>/, sempre versão nova
   node lujan.js carrossel-copiar <c> | carrossel-tirar <c>    tirar manda para o Lixo do Mac
   node lujan.js carrossel-recados                             o que o Kevin pediu nos slides
   node lujan.js carrossel-estilos [<id> | guardar @e.json | tirar <id>]
   node lujan.js carrossel-ler <id,id,…> "Nome"                lê o visual de imagens da biblioteca (na ordem dos slides) e guarda como estilo
   O resto precisa do app aberto (servidor em LUJAN_PORTA, padrão 4750). */
"use strict";
const { spawn } = require("child_process"), fs = require("fs"), path = require("path"), os = require("os");
const APP = path.join(__dirname, "..", "app"), PORT = process.env.LUJAN_PORTA || "4750", DATA = process.env.LUJAN_DADOS || path.join(os.homedir(), "Movies", "Lujan Resolve"), BASE = `http://127.0.0.1:${PORT}`;
const [cmd, arg, out] = process.argv.slice(2);
const api = async (m, p, body) => { const r = await fetch(BASE + p, { method: m, headers: body ? { "Content-Type": "application/json" } : {}, body: body && JSON.stringify(body) }); const t = await r.text(); if (!r.ok) throw new Error(`${p}: ${r.status} ${t.slice(0, 400)}`); return JSON.parse(t); };
async function mcp(calls) {
  const p = spawn(process.execPath, [path.join(APP, "mcp-server.js")], { env: { ...process.env, FABLECUT_DATA_DIR: DATA, FABLECUT_PORT: PORT, PORT }, stdio: ["pipe", "pipe", "inherit"] });
  let buf = "", id = 0; const wait = new Map();
  p.stdout.on("data", (d) => { buf += d; let i; while ((i = buf.indexOf("\n")) >= 0) { const l = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (!l) continue; let m; try { m = JSON.parse(l); } catch { continue; } if (wait.has(m.id)) { wait.get(m.id)(m); wait.delete(m.id); } } });
  const ask = (method, params) => new Promise((ok) => { const n = ++id; wait.set(n, ok); p.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: n, method, params }) + "\n"); });
  await ask("initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "claude-lujan", version: "1" } }); p.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) + "\n");
  const res = []; for (const [m, a] of calls) res.push(await ask(m, a)); p.kill(); return res;
}
/* Capa do vídeo na tela inicial: um quadro de verdade (sem t, o quadro a 15% do vídeo). */
async function cover(t) {
  const r = await fetch(BASE + "/api/project"), id = r.headers.get("x-fablecut-project"), p = await r.json(), end = Math.max(0, ...p.clips.map((c) => c.start + c.duration));
  const [q] = await mcp([["tools/call", { name: "fablecut_frame", arguments: { time: t ?? end * .15, width: 480 } }]]), img = (q.result?.content || []).find((c) => c.type === "image"); if (!img) return "sem quadro para a capa";
  const w = await fetch(`${BASE}/api/projects/thumb?id=${encodeURIComponent(id)}`, { method: "PUT", body: Buffer.from(img.data, "base64") }); return w.ok ? "capa refeita" : "a capa não foi aceita";
}
(async () => {
  if (!cmd || cmd === "ajuda") { console.log(fs.readFileSync(__filename, "utf8").split("*/")[0]); return; }
  if (cmd === "lista") { const [r] = await mcp([["tools/list", {}]]); for (const t of r.result.tools) console.log(t.name.replace("fablecut_", ""), "·", t.description.slice(0, 110)); return; }
  if (cmd === "novo") {
    const doc = JSON.parse(fs.readFileSync(out, "utf8")), r = await api("POST", "/api/projects", { action: "new", name: arg, width: doc.width, height: doc.height, fps: doc.fps, open: true });
    const cur = await api("GET", "/api/project"); await api("PUT", "/api/project", { ...cur, ...doc, name: arg, revision: (cur.revision || 0) + 1 }); console.log("aberto no app:", arg, r.id || ""); return;
  }
  if (cmd === "trocar") {
    const doc = JSON.parse(fs.readFileSync(arg, "utf8")), cur = await api("GET", "/api/project"); await api("POST", "/api/versions", { action: "save", name: "Antes da troca", note: "guardada pelo Claude" });
    await api("PUT", "/api/project", { ...cur, ...doc, name: cur.name, markers: cur.markers || [], revision: (cur.revision || 0) + 1 }); console.log("trocado:", cur.name); return;
  }
  if (cmd === "capa") { console.log(await cover(arg == null ? null : Number(arg))); return; }
  if (cmd === "exportar") {
    const o = arg ? JSON.parse(arg) : {}, r = await fetch(BASE + "/api/project"), id = r.headers.get("x-fablecut-project") || "", p = await r.json(), prop = p.width / p.height, t0 = Date.now();
    const piece = o.de != null || o.ate != null, points = async (i, u) => { const c = await api("GET", "/api/project"); await api("PUT", "/api/project", { ...c, inPoint: i, outPoint: u, revision: (c.revision || 0) + 1 }); };
    if (piece) { await points(o.de ?? 0, o.ate ?? null); o.range = "in-out"; }   // só um pedaço: marca, exporta e devolve as marcas de antes
    try {
    const job = await api("POST", "/api/export/request", { preset: o.preset || (prop < .6 ? "instagram-reels" : prop > 1.6 ? "youtube" : "instagram-post"), where: o.onde || "auto", ...(o.range ? { range: o.range } : {}), ...(o.fps ? { delivery: { fps: o.fps } } : {}), name: `${p.name} ${Date.now().toString(36)}` });
    console.log("exportando:", job.id, job.via || ""); let j = job, said = 0, miss = 0;
    while (j.status !== "done" && j.status !== "failed" && j.status !== "cancelled") {
      await new Promise((ok) => setTimeout(ok, 1500)); try { j = await api("GET", "/api/export/job?id=" + job.id); miss = 0; } catch (e) { if (++miss > 20) throw e; }
      const pct = Math.floor((j.progress || 0) * 10) * 10; if (pct > said) { said = pct; console.log(`${pct}% em ${((Date.now() - t0) / 1000).toFixed(0)}s`); }
    }
    if (j.status !== "done") throw new Error(j.error || j.status);
    console.log(`pronto em ${((Date.now() - t0) / 1000).toFixed(0)}s`); if (o.guardar === false) { console.log(path.join(DATA, "exports", decodeURIComponent(j.src.split("/").pop()))); return; }
    const q = await api("POST", "/api/lujan/pronto", { src: j.src, id, project: p.name, name: o.nome || "" }); console.log(q.path); return;
    } finally { if (piece) await points(p.inPoint ?? null, p.outPoint ?? null); }
  }
  { const C = require("./carrosseis.js"); if (C.NAMES.includes(cmd)) { console.log(await C.run(cmd, process.argv.slice(3))); return; } }
  { const P = require("./pesquisa.js"); if (P.NAMES.includes(cmd)) { console.log(await P.run(cmd, process.argv.slice(3))); return; } }
  if (cmd === "recados") { const p = await api("GET", "/api/project"); const m = (p.markers || []).filter((x) => x.color === "purple" && x.label); console.log(m.length ? m.map((x) => `${x.t.toFixed(2)}s  ${x.label}`).join("\n") : "nenhum recado"); return; }
  const args = !arg ? {} : JSON.parse(arg[0] === "@" ? fs.readFileSync(arg.slice(1), "utf8") : arg), name = cmd.startsWith("fablecut_") ? cmd : "fablecut_" + cmd;
  const [r] = await mcp([["tools/call", { name, arguments: args }]]); if (r.error) { console.error("erro:", r.error.message); process.exit(1); }
  for (const c of r.result.content || []) { if (c.type === "text") console.log(c.text); else if (c.type === "image") { const f = out || "quadro.jpg"; fs.writeFileSync(f, Buffer.from(c.data, "base64")); console.log("imagem salva em", f); } }
  if (r.result.isError) process.exit(1);
})().catch((e) => { console.error("erro:", e.message); process.exit(1); });
