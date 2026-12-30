/* Os comandos da área Research (chamados por lujan.js). Com o app aberto, passam pelo servidor e aparecem na hora na janela,
   como um passo do Cmd+Z do Kevin; com o app fechado, escrevem direto nos mesmos arquivos. */
"use strict";
const fs = require("fs"), path = require("path"), os = require("os"), S = require(path.join(__dirname, "..", "app", "lujan", "pesquisa-servidor.js"));
const DATA = process.env.LUJAN_DADOS || path.join(os.homedir(), "Movies", "Lujan Resolve"), BASE = `http://127.0.0.1:${process.env.LUJAN_PORTA || "4750"}`, URL_ = BASE + "/api/lujan/pesquisa";
const NAMES = ["ideias", "ideia", "ideia-nova", "ideia-mudar", "ideia-tirar", "semana", "plano", "seguidores", "resultados"];
let http = null; const mine = S.store(path.join(DATA, "pesquisa"));
const json = async (r) => { const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || `o app respondeu ${r.status}`); return j; };
/** O app aberto pode ser de antes desta área existir (404): aí vale a loja direta. */
async function load() {
  let r; try { r = await fetch(URL_, { signal: AbortSignal.timeout(5000) }); } catch (e) { if (e.name === "TimeoutError") throw new Error("o app está aberto mas não respondeu; tente de novo"); http = false; return mine.load(); }
  if (r.status === 404) { http = false; return mine.load(); } http = true; return json(r);
}
async function change(changes, label) { if (http === null) await load(); return http ? json(await fetch(URL_, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ changes, label, by: "claude", from: "claude" }) })) : mine.change(changes, { by: "claude" }); }
const read = (a) => { if (!a) throw new Error("faltam os dados: um json ou @arquivo.json"); return JSON.parse(a[0] === "@" ? fs.readFileSync(a.slice(1), "utf8") : a); };
const plain = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase(), plus = (s, n) => { const d = new Date(s + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const named = (doc, id) => { const i = doc.ideas.find((x) => x.id === id); return i ? i.name || i.hook : "(ideia que saiu da lista)"; };

async function run(cmd, args) {
  const doc = await load(), [a, b] = args, must = (id) => { const i = doc.ideas.find((x) => x.id === id); if (!i) throw new Error(`não achei a ideia ${id || ""}; veja: node lujan.js ideias`); return i; };
  if (cmd === "ideias") {
    const at = args.indexOf("--busca"), words = at >= 0 ? plain(args.slice(at + 1).join(" ")).split(/\s+/).filter(Boolean) : [], keys = at >= 0 ? args.slice(0, at) : args;
    for (const k of keys) if (!S.STATES.includes(k) && !S.FORMATS.includes(k)) throw new Error(`"${k}" não é um estado (${S.STATES.join(", ")}) nem um formato (${S.FORMATS.join(", ")})`);
    const st = keys.filter((k) => S.STATES.includes(k)), fo = keys.filter((k) => S.FORMATS.includes(k)), list = doc.ideas.filter((i) => (!st.length || st.includes(i.state)) && (!fo.length || fo.includes(i.format)) && words.every((w) => plain(JSON.stringify(i)).includes(w)));
    return list.length ? list.map((i) => `${i.id}  ${i.state.padEnd(10)} ${i.format.padEnd(8)} ${i.name || i.hook}${i.sure ? `  [${i.sure.level}]` : ""}${i.project ? `  vídeo ${i.project}` : ""}`).join("\n") : "nenhuma ideia";
  }
  if (cmd === "ideia") return JSON.stringify({ ...must(a), plan: doc.tasks.filter((t) => t.idea === a) }, null, 1);
  if (cmd === "ideia-nova") {
    const list = [].concat(read(a)); for (const i of list) if (!i.hook) throw new Error("toda ideia precisa de um gancho (hook)");
    const r = await change(list.map((i, at) => ({ idea: "new", put: { by: "claude", ...i }, at })), list.length === 1 ? "added an idea" : `added ${list.length} ideas`); return r.ideas.map((i) => `${i.id}  ${i.name || i.hook}`).join("\n");
  }
  if (cmd === "ideia-mudar") { must(a); const r = await change([{ idea: a, set: read(b) }], "changed an idea"); return JSON.stringify(r.ideas[0], null, 1); }
  if (cmd === "ideia-tirar") { const i = must(a); await change([{ idea: a, remove: true }], "removed an idea"); return `saiu da lista (fica em removidas.json): ${i.name || i.hook}`; }
  if (cmd === "semana") {
    const t = a || S.today(), wd = (new Date(t + "T12:00:00Z").getUTCDay() + 6) % 7, from = plus(t, -wd), to = plus(from, 6), D = ["seg", "ter", "qua", "qui", "sex", "sáb", "dom"], K = { film: "gravar", edit: "editar", post: "postar" };
    return [`semana de ${from} a ${to}`, ...D.flatMap((d, n) => { const dia = plus(from, n), it = doc.tasks.filter((x) => x.date === dia); return it.length ? it.map((x) => `${d} ${dia}  ${K[x.kind]}  ${x.done ? "[feito] " : ""}${x.idea ? `${named(doc, x.idea)} (${x.idea})` : x.text}  ${x.id}`) : [`${d} ${dia}  livre`]; })].join("\n");
  }
  if (cmd === "plano") {
    const list = [].concat(read(a)); await change(list.map(({ id, remove, ...x }) => (remove ? { task: id, remove: true } : { task: id || "new", set: x })), `changed the week: ${list.length} ${list.length === 1 ? "item" : "items"}`); return `plano guardado: ${list.length}`;
  }
  if (cmd === "seguidores") {
    if (a) { await change([{ followers: b || S.today(), count: a === "tirar" ? null : a, ...(args[2] ? { note: args.slice(2).join(" ") } : {}) }], "changed the follower count"); return a === "tirar" ? "contagem tirada" : `guardado: ${a} em ${b || S.today()}`; }
    const l = doc.followers.at(-1); return [...doc.followers.map((f) => `${f.date}  ${f.count}${f.note ? `  ${f.note}` : ""}`), `meta: ${doc.goal.count} até ${doc.goal.by}${l ? `, faltam ${doc.goal.count - l.count}` : ""}`].join("\n");
  }
  if (cmd === "resultados") return JSON.stringify(S.results(doc), null, 1);
}
module.exports = { NAMES, run };
