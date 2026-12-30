/* Lujan Resolve: arquivos que entram no app.
   No app do Mac o servidor copia direto do disco (na hora, sem ocupar espaço de novo); fora dele, o arquivo é enviado.
   O que o editor não toca é convertido, e o que pesa ganha uma cópia leve para editar: o vídeo final usa sempre o original. */
(function () {
  "use strict";
  const { api, wait } = window.LJ, sizes = new Map();

  /** Põe o arquivo na pasta do app e devolve {src, name}. */
  async function send(file) {
    const at = window.LujanMac?.where(file) || ""; let got = null;
    if (at) got = await api("trazer", { path: at }).catch(() => null);   // sem permissão para ler a pasta: vai pelo caminho comum
    if (!got) {
      if (file.size > 5e7) toast(`Bringing in ${file.name}…`);
      const r = await fetch("/api/upload?name=" + encodeURIComponent(file.name), { method: "POST", body: file }); got = await r.json().catch(() => ({}));
      if (!r.ok) throw Object.assign(new Error(got.error || "it didn't arrive"), { status: r.status });
    }
    sizes.set(got.src, file.size); return got;
  }

  /** O editor não tocou este vídeo: converte e troca pelo novo. Devolve true se agora toca. */
  async function convert(m) {
    let said = 0;
    try {
      toast(`Converting ${m.name} so it can be edited…`);
      const { job } = await api("converter", { src: m.src }), made = await wait(job, (f) => { if (Date.now() - said > 4000) { said = Date.now(); toast(`Converting ${m.name}: ${Math.round(f * 100)}%`); } });
      const next = { ...m, src: made.src, name: made.name }; await loadMediaMetadata(next); if (!(next.width > 0)) return false;
      Object.assign(m, next); return true;
    } catch (e) { console.warn("converter:", e.message); return false; }
  }

  /* 4K e gravação muito pesada engasgam na edição: ganham a cópia leve sozinhas */
  const heavy = (m) => m.kind === "video" && m.width > 0 && !proxyOf(m) && (Math.min(m.width, m.height) > 1200 || (sizes.get(m.src) || 0) * 8 / (m.duration || 1) > 6e7);
  async function lighten(list) {
    const big = list.filter(heavy); if (!big.length) return;
    for (const tall of [true, false]) { const some = big.filter((m) => (m.height > m.width) === tall); if (some.length) await createProxies(some, tall ? 1920 : 1080); }
    toast(big.length === 1 ? `Making a light copy (proxy) of ${big[0].name} to edit with. The finished video uses the original.` : `Making light copies (proxies) of ${big.length} videos to edit with. The finished video uses the originals.`);
  }
  addEventListener("fablecut:imported", async (e) => { if (e.detail.notes?.length) await new Promise((r) => setTimeout(r, 5000)); lighten(e.detail.media).catch(() => {}); });   // primeiro dá tempo de ler o que não entrou

  /* Soltos na timeline, os arquivos já entram ali. Num vídeo ainda vazio, a gravação vai direto para o começo. */
  let placing = false;
  function place(list, lane, at) {
    if (state.compCtx || !list.length) return; const snap = undoSnapshot(), before = [...runtime.undo]; let t = at, n = 0;
    for (const m of [...list].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))) { const c = addClipFromMedia(m, lane, m.kind === "audio" ? at : t); if (!c) continue; n++; if (m.kind !== "audio") t = c.start + c.duration; }
    runtime.undo = before; if (n) { pushUndo(snap); state.dirtyTimeline = true; }   // tudo volta com um só Cmd+Z
  }
  const hint = (id) => { for (const row of els.tracks.children) row.classList.toggle("drop-hint", !!id && row.dataset.track === id); };
  addEventListener("dragover", (e) => {   // mostra onde vai cair
    if (!e.dataTransfer?.types.includes("Files")) return; const here = els.timelineScroll.contains(e.target); document.body.classList.toggle("lj-aqui", here); hint(here && trackAtEvent(e));
  });
  for (const k of ["drop", "dragleave"]) addEventListener(k, (e) => { if (k === "drop" || !e.relatedTarget) { document.body.classList.remove("lj-aqui"); hint(null); } }, true);
  els.timelineScroll.addEventListener("drop", async (e) => {
    const files = e.dataTransfer.files; if (!files.length) return; e.preventDefault(); e.stopPropagation(); dragDepth = 0; document.body.classList.remove("file-drag");
    const lane = trackAtEvent(e), at = Math.max(0, snapTime(timeAtEvent(e), null)), gen = runtime.projectGen; let got = [];
    placing = true; try { got = await importFiles(files); } finally { placing = false; }
    if (gen === runtime.projectGen) place(got, lane, project.clips.length ? at : 0);
  }, true);
  addEventListener("fablecut:imported", (e) => { if (!placing && !project.clips.length) place(e.detail.media.filter((m) => m.kind === "video"), "V1", 0); });

  window.LujanArquivos = { send, convert, lighten, heavy, place };
})();
