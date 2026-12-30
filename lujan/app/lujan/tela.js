/* Lujan Resolve: "On screen", o painel que põe uma imagem ou vídeo num canto da tela em um clique.
   Posição (3 x 3), tamanho e entrada. Escreve nas propriedades normais do clipe, então tudo
   continua editável nos controles de baixo e o Claude lê e muda as mesmas propriedades. */
(function () {
  "use strict";
  const KINDS = ["image", "video", "svg", "comp", "shape"], SIZES = { S: .34, M: .52, L: .78 }, IN = { none: "None", pop: "Pop", fade: "Fade", "slide-up": "Rise" };
  const at = (v, list) => list.reduce((a, b) => (Math.abs(b - v) < Math.abs(a - v) ? b : a));
  function base(c) {   // tamanho da imagem na tela com escala 1 e encaixe "contain"
    const m = getMedia(c.mediaId), W = project.width, H = project.height, p = c.props;
    const w = (m?.width || W) * (1 - (+p.cropL + +p.cropR) / 100), h = (m?.height || H) * (1 - (+p.cropT + +p.cropB) / 100), f = Math.min(W / w, H / h);
    return { w: w * f, h: h * f };
  }
  /** Sem zoom guardado: mudar de lugar vale para o clipe inteiro. */
  const still = (c) => { for (const k of ["x", "y", "scale"]) if (c.keyframes) delete c.keyframes[k]; if (c.keyframes && !Object.keys(c.keyframes).length) delete c.keyframes; };
  function place(c, col, row, size) {
    const W = project.width, H = project.height, b = base(c), s = Math.min(size * W / b.w, size * 1.15 * H / b.h), w = b.w * s, h = b.h * s;
    const mx = W * .055, top = H * .09, bottom = H * .2;   // embaixo sobra lugar para a legenda e para os botões do Instagram
    const x = col === 1 ? 0 : (col ? 1 : -1) * (W / 2 - w / 2 - mx), y = row === 0 ? -H / 2 + top + h / 2 : row === 2 ? H / 2 - bottom - h / 2 : 0;
    still(c); Object.assign(c.props, { fit: "contain", x: Math.round(x), y: Math.round(y), scale: +s.toFixed(4) });
    if (!c.props.dropShadow && !c.props.matte) c.props.dropShadow = 55; if (c.props.lj === "full") c.props.lj = "over";
  }
  function full(c) { still(c); Object.assign(c.props, { fit: "cover", x: 0, y: 0, scale: 1, dropShadow: 0, cornerRadius: 0 }); if (c.props.lj) c.props.lj = "full"; }
  function done(c) { state.dirtyTimeline = true; scheduleSave(); renderInspector(); }
  function section(c) {
    const p = propsAtPlayhead(c), b = base(c), W = project.width, H = project.height, isFull = p.fit === "cover" && +p.scale >= .98 || b.w * p.scale >= W * .98 && b.h * p.scale >= H * .98;
    const frac = b.w * p.scale / W, size = Object.keys(SIZES).reduce((a, k) => (Math.abs(SIZES[k] - frac) < Math.abs(SIZES[a] - frac) ? k : a), "M"), w = b.w * p.scale, h = b.h * p.scale;
    const col = Math.abs(p.x) < W * .04 ? 1 : p.x < 0 ? 0 : 2, row = Math.abs(p.y) < H * .06 ? 1 : p.y < 0 ? 0 : 2, enter = c.transitionIn?.type || "none";
    const el = document.createElement("div"); el.className = "insp-section lj-tela";
    el.innerHTML = `<h3>On screen</h3><div class="lj-tela-linha"><div class="lj-lugar" role="group" aria-label="Place on screen">${[0, 1, 2].map((r) => [0, 1, 2].map((k) => `<button type="button" data-r="${r}" data-c="${k}" aria-pressed="${!isFull && r === row && k === col}" aria-label="${["Top", "Middle", "Bottom"][r]} ${["left", "center", "right"][k]}"></button>`).join("")).join("")}</div>
      <div class="lj-tela-lado"><div class="set" role="group" aria-label="Size"><button type="button" data-full aria-pressed="${isFull}">Full screen</button>${Object.keys(SIZES).map((k) => `<button type="button" data-size="${k}" aria-pressed="${!isFull && k === size}">${k}</button>`).join("")}</div>
      <div class="set" role="group" aria-label="How it comes in">${Object.entries(IN).map(([k, v]) => `<button type="button" data-in="${k}" aria-pressed="${enter === k || (k === "none" && !(enter in IN))}">${v}</button>`).join("")}</div></div></div>`;
    el.addEventListener("click", (e) => {
      const q = e.target.closest("button"); if (!q) return;
      if (isGroupLocked(c)) { toastLocked(); return; }
      pushUndo();
      if (q.dataset.full != null) full(c);
      else if (q.dataset.size) place(c, isFull ? 1 : col, isFull ? 1 : row, SIZES[q.dataset.size]);
      else if (q.dataset.r) place(c, +q.dataset.c, +q.dataset.r, isFull ? SIZES.M : at(frac, Object.values(SIZES)));
      else if (q.dataset.in) { const k = q.dataset.in; if (k === "none") delete c.transitionIn; else c.transitionIn = { type: k, duration: k === "fade" ? .2 : .28 }; if (k !== "none" && Math.abs(state.time - c.start) < 1) setTime(c.start); }
      done(c);
    });
    return el;
  }
  const draw = renderInspector;
  window.renderInspector = function (lite) {
    draw(lite); if (lite) return;
    const c = getClip(state.selId); if (!c || !KINDS.includes(c.kind) || c.kind === "shape" || c.track === "V1") return;
    const first = els.inspector.querySelectorAll(".insp-section")[0]; if (first) first.after(section(c));
  };
  window.LujanTela = { place, full, SIZES };
})();
