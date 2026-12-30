/* Lujan Resolve: exportar sem precisar entender de vídeo.
   Escolhe o formato pelo tamanho do projeto, dá o nome da próxima versão e, no fim,
   guarda o arquivo na pasta do vídeo em Documentos/Claude e mostra onde ele está. */
(function () {
  "use strict";
  const $1 = (s) => document.querySelector(s); let next = null;
  const api = async (method, path, data) => {
    const r = await fetch(path, { method, headers: data ? { "Content-Type": "application/json" } : {}, body: data ? JSON.stringify(data) : undefined });
    const o = await r.json().catch(() => ({})); if (!r.ok) throw new Error(o.error || "failed"); return o;
  };
  const who = () => ({ id: runtime.projectId || "", project: project.name || "" });

  /* ── Abrir a janela já com o nome e o formato certos ── */
  const open = openExportSetup, plainName = defaultExportName, plainSync = syncExportName;
  window.openExportSetup = async function () {
    next = null; try { const q = who(); next = await api("GET", `/api/lujan/proximo?id=${encodeURIComponent(q.id)}&project=${encodeURIComponent(q.project)}`); } catch { /* sem o nome pronto: vale o do editor */ }
    return open();
  };
  const setup = $1("#exportSetup"); let shown = false;
  new MutationObserver(() => {   // com o foco dentro da janela, Esc fecha e o nome já pode ser digitado
    const on = !setup.classList.contains("hidden"); if (on && !shown && !setup.contains(document.activeElement)) { const i = $1("#exportName"), to = i.offsetParent && !i.disabled ? i : $1("#btnCancelSetup"); to.focus(); to.select?.(); } shown = on;
  }).observe(setup, { attributes: true, attributeFilter: ["class"] });
  $1("#btnExport").addEventListener("click", (e) => { e.stopImmediatePropagation(); window.openExportSetup(); }, true);   // o botão guardou a função antiga
  window.defaultExportName = () => next?.name || plainName();
  window.syncExportName = function () {
    plainSync(); const note = $1("#exportNameNote");
    if (next && note && chosenExportEngine() !== "recorder") note.textContent = `Goes to ${next.folder}`;
  };
  const fits = () => { const r = project.width / project.height; return r < .6 ? ["instagram-reels", "tiktok", "youtube-shorts"] : r > 1.6 ? ["youtube", "x", "linkedin"] : ["instagram-post", "master"]; };

  /* ── Quadros por segundo: 24, 30 ou 60, sempre à vista. O padrão é o do projeto. ── */
  const RATES = [24, 30, 60], row = document.createElement("div"), chosen = {};
  row.className = "export-profile-row"; row.id = "ljFpsRow";
  row.innerHTML = `<span class="export-profile-label">Frame rate</span><span class="btn-group lj-fps" role="group" aria-label="Frame rate"></span><p class="dim export-profile-note" aria-live="polite"></p>`;
  $1("#exportNameRow").after(row);
  const footage = () => { const used = new Set(mediaClips().filter((c) => c.kind === "video").map((c) => c.mediaId)); return Math.max(0, ...project.media.filter((m) => m.kind === "video" && used.has(m.id)).map((m) => +m.fps || 0)); };
  const plain = (f) => String(Math.round(f * 100) / 100);
  function setRate(f) {
    const s = $1("#dlvFps"), v = Math.abs(f - projectFps()) < .01 ? "" : String(f);
    if (!s || s.value === v) return drawRate();
    s.value = v; if (s.value === v) s.dispatchEvent(new Event("change", { bubbles: true }));
  }
  function drawRate() {
    const on = selectedExportChoice().kind === "delivery" && chosenExportEngine() === "fast" && !!dlvSpec; row.classList.toggle("hidden", !on); if (!on) return;
    const own = projectFps(), now = dlvSpec.fps || own, list = [...new Set([...RATES, own, now])].sort((a, b) => a - b), film = footage(), had = row.contains(document.activeElement);
    row.querySelector(".lj-fps").replaceChildren(...list.map((f) => { const b = document.createElement("button"); b.type = "button"; b.className = `btn tiny${f === now ? " on" : ""}`; b.setAttribute("aria-pressed", f === now); b.textContent = `${plain(f)} fps`;
      b.addEventListener("click", () => { chosen[runtime.projectId] = f; setRate(f); }); return b; }));
    if (had) row.querySelector(".on")?.focus();
    const times = film / now;
    row.querySelector("p").textContent = !film || Math.abs(film - now) < .6 ? "" : now > film ? `Filmed at ${plain(film)} fps, so at ${plain(now)} only captions, titles and zooms get smoother.` : Math.abs(times - Math.round(times)) > .02 ? `Filmed at ${plain(film)} fps. At ${plain(now)}, fast movement can look a little uneven.` : "";
  }
  const notes = refreshDeliveryNotes, choice = syncExportChoiceUi, engine = syncExportProfileVisibility;
  window.refreshDeliveryNotes = function () { notes(); drawRate(); };
  window.syncExportChoiceUi = function (s) { choice(s); drawRate(); };
  window.syncExportProfileVisibility = function (...a) { engine(...a); drawRate(); };

  function start() { startPreset(); setRate(chosen[runtime.projectId] || project.delivery?.fps || projectFps()); }
  function startPreset() {
    const sel = $1("#exportProfileSel"), c = selectedExportChoice(), ok = fits();
    if (project.delivery || project.encodeProfile || (c.kind === "delivery" && ok.includes(c.id)) || (!document.body.classList.contains("lj-simples") && c.kind === "profile")) return;
    sel.value = "d:" + ok[0]; sel.dispatchEvent(new Event("change"));
  }

  /* ── Pronto ── */
  const box = document.createElement("div"); box.className = "overlay hidden"; box.id = "ljPronto";
  box.innerHTML = `<div class="dialog" role="dialog" aria-modal="true" aria-labelledby="ljProntoT"><div class="lj-pronto"><video controls playsinline preload="metadata"></video>
    <div><h2 id="ljProntoT">Exported</h2><p class="lj-pronto-nome"></p><p class="dim lj-pronto-onde"></p></div></div>
    <div class="dialog-actions"><button type="button" class="btn" data-f>Close</button><button type="button" class="btn primary" data-m>Show in Finder</button></div></div>`;
  document.body.append(box); let key = null;
  const video = box.querySelector("video"), close = () => { box.classList.add("hidden"); video.pause(); video.removeAttribute("src"); video.load(); $1("#btnExport")?.focus(); };
  box.querySelector("[data-f]").addEventListener("click", close);
  box.querySelector("[data-m]").addEventListener("click", () => api("POST", "/api/lujan/mostrar", { key }).catch((e) => toast(e.message)));
  box.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Escape") close(); });
  async function done(src) {
    const name = $1("#exportName")?.value.trim() || next?.name || "";
    try {
      const r = await api("POST", "/api/lujan/pronto", { src, name, ...who() }); key = r.key;
      box.querySelector(".lj-pronto-nome").textContent = r.file;
      box.querySelector(".lj-pronto-onde").textContent = `${r.folder} · ${(r.size / 1e6).toFixed(0)} MB${r.saved ? "" : ". macOS did not let the app save in Documents, so the video stayed here."}`;
      video.src = `/api/lujan/pronto?key=${r.key}`; box.classList.toggle("lj-larga", project.width > project.height); box.classList.remove("hidden"); box.querySelector("[data-m]").focus();
    } catch (e) { toast(`Exported to Movies › Lujan Resolve › exports (${e.message})`); }
  }
  window.LujanExport = { start, done };
})();
