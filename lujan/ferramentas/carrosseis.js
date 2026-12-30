/* Os comandos da área Carousels (chamados por lujan.js). Precisam do app aberto: o que muda aparece na hora na janela,
   e cada comando é um passo do Cmd+Z do Kevin. */
"use strict";
const fs = require("fs"), path = require("path"), BASE = `http://127.0.0.1:${process.env.LUJAN_PORTA || "4750"}/api/lujan/carrosseis`;
const NAMES = ["carrosseis", "carrossel", "carrossel-novo", "carrossel-do-video", "carrossel-da-ideia", "carrossel-mudar", "carrossel-ver", "carrossel-exportar", "carrossel-copiar", "carrossel-tirar", "carrossel-recados", "carrossel-estilos", "carrossel-ler"];
async function call(p = "", body) {
  let r; try { r = await fetch(BASE + p, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}); } catch { throw new Error('o app está fechado; abra com: open -g -a "Lujan Resolve"'); }
  const j = await r.json().catch(() => null); if (!j) throw new Error("este app ainda é de antes da área Carousels: precisa ser fechado e aberto"); if (!r.ok) throw new Error(j.error || `o app respondeu ${r.status}`); return j;
}
const read = (a) => { if (!a) throw new Error("faltam os dados: um json ou @arquivo.json"); return JSON.parse(a[0] === "@" ? fs.readFileSync(a.slice(1), "utf8") : a); };
const wait = async (job) => { for (;;) { await new Promise((ok) => setTimeout(ok, 700)); const j = await call("/tarefa?id=" + encodeURIComponent(job)); if (j.error) throw new Error(j.error); if (j.done) return j.result; } };
async function find(x) { const { list } = await call(); if (!list.length) throw new Error("nenhum carrossel ainda"); if (!x || x === "ultimo") return list[0].id; const d = list.find((c) => c.id === x) || list.find((c) => c.name.toLowerCase() === x.toLowerCase()); if (!d) throw new Error(`não achei o carrossel "${x}"; veja: node lujan.js carrosseis`); return d.id; }
const flat = (s) => String(s || "").replace(/\s+/g, " ").trim();
function tell(d) {
  return [`${d.id}  ${d.name}  ${d.w}×${d.h}  estilo ${d.style?.name || "LUJAN"}  versão ${d.rev}`, ...d.slides.flatMap((s, i) => [`${String(i + 1).padStart(2)}  ${s.id}${s.look ? "  " + s.look : ""}${s.auto ? "" : "  (arrumado à mão)"}`,
    ...s.items.map((x) => `      ${x.id}  ${x.kind === "text" ? `${x.part}: ${flat(x.text)}` : x.kind === "picture" ? `imagem${x.full ? " (slide inteiro)" : ""}: ${x.name || x.title || path.basename(x.src || "")}` : x.kind}  [${[x.x, x.y, x.w, x.h].filter((v) => v != null).join(", ")}]`), ...(s.note?.text ? [`      RECADO: ${s.note.text}`] : [])])].join("\n");
}
async function show(id, out, only) {   // desenha de verdade e diz o que está ruim de ler, cortado ou em cima do rosto
  const r = await call("/desenhar", { id, sheet: true, width: only ? 1080 : 900, slides: only ? [only - 1] : undefined }), from = only ? r.files[0] : r.sheet; if (out) fs.copyFileSync(from, out);
  const dir = path.dirname(from); if (/lujan-carrossel-/.test(dir)) fs.rmSync(dir, { recursive: true, force: true, maxRetries: 6, retryDelay: 150 });
  return [out ? `imagem em ${path.resolve(out)}` : "", ...(r.problems.length ? r.problems.map((p) => `slide ${p.slide + 1}: ${p.text}`) : ["nenhum problema encontrado"])].filter(Boolean).join("\n");
}
async function run(cmd, [a, b, c]) {
  if (cmd === "carrosseis") { const { list } = await call(); return list.length ? list.map((d) => `${d.id}  ${String(d.count).padStart(2)} slides  ${d.format}  ${d.name}${d.style ? `  [${d.style}]` : ""}${d.notes ? `  ${d.notes} recado(s)` : ""}`).join("\n") : "nenhum carrossel"; }
  if (cmd === "carrossel") return tell(await call("/doc?id=" + await find(a)));
  if (cmd === "carrossel-novo") {   // {"name","format","style","colors","video": id do vídeo de origem,"slides":[{"role","title","body","small","picture":{"path"|"item"|"video"+"t"},"note"}]}
    const { slides = [], name, format, style, colors, video } = read(a); if (slides.length > 20) throw new Error("o Instagram aceita até 20 slides"); const d = await call("", { action: "new", name, format, ...(video ? { from: { project: video } } : {}) }), ops = [...slides.map((content) => ({ op: "add", content })), ...(slides.length ? [{ op: "remove", slide: d.slides[0].id }] : []), ...(style || colors ? [{ op: "style", style, colors }] : [])];
    try { return tell(ops.length ? await call("", { action: "change", id: d.id, ops }) : d); } catch (e) { await call("", { action: "remove", id: d.id }).catch(() => {}); throw e; }
  }
  if (cmd === "carrossel-do-video") {
    const { videos } = await call("/videos"), v = !a || a === "aberto" ? videos[0] : videos.find((x) => x.id === a) || videos.find((x) => x.name.toLowerCase() === a.toLowerCase()); if (!v) throw new Error(`não achei o vídeo; os que existem: ${videos.map((x) => `${x.name} (${x.id})`).join(", ") || "nenhum"}`);
    const r = await wait((await call("/rascunho", { ...(b ? read(b) : {}), project: v.id })).job); return tell(await call("/doc?id=" + r.id));
  }
  if (cmd === "carrossel-da-ideia") { const o = JSON.parse(await require("./pesquisa.js").run("ideia", [a])), r = await call("", { action: "idea", id: o.id, name: o.name, hook: o.hook, points: o.points, cta: o.cta, notes: o.notes, refs: o.refs }); return tell(await call("/doc?id=" + r.id)); }
  if (cmd === "carrossel-mudar") return tell(await call("", { action: "change", id: await find(a), ops: [].concat(read(b)) }));
  if (cmd === "carrossel-ver") return show(await find(a), b, +c || 0);
  if (cmd === "carrossel-exportar") { const r = await call("/exportar", { id: await find(a), type: b === "png" ? "png" : "jpg", hidden: true }); return [`${r.name}: ${r.path}`, ...(r.problems || []).map((p) => `slide ${p.slide + 1}: ${p.text}`)].join("\n"); }
  if (cmd === "carrossel-copiar") { const d = await call("", { action: "duplicate", id: await find(a) }); return `${d.id}  ${d.name}`; }
  if (cmd === "carrossel-tirar") { if (!a || a === "ultimo") throw new Error("diga qual: o id ou o nome"); const r = await call("", { action: "remove", id: await find(a) }); return `foi para o Lixo do Mac: ${r.name}`; }
  if (cmd === "carrossel-recados") { const { list } = await call(), out = []; for (const x of list.filter((x) => x.notes)) (await call("/doc?id=" + x.id)).slides.forEach((s, i) => { if (s.note?.text) out.push(`${x.id}  ${x.name}, slide ${i + 1}: ${s.note.text}`); }); return out.join("\n") || "nenhum recado"; }
  if (cmd === "carrossel-estilos") { if (a === "tirar") { await call("/estilos", { remove: b }); return "saiu da lista (fica em styles/removed)"; } if (a === "guardar") { const s = await call("/estilos", { style: read(b) }); return `${s.id}  ${s.name}`; } if (a) { const s = (await call("/estilos")).styles.find((x) => x.id === a); if (!s) throw new Error("não achei esse estilo"); return JSON.stringify(s, null, 1); } return (await call("/estilos")).styles.map((s) => `${s.id}  ${s.name}${s.by ? `  (${s.by})` : ""}  fundo ${s.colors?.bg}  letra ${s.type?.title?.font}`).join("\n"); }
  if (cmd === "carrossel-ler") { const ids = String(a || "").split(",").filter(Boolean), s = await wait((await call("/ler", { ids, name: b })).job); return `${s.id}  ${s.name}\n${JSON.stringify({ colors: s.colors, type: s.type, layouts: s.layouts, rhythm: s.rhythm }, null, 1)}`; }
}
module.exports = { NAMES, run };
