/* Lujan Resolve: a aba References. "Styles" mostra o jeito de editar de cada vídeo de referência e aplica
   no vídeo aberto com um botão; "Files" traz imagens, vídeos e sons que podem entrar no vídeo. */
(function () {
  "use strict";
  const { $1, el, api, wait, edit, seg, calm, clock } = LJ, G = LujanLegendas, M = LujanMotor, SVG = "http://www.w3.org/2000/svg";
  let styles = new Map(), loaded = false, view = "styles", open = null, busy = null, naming = false, pick = null, host = null, results = new Map();
  const opts = { pauses: true, parts: { captions: true, pictures: true, pace: true, transitions: true }, card: "#000000", entry: null };
  const using = () => project.lujan?.style || null, plural = (n, a, b = a + "s") => `${n} ${n === 1 ? a : b}`, secs = (v) => `${(Math.round(v * 10) / 10).toString()}\u00a0s`;

  async function load() {
    try { styles = new Map((await api("estilos")).styles.map((s) => [s.id, s])); loaded = true; } catch { loaded = false; }
    remember(); paint(); if (state.binTab === "captions") G.paint();
  }
  /** O vídeo aberto já usa um estilo: as legendas dele voltam a existir na aba Captions. */
  function remember() { const u = using(), R = u && styles.get(u.id); if (R && R.captions) M.register(R, { card: u.card, spot: u.spot }); M.mark(); }

  /* ── Em palavras ── */
  const bold = (w) => (w >= 800 ? "heavy " : w >= 600 ? "bold " : w <= 300 ? "light " : "");
  const wordsAtOnce = (n) => (n <= 1 ? "one word" : `${n} words`);
  function captionLine(R) {
    const c = R.captions; if (!c.on) return "No captions"; const side = c.x > .08 ? ", to the right of the speaker" : c.x < -.08 ? ", to the left of the speaker" : "";
    return `${wordsAtOnce(c.words || 3)} at a time, ${bold(c.weight)}${c.font}${c.italic ? " italic" : ""}${side}`;
  }
  function pictureLine(R) {
    const p = R.pictures, n = p.count || {}, all = (n.over || 0) + (n.full || 0) + (n.card || 0); if (!all) return "No pictures"; const bits = [];
    if (n.over) bits.push(`pop up around the speaker${p.pile > 1 ? ` (up to ${p.pile} at once)` : ""}`); if (n.card) bits.push("sit on a plain background"); if (n.full) bits.push("fill the screen");
    return bits.length > 1 ? `${bits.slice(0, -1).join(", ")} or ${bits[bits.length - 1]}` : bits[0];
  }
  function paceLine(R) { const p = R.pace.punch || []; return p.length > 1 ? `Moves closer at the cuts, up to ${Math.round((p[p.length - 1] / p[0] - 1) * 100)}%` : "Steady framing, with your face always in the same place"; }
  function joinLine(R) { const k = Object.entries(R.transitions?.kinds || {}).filter(([n, v]) => n !== "cut" && v > 0), names = { flash: "flash", blend: "dissolve", fade: "dip to black", zoom: "zoom", whip: "whip", slide: "slide", glitch: "glitch" }; return k.length ? `Straight cuts and a few of these: ${k.map(([n]) => names[n] || n).join(", ")}` : "Only straight cuts"; }
  const summary = (R) => { const n = R.pictures.count || {}, any = n.over || n.full || n.card; return `${captionLine(R).replace(/^./, (x) => x.toUpperCase())}. ${any ? `Pictures ${pictureLine(R)}. ` : ""}Something changes every ${secs(R.pace.every || 2)}.`; };

  /* ── Desenhos ── */
  const svg = (tag, a = {}, ...kids) => { const e = document.createElementNS(SVG, tag); for (const [k, v] of Object.entries(a)) if (v != null) e.setAttribute(k, v); e.append(...kids.flat().filter(Boolean)); return e; };
  function scheme(R, mode, card) {   // a tela da referência em linhas: a pessoa, a legenda e onde as imagens aparecem
    const [fw, fh] = R.frame || [1080, 1920], W = 90, H = W * fh / fw, c = R.captions, v = mode === "over" ? c : { ...c, ...(c.over?.[mode === "full" ? "picture" : "card"] || { x: 0, y: mode === "card" ? -.277 : 0 }) }, places = mode === "over" ? R.pictures.places : mode === "card" ? R.pictures.card?.places || [] : [], out = [];
    if (mode === "over") out.push(svg("path", { d: `M${W * .5 - 30} ${H}C${W * .5 - 30} ${H * .72} ${W * .5 - 14} ${H * .64} ${W * .5 - 7} ${H * .6}M${W * .5 + 30} ${H}C${W * .5 + 30} ${H * .72} ${W * .5 + 14} ${H * .64} ${W * .5 + 7} ${H * .6}`, class: "pessoa" }), svg("ellipse", { cx: W * .5, cy: H * .44, rx: 14, ry: 19, class: "pessoa" }));
    if (mode === "card") out.push(svg("rect", { x: 1, y: 1, width: W - 2, height: H - 2, fill: card === "blur" ? "#3a3a3a" : card }));
    if (mode === "full") out.push(svg("rect", { x: 1, y: 1, width: W - 2, height: H - 2, class: "imagem" }), svg("path", { d: `M1 ${H - 1}L${W * .38} ${H * .52}L${W * .58} ${H * .7}L${W * .74} ${H * .58}L${W - 1} ${H * .78}`, class: "pessoa" }));
    const light = mode === "card" && card !== "blur" && M.lum(card) > 150; places.slice(0, 3).forEach((p, i) => out.push(svg("rect", { x: p[0] * W, y: p[1] * H, width: p[2] * W, height: p[3] * H, class: light ? "imagem tinta" : "imagem" }), svg("text", { x: (p[0] + p[2] / 2) * W, y: (p[1] + p[3] / 2) * H + 3.6, class: light ? "tinta" : null }, document.createTextNode(String(i + 1)))));
    if (c.on !== false) { const y = (v.y + .5) * H, x = (v.x + .5) * W, wide = v.spread, w = wide ? 24 : Math.min(60, 13 * Math.min(4, c.words || 3)); for (const cx of wide ? [W * .24, W * .76] : [x]) out.push(svg("rect", { x: Math.max(3, Math.min(W - w - 3, cx - w / 2)), y: y - 2.2, width: w, height: 4.4, class: light ? "legenda tinta" : "legenda" })); }
    return svg("svg", { viewBox: `0 0 ${W} ${H.toFixed(1)}`, class: "lj-esquema", "aria-hidden": "true" }, svg("rect", { x: .5, y: .5, width: W - 1, height: H - 1, class: "quadro" }), out);
  }
  function rhythm(R, card) {   // uma barra por cena: contorno = pessoa, branco = imagem, cor = cartão; riscos = imagens que aparecem
    const T = Math.max(1, R.duration || 1), g = [], sc = R.scenes || [], over = []; for (const s of sc) g.push(svg("rect", { x: (s.a / T * 600).toFixed(1), y: 9, width: Math.max(1.2, (s.b - s.a) / T * 600 - 1.6).toFixed(1), height: 17, class: s.k === "picture" ? "imagem" : s.k === "card" ? "cartao" : "gente", style: s.k === "card" ? `fill:${card === "blur" || !card || M.lum(card) < 40 ? "#555" : card}` : null }));
    for (const p of R.popups || []) if (p.over === "person") over.push(svg("rect", { x: (p.t / T * 600).toFixed(1), y: 0, width: 1.6, height: 6, class: "imagem" }));
    return svg("svg", { viewBox: "0 0 600 26", preserveAspectRatio: "none", class: "lj-ritmo", "aria-hidden": "true" }, g, over);
  }

  /* ── Lista ── */
  const videos = () => (Lujan.items || []).filter((m) => m.kind === "video");
  function row({ id, title, poster, R, live }) {
    const on = using()?.id === id, b = busy?.id === id ? busy : null, go = () => { open = id; paint(); };
    return el("li", { class: "lj-estilo" }, el("button", { type: "button", class: "lj-abrir", onclick: () => (R ? go() : read(id)), "aria-label": R ? `Open the style of ${title}` : `Read the style of ${title}` },
      poster ? el("img", { src: poster, alt: "", loading: "lazy", draggable: "false" }) : el("span", { class: "lj-mini" }, R ? scheme(R, R.pictures.places?.length ? "over" : R.pictures.count?.full ? "full" : "over", R.pictures.card?.color || "#000000") : null),
      el("span", { class: "lj-texto" }, el("b", {}, title, on ? el("i", {}, "In use") : null), b ? el("span", {}, b.text) : el("span", {}, R ? summary(R) : live ? "The library is still preparing it." : "Its editing style hasn't been read yet."), b ? el("span", { class: "lj-medidor" }, el("i")) : R || live ? null : el("em", {}, "Read this style"))));
  }
  function drawList(box) {
    const own = [...styles.values()].filter((R) => !R.ref || !videos().some((m) => m.id === R.ref)), rows = [];
    for (const m of videos()) rows.push({ id: m.id, title: m.title, poster: `/lib/media/${m.id}/poster`, R: styles.get(m.id), live: m.status !== "done" });
    const list = [...rows, ...own.map((R) => ({ id: R.id, title: R.name, R }))].sort((a, b) => (using()?.id === b.id) - (using()?.id === a.id));
    box.append(el("div", { class: "lj-rola" }, Lujan.failed ? el("div", { class: "lj-vazio" }, el("p", {}, "The reference library didn't answer."), el("button", { type: "button", class: "btn tiny", onclick: Lujan.loadRefs }, "Try again")) : null,
      list.length ? el("ul", { class: "lj-estilos" }, list.map(row)) : loaded && Lujan.items ? el("div", { class: "lj-vazio" }, el("p", {}, "No reference videos yet."), el("p", { class: "hint" }, "Add a video whose editing you like to References. The app reads how it was edited, and you can use that on your own footage."), el("button", { type: "button", class: "btn tiny", onclick: () => Lujan.go("refs") }, "Open References")) : null,
      M.mains().length ? el("div", { class: "lj-salvar" }, naming ? (() => { const i = el("input", { type: "text", maxlength: 60, value: `${project.name} style`, "aria-label": "Name of the style" }); i.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Enter") save(i.value); if (e.key === "Escape") { naming = false; paint(); } }); setTimeout(() => { i.focus(); i.select(); }); return [i, el("button", { type: "button", class: "btn tiny primary", onclick: () => save(i.value) }, "Save style"), el("button", { type: "button", class: "btn tiny", onclick: () => { naming = false; paint(); } }, "Cancel")]; })()
        : [el("button", { type: "button", class: "btn tiny", onclick: () => { naming = true; paint(); } }, "Save this video's style"), el("span", { class: "hint" }, "Keep how this one is edited and use it on the next.")]) : null));
  }
  async function save(name) { try { const R = await api("estilos", { style: M.fromProject(String(name).trim() || "My style") }); styles.set(R.id, R); naming = false; open = R.id; paint(); toast(`${R.name} is saved in your styles`); } catch (e) { toast(e.message); } }
  async function read(id) {
    if (busy) { toast("One style at a time. The other one is still being read"); return; } const m = videos().find((x) => x.id === id); if (!m) return; if (m.status !== "done") { toast("The library is still preparing this video. Try again in a minute"); return; }
    busy = { id, f: 0, text: "Watching it: captions, pictures, cuts" }; paint();
    try { const { job } = await api("ler", { id }), R = await wait(job, (f) => { busy.f = f; meter(); }); styles.set(id, R); busy = null; open = id; paint(); } catch (e) { busy = null; toast(e.message); paint(); }
  }

  /* ── Um estilo ── */
  function drawStyle(box, R) {
    const item = videos().find((m) => m.id === R.ref), u = using()?.id === R.id ? using() : null, n = R.pictures.count || {}, theirs = R.pictures.card?.color || "#000000", mine = M.pictures().length, res = u && results.get(runtime.projectId + R.id);
    if (u) { opts.card = u.card || opts.card; opts.entry = u.entry || null; } const part = (k, title, text, extra) => el("div", { class: "lj-parte" }, el("label", {}, (() => { const i = el("input", { type: "checkbox", checked: opts.parts[k] }); i.addEventListener("change", () => { opts.parts[k] = i.checked; }); return i; })(), el("b", {}, title), el("span", {}, text)), extra || null);
    const cards = [["#000000", "Black"], ["#7000ff", "Purple"], ["#ffffff", "White"], ...(["#000000", "#7000ff", "#ffffff"].includes(theirs.toLowerCase()) ? [] : [[theirs, "The reference's colour"]]), ["blur", "Your video, blurred"]], other = el("input", { type: "color", value: /^#/.test(opts.card) ? opts.card : "#000000", "aria-label": "Another colour" });
    const paintCard = (c) => { opts.card = c; if (u) edit(() => M.recolour(R, c)); paint(); }; other.addEventListener("change", () => paintCard(other.value));
    const colours = n.card ? el("div", { class: "lj-sub" }, el("span", {}, "Background"), el("div", { class: "lj-cores" }, cards.map(([c, t]) => el("button", { type: "button", class: c === "blur" ? "lj-borrado" : null, style: c === "blur" ? null : `--c:${c}`, title: t, "aria-label": t, "aria-pressed": String(c.toLowerCase() === opts.card.toLowerCase()), onclick: () => paintCard(c) })), other)) : null;
    const entry = n.over || n.card ? el("div", { class: "lj-sub" }, el("span", {}, "Come in"), seg([["cut", "Cut"], ["pop", "Pop"], ["slide", "Rise"], ["fade", "Fade"]], opts.entry || R.pictures.entry || "cut", (k) => { opts.entry = k; if (u) edit(() => M.entry(R, k)); paint(); }, "How pictures come in")) : null;
    const kinds = [["over", "Around you"], ["card", "On a background"], ["full", "Full screen"]].filter(([k]) => n[k]), look = M.looks(R, { card: opts.card }).person, cv = R.captions.on === false ? null : el("canvas", { width: 1120, height: 260, class: "lj-prova", role: "img", "aria-label": "Your words in this style" });
    const film = item ? el("video", { src: `/lib/media/${R.ref}/play`, poster: `/lib/media/${R.ref}/poster`, controls: true, playsinline: true, preload: "none", "aria-label": R.name }) : null; film?.addEventListener("keydown", (e) => e.stopPropagation());
    const again = u ? "Apply it again" : "Use this style", main = busy ? el("div", { class: "lj-andamento" }, el("span", {}, busy.text), el("span", { class: "lj-medidor" }, el("i"))) : el("button", { type: "button", class: "btn primary lj-usar", onclick: () => use(R) }, again);
    box.append(el("div", { class: "lj-rola lj-ficha" },
      el("div", { class: `lj-cabeca${film ? "" : " so"}` }, film, el("div", {}, el("h3", {}, R.name), el("p", {}, item?.editor || summary(R)), main,
        res ? el("p", { class: "lj-feito", role: "status" }, res) : el("p", { class: "hint" }, u ? "This video uses this style. Applying it again puts every picture back in its place." : mine ? `Your footage stays yours: the ${plural(mine, "picture")} already in this video take the places of this style. One Cmd+Z undoes everything.` : "It changes captions, framing and transitions, and shows where pictures would go. One Cmd+Z undoes everything."),
        u ? el("div", { class: "lj-acoes" }, el("button", { type: "button", class: "btn tiny", onclick: () => setBinTab("captions") }, "Adjust the captions")) : null)),
      u ? places(R) : null,
      kinds.length ? el("div", { class: "lj-esquemas" }, kinds.map(([k, t]) => el("figure", {}, scheme(R, k, opts.card), el("figcaption", {}, t, el("span", {}, `${n[k]}×`))))) : null,
      cv, el("div", { class: "lj-compara" }, rhythm(R, theirs), el("p", {}, `This reference changes every ${secs(R.pace.every || 2)}${u || mine ? `. Your video changes every ${secs(M.fromProject("").pace.every)}.` : "."}`)),
      el("div", { class: "lj-partes" }, M.raw() ? el("div", { class: "lj-parte" }, el("label", {}, (() => { const i = el("input", { type: "checkbox", checked: opts.pauses }); i.addEventListener("change", () => { opts.pauses = i.checked; }); return i; })(), el("b", {}, "Pauses"), el("span", {}, "Your footage has no cuts yet: the silences between sentences go away first"))) : null, part("captions", "Captions", captionLine(R).replace(/^./, (x) => x.toUpperCase())), part("pictures", "Pictures", pictureLine(R).replace(/^./, (x) => x.toUpperCase()), [colours, entry]), part("pace", "Framing", paceLine(R)), part("transitions", "Transitions", joinLine(R))),
      R.titles?.length ? el("p", { class: "lj-obs" }, "It also uses a big title behind the speaker. That one isn't automatic: leave a note on the timeline and Claude makes it.") : null,
      !R.ref ? el("button", { type: "button", class: "lj-link lj-tirar", onclick: () => remove(R) }, "Remove this style") : null));
    if (cv) { const ws = G.sampleCue(), step = Math.max(1, Math.min(4, look.words || 3)), still = () => G.draw(cv, look, ws.slice(0, step), 9); still(); cv.addEventListener("pointerenter", () => { if (calm.matches) return; const t0 = performance.now(); let on = true; cv.addEventListener("pointerleave", () => { on = false; still(); }, { once: true }); const tick = () => { if (!on || !cv.isConnected) return; const t = (performance.now() - t0) / 1000, k = Math.floor(t / 1.3) % Math.max(1, Math.ceil(ws.length / step)); G.draw(cv, look, ws.slice(k * step, k * step + step), t % 1.3); requestAnimationFrame(tick); }; tick(); }); }
  }
  async function remove(R) { try { await api("estilos", { remove: R.id }); styles.delete(R.id); open = null; paint(); toast(`${R.name} left your styles`); } catch (e) { toast(e.message); } }

  /* ── Mais imagens: os momentos da fala que pedem uma ── */
  function places(R) {
    M.learn().then((news) => { if (news && open === R.id && view === "styles") paint(); }); const list = M.moments(R); if (!list.length) return null;
    return el("div", { class: "lj-momentos" }, el("h4", {}, "Good moments for more pictures"), el("ul", {}, list.map((m) => el("li", {}, el("button", { type: "button", class: "lj-hora", onclick: () => setTime(m.t + .02) }, clock(m.t)), el("span", {}, m.text), el("button", { type: "button", class: "btn tiny", onclick: () => { setTime(m.t + .02); pick = { ...m, id: R.id }; view = "files"; paint(); } }, "Choose picture")))));
  }
  /** Uma imagem clicada em Files já entra no jeito do estilo em uso, na agulha. Sem estilo, devolve false e ela entra inteira. */
  async function drop(media) {
    const R = styles.get(using()?.id), over = (t) => M.mains().find((c) => c.start <= t + 1e-3 && c.start + c.duration > t + 1e-3); let t = Math.round(state.time * projectFps()) / projectFps(), main = over(t);
    if (main && main.start + main.duration - t < .15) { t = Math.round((main.start + main.duration) * projectFps()) / projectFps(); main = over(t); }   // colado num corte: entra junto com ele
    if (!R?.pictures?.on || !main || media?.kind !== "image" || state.compCtx || busy) return false; pick = { t, d: Math.max(1.2, Math.min(3, R.pictures.seconds || 1.6)), id: R.id }; await settle(media, true); pick = null; return true;
  }
  async function settle(media, stay) {
    const want = pick, R = styles.get(want?.id); if (!media || !R) return; const gen = runtime.projectGen; busy = { id: R.id, f: .5, text: "Placing it" };
    try {
      if (!(media.width > 0)) await loadMediaMetadata(media); const map = await M.findFaces(); if (gen !== runtime.projectGen) return; let did = null;
      const ok = edit(() => { const c = newVisualClip(media.kind, media.name, "V2", {}); Object.assign(c, { mediaId: media.id, start: Math.round(want.t * projectFps()) / projectFps(), duration: Math.max(2, Math.round(want.d * projectFps())) / projectFps() }); if (media.kind === "video") c.props.volume = 0; project.clips.push(c); did = M.run(R, { ...opts, parts: { captions: opts.parts.captions, pictures: true }, only: c.id }, map); return did !== false; });
      busy = null; if (ok) { pick = null; if (!stay) view = "styles"; setTime(want.t + .3); toast("Picture placed. Cmd+Z undoes it"); }
    } catch (e) { toast(e.message); } finally { busy = null; paint(); }
  }

  /* ── Aplicar ── */
  async function use(R) {
    if (busy) return; if (state.compCtx) { toast("Go back to the main timeline first"); return; } if (!M.mains().length) { toast("Put your footage on the timeline first"); return; }
    const gen = runtime.projectGen, parts = { ...opts.parts }; if (!Object.values(parts).some(Boolean)) { toast("Choose at least one part of the style"); return; }
    busy = { id: R.id, f: .05, text: "Finding your face" }; paint();
    try {
      if (parts.captions && !G.spoken().length) { busy.text = "Listening to your video"; paint(); if (!(await G.listen((f) => { busy.f = f * .8; meter(); }))) { parts.captions = false; toast("No speech was found, so there are no captions"); } else await new Promise((r) => setTimeout(r, 50)); busy.text = "Finding your face"; }
      for (const c of M.pictures()) { const m = getMedia(c.mediaId); if (m && !(m.width > 0)) await loadMediaMetadata(m).catch(() => { }); }
      let spans = null; if (opts.pauses && M.raw()) { busy.text = "Finding the pauses"; paint(); spans = await M.pauses(); busy.text = "Finding your face"; paint(); }
      busy.f = .85; meter(); const map = await M.findFaces(); if (gen !== runtime.projectGen) throw new Error("Another video was opened. Nothing was changed there");
      let did = null; const ok = edit(() => { did = M.run(R, { ...opts, parts, spans }, map); return did !== false; }); busy = null;
      if (ok) { results.set(runtime.projectId + R.id, said(did)); toast(`Your video now has the style of ${R.name}. Cmd+Z undoes it`); }
    } catch (e) { toast(e.message); } finally { busy = null; paint(); }
  }
  /** O vídeo mudou de formato: o mesmo estilo, montado de novo na forma nova. Os ajustes de legenda da pessoa ficam. */
  function again(map) { const u = using(), R = u && styles.get(u.id); if (!R || !u.parts) return false; return M.run(R, { card: u.card || "#000000", entry: u.entry || null, parts: { ...u.parts }, keep: { ...G.now() } }, map) !== false; }
  function said(d) { const b = []; if (d.pauses) b.push(`${plural(d.pauses, "pause")} cut`); if (d.captions) b.push(plural(d.captions, "caption")); if (d.over) b.push(`${plural(d.over, "picture")} around you`); if (d.card) b.push(`${d.card} on a background`); if (d.full) b.push(`${d.full} full screen`); if (d.clips) b.push(`${plural(d.clips, "cut")} reframed`); if (d.joins) b.push(plural(d.joins, "transition")); return b.length ? `Done: ${b.join(", ")}.` : "Done."; }

  function meter() { const m = host && $1(".lj-medidor i", host); if (m && busy) m.style.transform = `scaleX(${busy.f.toFixed(3)})`; }
  let last = null;
  function paint() {
    if (state.binTab !== "refs") return; const list = els.libList, where = view + (open || ""), top = last === where ? $1(".lj-rola", list)?.scrollTop || 0 : 0; last = where; if (open && loaded && !styles.has(open)) open = null;
    const R = view === "styles" && open ? styles.get(open) : null, head = pick && view === "files" ? el("div", { class: "lj-topo" }, el("button", { type: "button", class: "btn tiny", onclick: () => { pick = null; view = "styles"; paint(); } }, "Back"), el("span", { class: "lj-conta" }, `A picture for “${pick.text}”`), el("button", { type: "button", class: "btn tiny", onclick: async () => { const f = await pickFilesForRelink({ accept: "image/*,video/*" }); if (f.length) settle((await importFiles(f.slice(0, 1)))[0]); } }, "From this Mac"))
      : R ? el("div", { class: "lj-topo" }, el("button", { type: "button", class: "btn tiny", onclick: () => { open = null; paint(); } }, "All styles")) : el("div", { class: "lj-topo" }, seg([["styles", "Styles"], ["files", "Files"]], view, (k) => { view = k; open = null; paint(); }, "References"));
    host = el("div", { class: "lj-aba" }, head); list.replaceChildren(host);
    if (view === "files") { const box = el("div", { class: "lj-rola" }); host.append(box); Lujan.drawFiles(box, pick ? async (m) => settle(await Lujan.useRef(m, null, 0, true)) : null); }
    else if (R) drawStyle(host, R); else if (!loaded) host.append(el("div", { class: "lj-vazio" }, el("p", {}, "Opening your styles"))); else drawList(host);
    $1(".lj-rola", host)?.scrollTo(0, top); meter();
  }
  const switched = onProjectSwitched; window.onProjectSwitched = function (...a) { const r = switched(...a); pick = null; naming = false; setTimeout(() => { remember(); paint(); }, 0); return r; };
  const back = restoreSnapshot; window.restoreSnapshot = function (j) { back(j); remember(); if (state.binTab === "refs") queueMicrotask(paint); };
  load();
  window.LujanEstilos = { paint, load, use, again, read, remember, drop, opts, get styles() { return styles; }, open(id) { open = id; view = "styles"; setBinTab("refs"); } };
})();
