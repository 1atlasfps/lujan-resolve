/* Lujan Resolve: pequenas ferramentas usadas pelas telas de Captions e de Styles. */
(function () {
  "use strict";
  const $1 = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const el = (tag, attrs = {}, ...kids) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) { if (k.startsWith("on")) e.addEventListener(k.slice(2), v); else if (v === true) e.setAttribute(k, ""); else if (v != null && v !== false) e.setAttribute(k, v); }
    e.append(...kids.flat(3).filter((x) => x != null && x !== false)); return e;
  };
  async function api(url, body) {
    const r = await fetch("/api/lujan/" + url, body === undefined ? {} : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || "The app didn't answer"); return j;
  }
  /** Espera um trabalho demorado do servidor; `tick` recebe de 0 a 1. */
  async function wait(job, tick) {
    for (let misses = 0; ;) {
      await new Promise((r) => setTimeout(r, 500));
      let j; try { j = await api("tarefa?id=" + encodeURIComponent(job)); misses = 0; } catch (e) { if (++misses > 6) throw e; continue; }
      if (j.done) { if (j.error) throw new Error(j.error); return j.result; } tick?.(j.f);
    }
  }
  /** Uma mudança grande no vídeo aberto, desfeita com um só Cmd+Z. Devolve false se algo estava travado. */
  function edit(change, { undo = true } = {}) {
    if (state.compCtx) { toast("Go back to the main timeline first"); return false; }
    const snap = undoSnapshot(); let ok;
    try { ok = change(); } catch (e) { console.error(e); restoreSnapshot(snap); toast("That didn't work, nothing was changed"); return false; }
    if (ok === false) { restoreSnapshot(snap); return false; }
    if (undo) pushUndo(snap); pruneSelection(); state.dirtyTimeline = true; scheduleSave(); renderInspector(); return true;
  }
  const seg = (list, now, pick, label) => el("div", { class: "set lj-seg", role: "group", "aria-label": label }, list.map(([k, t]) => el("button", { type: "button", "aria-pressed": String(k === now), onclick: () => pick(k) }, t)));
  const clock = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`;   // minutos:segundos
  window.LJ = { clock, $1, $$, el, api, wait, edit, seg, calm: matchMedia("(prefers-reduced-motion: reduce)") };
})();
