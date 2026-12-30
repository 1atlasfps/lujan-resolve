/* Lujan Resolve: aplica o estilo de edição de um vídeo de referência no vídeo aberto.
   A receita (medidas da referência) vem de styles/<id>.json; aqui ela vira clipes normais da timeline:
   onde as imagens aparecem, quantas de cada vez, cartão de cor ou tela cheia, legendas, enquadramento e
   transições. Tudo é adaptado a este vídeo: o rosto da pessoa manda, e nenhum texto ou imagem cobre o rosto.
   A marca props.lj em cada clipe (over, card, full, backdrop) diz o que o estilo fez com ele. */
(function () {
  "use strict";
  const G = LujanLegendas, F = LujanFormato, C = FableCutCaptions, VIS = ["video", "image", "svg"], EPS = .02;
  const S = () => ({ w: project.width, h: project.height }), wide = () => project.width > project.height, end = (c) => c.start + c.duration;
  const clip01 = (v, a, b) => Math.max(a, Math.min(Math.max(a, b), v)), r1 = (v) => Math.round(v * 10) / 10, r4 = (v) => Math.round(v * 1e4) / 1e4, fr = (t) => r4(Math.round(t * projectFps()) / projectFps());
  const cut = (list, q) => { const a = [...list].sort((x, y) => x - y); return a.length ? a[Math.min(a.length - 1, Math.max(0, Math.round((a.length - 1) * q)))] : null; };
  const lum = (hex) => { const n = parseInt(String(hex || "#ffffff").slice(1, 7), 16); return .299 * (n >> 16) + .587 * (n >> 8 & 255) + .114 * (n & 255); };
  const num = (id) => +String(id).slice(1) || 0, isVideoLane = (id) => /^V\d+$/.test(id);

  /* ── O que existe na timeline ── */
  const mains = () => project.clips.filter((c) => c.track === "V1" && c.kind === "video" && c.disabled !== true).sort((a, b) => a.start - b.start);
  const length = () => Math.max(0, ...mains().map(end), ...G.caps().map(end));
  const twin = (a, b) => Math.abs(a.start - b.start) < .13 && Math.abs(end(a) - end(b)) < .13;
  function pictures() {   // imagens e trechos por cima da gravação; logos fixos e efeitos de luz ficam de fora
    const all = length(), up = project.clips.filter((c) => VIS.includes(c.kind) && c.track !== "V1" && c.props.lj !== "backdrop" && !(+c.props.blur >= 10) && !(c.props.blend && c.props.blend !== "normal") && !c.props.matte && !(all && c.duration > Math.max(12, all * .5)));
    return up.sort((a, b) => a.start - b.start || num(a.track) - num(b.track));
  }
  /** Fundos que só existiam para a imagem de cima: os nossos, e os borrados ou escuros feitos antes. */
  function backdrops(pics) {
    return project.clips.filter((c) => c.props.lj === "backdrop" || c.track !== "V1" && (c.kind === "adjust" && (+c.props.blur >= 10 || +(c.props.brightness ?? 100) <= 60) || VIS.includes(c.kind) && +c.props.blur >= 10) && pics.some((p) => twin(p, c)));
  }

  /** O que esconde a pessoa: imagem cheia, cartão, título em cena própria, fundo borrado ou escurecido. */
  const hides = () => { const Z = S(); return project.clips.filter((c) => c.kind === "comp" || ["full", "card", "backdrop"].includes(c.props.lj) || c.kind === "image" && F.fills(c, Z) || c.kind === "adjust" && c.duration < Math.max(12, length() * .5) && (+c.props.blur >= 10 || +(c.props.brightness ?? 100) <= 60)); };

  /* ── Rostos ── */
  const speed = (c) => +c.props.speed || 1, key = (t) => (Math.round(t * 2) / 2).toFixed(1);
  async function findFaces() {
    await F.learn();   // e o assunto de cada imagem, para as de tela cheia
    const ask = new Map(), step = clip01(length() / 280, .5, 2); for (const c of mains()) { const src = getMedia(c.mediaId)?.src; if (!src) continue; const list = ask.get(src) || []; for (let t = 0; t <= c.duration + .01; t += step) list.push(+c.in + t * speed(c)); ask.set(src, list); }
    const out = new Map(); for (const [src, all] of ask) for (let i = 0; i < all.length; i += 300) { try { out.set(src, { ...(out.get(src) || {}), ...(await LJ.api("rostos", { src, times: all.slice(i, i + 300) })).faces }); } catch (e) { console.warn("rostos", e.message); } } return out;
  }
  function faceIn(map, c, t) {   // o rosto no próprio arquivo, de 0 a 1
    const f = map.get(getMedia(c.mediaId)?.src); if (!f) return null; const at = +c.in + (t - c.start) * speed(c);
    for (const d of [0, .5, -.5, 1, -1, 1.5, -1.5, 2, -2]) { const b = f[key(at + d)]; if (b) return { x: b[0], y: b[1], w: b[2], h: b[3] }; } return null;
  }
  function onScreen(c, f, t) {   // o mesmo rosto na tela, em pontos do vídeo
    const Z = S(), b = F.base(c, Z), k = t - c.start, s = kfChannel(c, "scale", k, +c.props.scale || 1), x = kfChannel(c, "x", k, +c.props.x || 0), y = kfChannel(c, "y", k, +c.props.y || 0);
    const w = f.w * b.w * s, h = f.h * b.h * s, cx = Z.w / 2 + x + (f.x + f.w / 2 - .5) * b.w * s, cy = Z.h / 2 + y + (f.y + f.h / 2 - .5) * b.h * s;
    return { l: cx - w / 2, r: cx + w / 2, t: cy - h / 2, b: cy + h / 2, w, h, cx, cy };
  }
  /** Todos os lugares por onde o rosto passa numa tomada. */
  const seenAt = (map, c, t) => { const f = faceIn(map, c, t); return f ? onScreen(c, f, t) : null; };
  const boxes = (map, c) => { const l = [], times = [end(c) - .02]; for (let t = c.start + .01; t < end(c); t += .25) times.push(t); for (const t of times) { const q = seenAt(map, c, t); if (q) l.push(q); } return l; };
  /** Onde o rosto passa entre a e b (com q < 1 os extremos raros não contam). */
  function reach(map, a, b, q = 1) {
    const all = []; for (const c of mains()) for (let t = Math.max(a, c.start) + .01; t < Math.min(b, end(c)); t += .5) { const f = faceIn(map, c, t); if (f) all.push(onScreen(c, f, t)); }
    if (!all.length) return null; const p = 1 - q; return { l: cut(all.map((f) => f.l), p), r: cut(all.map((f) => f.r), q), t: cut(all.map((f) => f.t), p), b: cut(all.map((f) => f.b), q), h: cut(all.map((f) => f.h), .5), w: cut(all.map((f) => f.w), .5) };
  }

  /* ── Legendas: da receita para o motor de texto ── */
  const ANIMS = new Set(["none", "typewriter", "word-appear", "word-pop", "word-slide", "karaoke", "highlight"]), CASE = { upper: "uppercase", lower: "lower" };
  function looks(R, o = {}) {
    const c = R.captions, side = C.side(R.frame?.[0] || 1080, R.frame?.[1] || 1920) / (R.frame?.[0] || 1080), card = o.card || "#000000", out = {};
    const make = (v, kind) => {
      if (v.look) return { ...v.look, key: "ref:" + R.id, label: R.name, props: { ...v.look.props } };
      const serif = /times|georgia|didot|bodoni|baskerville|garamond|playfair/i.test(v.font), color = kind === "card" && o.card !== "blur" ? G.ink(card) : kind === "picture" || kind === "card" || o.spot?.light ? "#ffffff" : v.color, dark = lum(color) < 90;
      const props = { font: v.font, weight: v.weight || 700, italic: !!v.italic, letterSpacing: serif || v.weight < 600 ? 0 : -1, color, uppercase: v.case === "upper", textShadow: 0, halo: dark || v.box || kind === "card" ? 0 : 42, textAnim: ANIMS.has(v.anim) ? v.anim : "none" };
      if (v.box) Object.assign(props, { bgColor: v.box.color || v.box, bgOpacity: 1, bgRadius: 5 }); if (v.accent && v.anim === "highlight") props.highlightColor = v.accent;
      const words = v.words || 3; return { key: "ref:" + R.id, label: R.name, hint: "The captions of this reference", accent: v.box ? "bgColor" : null, lines: words > 4 ? 2 : 1, size: v.size / side, x: Math.abs(v.x || 0) < .03 ? 0 : v.x, y: v.y, free: true, maxDur: Math.max(1.6, (v.seconds || .7) * 3.2), words, spread: !!v.spread, lower: v.case === "lower", glyph: G.glyph(props), props };
    };
    out.person = make(c, "person"); if (o.spot) Object.assign(out.person, { x: o.spot.x, y: o.spot.y, free: true });
    if (o.spot?.under && !c.look && !c.box) { const p = out.person.props; p.weight = Math.max(600, p.weight); if (p.halo) p.halo = 62; out.person.glyph = G.glyph(p); }   // sobre a roupa, letra fina some
    for (const kind of ["picture", "card"]) { out[kind] = make(c.look && !c.over?.[kind] ? c : { ...c, ...(c.over?.[kind] || { x: 0, y: kind === "card" ? -.277 : 0 }) }, kind); if (wide() && kind === "card") out[kind].y = Math.min(out[kind].y, -.33); }
    if (!c.keys) out.keyless = true; if (c.keys) out.key = { ...G.KEY, ...c.keys, props: { ...G.KEY.props, ...c.keys.props } };
    return out;
  }
  /** Trechos em que uma imagem cheia ou um cartão toma a tela: ali a legenda muda de lugar e de cor. */
  function takeovers() {
    const out = []; for (const c of project.clips.filter((x) => ["full", "card"].includes(x.props.lj)).sort((a, b) => a.start - b.start)) { const p = out[out.length - 1]; if (p && p.mode === c.props.lj && c.start < p.b - EPS) p.b = Math.max(p.b, end(c)); else out.push({ a: c.start, b: end(c), mode: c.props.lj }); }
    return out;
  }
  const sheet = () => { const segs = takeovers(); return (w) => { const on = segs.find((s) => (w.s >= s.a - .04 || w.s >= s.a - .25 && (w.s + w.e) / 2 >= s.a) && w.s < s.b - .02); const next = segs.find((s) => s.a > w.s), rest = next ? { until: next.a } : {};
    if (on && (on.b - w.s < .07 || w.e > on.b + .02 && on.b - w.s < .25)) return { ...rest, from: on.b };   // começou no fim da imagem: já é da próxima cena
    return on ? { kind: on.mode === "full" ? "picture" : "card", until: on.b, from: on.a } : rest; }; };
  function register(R, o) { const set = looks(R, o); Object.defineProperty(set, "at", { get: sheet }); G.extra.set("ref:" + R.id, set); return set; }

  /** Onde a legenda fica quando a pessoa está na tela: como na referência, se não encostar no rosto. */
  function spot(R, map) {
    const L = looks(R).person, Z = S(), m = C.metrics(L, Z.w, Z.h), half = m.lines * m.fontSize * .62, words = Math.min(L.words, 6), text = Math.min(Z.w * .84, words / m.lines * 6.4 * L.glyph * m.fontSize), f = reach(map, 0, Infinity, .92);
    const x = Z.w * (L.x || 0), y = Z.h * (R.captions.look && !L.free ? C.drop(L.y, Z.w, Z.h) : L.y), size = { half, text }; if (!f) return { x: x / Z.w, y: wide() ? C.drop(y / Z.h, Z.w, Z.h) : y / Z.h, ...size };
    const side = f.w * .08, hit = (cx, cy) => cx + text / 2 > f.l - side - Z.w / 2 && cx - text / 2 < f.r + side - Z.w / 2 && cy + half > f.t - f.h * .3 - Z.h / 2 && cy - half < f.b + Z.h * .012 - Z.h / 2;
    if (!hit(x, y)) return { x: x / Z.w, y: y / Z.h, ...size };
    if (Math.abs(L.x || 0) > .08) for (const s of L.x > 0 ? [1, -1] : [-1, 1]) { const room = s > 0 ? Z.w * .97 - f.r - side : f.l - side - Z.w * .03; if (room >= text) { const cx = (s > 0 ? f.r + side + room / 2 : Z.w * .03 + room / 2) - Z.w / 2; return { x: r4(cx / Z.w), y: L.y, ...size }; } }
    return { x: 0, y: r4(Math.min(Z.h * (wide() ? .9 : .8) - half, f.b + Z.h * .022 + half) / Z.h - .5), light: lum(L.props.color) < 90, under: true, ...size };   // embaixo do queixo
  }

  /** Nenhuma legenda encosta no rosto: a tomada sobe o que faltar (ou desce, se a legenda fica em cima da cabeça). */
  function clear(map, cap) {
    const Z = S(); if (!(cap.half > 0) || isTrackLocked("V1")) return; const mid = Z.h / 2 + cap.y * Z.h, cx = Z.w / 2 + cap.x * Z.w, far = Z.h * .012;
    for (const c of mains()) {
      if (isClipLocked(c)) continue; const f = boxes(map, c).filter((q) => q.l < cx + cap.text / 2 && q.r > cx - cap.text / 2); if (!f.length) continue;
      F.slide(c, Z, 0, mid > cut(f.map((q) => q.cy), .5) ? Math.min(0, mid - cap.half - far - Math.max(...f.map((q) => q.b))) : Math.max(0, mid + cap.half + far - Math.min(...f.map((q) => q.t - q.h * .3))));
    }
  }

  /** Onde nenhuma tomada pôde subir mais e o queixo ainda chega à legenda, é a legenda que desce um pouco (no vídeo todo, para não pular). */
  function lower(map, cap) {
    if (!cap.under) return; const Z = S(), mid = Z.h / 2 + cap.y * Z.h, cx = Z.w / 2 + cap.x * Z.w; let miss = 0;
    for (const c of mains()) for (const q of boxes(map, c)) if (q.l < cx + cap.text / 2 && q.r > cx - cap.text / 2) miss = Math.max(miss, q.b + Z.h * .012 - (mid - cap.half));
    if (miss > 1) cap.y = r4(Math.max(mid, Math.min(Z.h * (wide() ? .9 : .84) - cap.half, mid + Math.min(miss, Z.h * .06))) / Z.h - .5);
  }

  /** Quanto a tomada ainda pode subir sem mostrar a borda de baixo. Só quando a gravação é mais alta que o quadro (um 9:16 dentro do 4:3). */
  function slack(c) {
    const Z = S(), b = F.base(c, Z); if (!b || b.h < Z.h * 1.1 || isClipLocked(c) || isTrackLocked("V1")) return 0; const k = c.keyframes || {};
    return Math.max(0, Math.min(...[0, ...(k.y || []).map((q) => q.t), ...(k.scale || []).map((q) => q.t)].map((t) => kfChannel(c, "y", t, +c.props.y || 0) + (b.h * kfChannel(c, "scale", t, +c.props.scale || 1) - Z.h) / 2)));
  }
  const height = (c) => JSON.stringify([c.props.y, c.keyframes?.y || null]);
  /** Desfaz a subida feita por above, se ninguém mexeu na tomada depois. */
  function down() {
    for (const c of mains()) { const u = c.props.ljUp; if (!u || isClipLocked(c)) continue; if (height(c) === u.at) { c.props.y = u.y; if (u.k) (c.keyframes ||= {}).y = JSON.parse(u.k); else if (c.keyframes) delete c.keyframes.y; } delete c.props.ljUp; }
  }
  /** Instante a instante, já com as legendas no lugar: onde um texto ainda encosta no rosto, a tomada sobe o que falta. */
  function above(map) {
    if (!isTrackLocked("V1")) down(); const Z = S(), over = hides(), texts = project.clips.filter((c) => c.kind === "text").map((c) => ({ c, ...G.block(c) })); if (isTrackLocked("V1")) return;
    for (const c of mains()) {
      if (isClipLocked(c)) continue; let d = 0; const times = [end(c) - .01]; for (let t = c.start + .01; t < end(c); t += .1) times.push(t); for (const t of times) {
        const now = texts.filter((x) => x.c.start <= t && end(x.c) > t); if (!now.length || over.some((o) => o.start <= t && end(o) > t)) continue; const f = seenAt(map, c, t); if (!f) continue;
        for (const x of now) { const cy = Z.h / 2 + (+x.c.props.y || 0), cx = Z.w / 2 + (+x.c.props.x || 0); if (cy > f.cy && Math.abs(cx - f.cx) < (x.w + f.w * .85) / 2) d = Math.max(d, f.b - (cy - x.h - Z.h * .008)); }
      }
      if (d > 2) { const u = { y: c.props.y, k: c.keyframes?.y ? JSON.stringify(c.keyframes.y) : null }; F.slide(c, Z, 0, -d); c.props.ljUp = { ...u, at: height(c) }; }
    }
  }

  /* ── Gravação crua: as pausas entre as frases saem primeiro ── */
  const raw = () => { const m = mains(); return m.length > 0 && length() / m.length > 7 && m.some((c) => +(c.props.volume ?? 1) > 0 || withLinked([c]).length > 1); };
  /** Trechos sem fala, pelo som e pelas palavras já ouvidas. O limite do que é silêncio se ajusta ao barulho da sala. */
  async function pauses() {
    const list = mains(), sound = speechGroups(list).flat().filter(clipRenders), ranges = list.map((c) => [c.start, end(c)]), all = ranges.reduce((a, r) => a + r[1] - r[0], 0); if (!sound.length || !all) return [];
    const level = await roomLevel(sound); if (level == null) return [];
    const voice = await voiceRegions(sound, level, FableCutSilence.MIN_SOUND, new Set()); if (!voice.length) return [];
    // uma palavra dita baixinho, que o som não acusou, também fica: protege o tempo que ela leva para ser dita
    const loud = FableCutSilence.union(voice), heard = (a, b) => loud.reduce((n, [s, e]) => n + Math.max(0, Math.min(b, e) - Math.max(a, s)), 0);
    const words = G.spoken().map((w) => [w.s, w.s + Math.max(.06, Math.min(w.e - w.s, .1 + .055 * w.w.length))]).filter(([a, b]) => heard(a - .1, b + .1) < Math.min(.12, (b - a) * .6));
    const spans = FableCutSilence.silentSpans([...voice, ...words], ranges, { minSilence: .36, padding: .07, fps: projectFps() }), said = G.spoken().map((w) => (w.s + Math.min(w.e, w.s + .16 + .075 * w.w.length)) / 2), out = [];
    // pedacinhos sem nenhuma palavra entre duas pausas (respiro, clique), no começo ou no fim, saem junto
    for (const [a, b] of FableCutSilence.union(ranges)) {
      const own = spans.filter((s) => s.from >= a - EPS && s.to <= b + EPS); if (!own.length) continue; let last = null; const empty = (p, q) => q - p < .6 && !said.some((t) => t > p && t < q);
      own.forEach((s) => { const from = last ? last.to : a; if (empty(from, s.from)) { if (last) last.to = s.to; else out.push(last = { from: a, to: s.to }); } else out.push(last = { ...s }); }); if (last && empty(last.to, b)) last.to = b;
    }
    return out;
  }
  /** Volume que separa a voz do silêncio desta sala: fica entre o chão de ruído e a fala. Sem diferença clara (música, muito barulho), não corta nada. */
  async function roomLevel(sound) {
    const db = []; for (const c of sound) {
      const m = getMedia(c.mediaId); let buf; try { buf = m && await getAudioBuffer(m); } catch { continue; } if (!buf) continue;
      const a = clamp(Math.floor(c.in * buf.sampleRate), 0, buf.length), b = clamp(Math.ceil(mediaTimeAt(c, end(c)) * buf.sampleRate), a, buf.length), chs = []; for (let ch = 0; ch < buf.numberOfChannels; ch++) chs.push(buf.getChannelData(ch).subarray(a, b));
      const env = FableCutDucking.rmsEnvelope(FableCutLoudness.routeChannels(chs, c.props || {}), buf.sampleRate), gain = dbToGain(clipGainDb(c)) * clamp(+(c.props?.volume ?? 1), 0, VOL_MAX); for (let i = 0; i < env.length; i++) db.push(20 * Math.log10(Math.max(1e-5, env[i] * gain)));
    }
    if (db.length < 40) return null; db.sort((p, q) => p - q); const floor = cut(db, .04), talk = cut(db, .6); return talk - floor < 12 ? null : clip01(floor + (talk - floor) * .62, -60, -16);
  }
  function cutPauses(spans) {
    const words = G.spoken(), gone = (t) => spans.reduce((a, s) => a + clip01(t - s.from, 0, s.to - s.from), 0); G.hold(words.map((w) => { const s = r4(w.s - gone(w.s)); return { ...w, s, e: Math.max(r4(w.e - gone(w.e)), r4(s + .05)) }; }));   // nenhuma palavra se perde no corte
    const aim = [...state.untargetedTracks]; state.untargetedTracks.clear(); let n = 0; try { for (const s of [...spans].sort((a, b) => b.from - a.from)) if (!EDIT.liftRange(s.from, s.to, true)) n++; } finally { aim.forEach((t) => state.untargetedTracks.add(t)); }
    for (const c of mains()) for (const x of withLinked([c])) { const a = fr(x.start), b = fr(end(x)); if (Math.abs(a - x.start) < .002) x.start = a; if (Math.abs(b - end(x)) < .002) x.duration = r4(b - x.start); }   // sem restos de arredondamento: tudo em quadros inteiros
    return n;
  }

  /* ── Ritmo: enquadramento em volta do rosto, mais perto ou mais longe a cada corte ── */
  /** Os cortes que um estilo abriu só para mudar o enquadramento somem quando outro estilo entra. */
  function rejoin() {
    const follows = (a, b) => a !== b && a.mediaId === b.mediaId && a.track === b.track && speed(a) === speed(b) && Math.abs(end(a) - b.start) < EPS && Math.abs(+a.in + a.duration * speed(a) - b.in) < EPS * 2;
    for (const c of mains().filter((c) => c.props.ljCut).reverse()) {
      const team = withLinked([c]), before = team.map((x) => project.clips.find((p) => follows(p, x))), sound = (x) => x.kind === "audio" && Object.keys(x.keyframes || {}).length; delete c.props.ljCut;
      if (before.some((p) => !p || p.transitionOut) || c.transitionIn || [...team, ...before].some(sound)) continue;
      team.forEach((x, i) => { before[i].duration = r4(end(x) - before[i].start); if (x.props.fadeOut != null) before[i].props.fadeOut = x.props.fadeOut; }); const gone = new Set(team.map((x) => x.id)); project.clips = project.clips.filter((x) => !gone.has(x.id));
    }
  }
  function pace(R, map) {
    rejoin();
    const Z = S(), P = R.pace, lev = P.punch?.length > 1 ? P.punch.map((v) => v / P.punch[0]) : [1], every = clip01(P.every || 2, 1, 6), words = lev.length > 1 ? G.spoken() : [];
    if (lev.length > 1) for (const c of mains()) {   // uma tomada longa ganha cortes de enquadramento onde começa uma palavra
      if (c.duration < every * 1.8) continue; const stop = end(c), times = []; for (let t = c.start + every; t < stop - every * .6;) { const w = words.filter((x) => Math.abs(x.s - t) < every * .45).sort((a, b) => Math.abs(a.s - t) - Math.abs(b.s - t))[0], at = fr(w ? w.s : t); times.push(at); t = at + every; }
      for (const t of times.reverse()) { EDIT.splitAt(t, [c]); const piece = mains().find((x) => Math.abs(x.start - t) < EPS); if (piece) piece.props.ljCut = true; }
    }
    const mid = (all) => ({ x: cut(all.map((f) => f.x + f.w / 2), .5), y: cut(all.map((f) => f.y + f.h / 2), .5), h: cut(all.map((f) => f.h), .5) }), list = mains().map((c) => { const all = []; for (let t = c.start + .01; t < end(c); t += .5) { const f = faceIn(map, c, t); if (f) all.push(f); } const third = Math.max(1, Math.round(all.length / 3)); return { c, b: F.base(c, Z), f: all.length ? mid(all) : null, from: all.length > 2 ? mid(all.slice(0, third)) : null, to: all.length > 2 ? mid(all.slice(-third)) : null }; });
    const need = list.filter((q) => q.f && q.b).map((q) => Z.w / (q.b.w * Math.max(.3, 1 - 2 * Math.abs(q.f.x - .5)))), first = !need.length ? 1 : wide() ? clip01(cut(need, .3), 1, 1.06) : clip01(cut(need, .7), 1.04, 1.24), order = [[0], [0], [0, 1], [0, 2, 1], [0, 2, 1, 3]][Math.min(4, lev.length)], pops = (R.pictures?.places || []).length > 0;
    let k = 0, last = -Infinity; for (const { c, b, f, from, to } of list) {
      if (!b) continue; if (c.start - last >= every * .75) { if (last > -Infinity) k++; last = c.start; }
      let s = first * lev[order[k % order.length] % lev.length]; if (f) s = Math.min(s, Math.max(1, Z.h * (wide() ? .62 : .4) / (f.h * b.h))); s = Math.min(s, Math.max(1.2, 1.3 * (getMedia(c.mediaId)?.width || Z.w) / b.w));   // nem rosto grande demais, nem imagem esticada
      const old = c.keyframes || {}; for (const n of ["x", "y", "scale"]) delete old[n]; c.keyframes = old; Object.assign(c.props, { fit: "cover", scale: r4(s), x: 0, y: 0 }); if (!f) continue;
      const up = Math.max(wide() ? Z.h * -.48 + f.h * b.h * s * .92 : -Infinity, F.face(Z)) + (pops && !wide() ? Math.min(0, Z.h * .005 - f.h * b.h * s / 2 - F.face(Z)) : 0), X = (b.w * s - Z.w) / 2, Y = (b.h * s - Z.h) / 2;
      const spot = (q) => [r1(clip01(-(q.x - .5) * b.w * s, -X, X)), r1(clip01(up - (q.y - .5) * b.h * s, -Y, Y))]; [c.props.x, c.props.y] = spot(f);
      if (from && Math.hypot((to.x - from.x) * b.w * s, (to.y - from.y) * b.h * s) > Z.w * .06) { const a = spot(from), z = spot(to); [c.props.x, c.props.y] = a; ["x", "y"].forEach((n, i) => { if (Math.abs(a[i] - z[i]) > 4) c.keyframes[n] = [{ t: 0, v: a[i] }, { t: r4(c.duration), v: z[i], ease: "ease-in-out" }]; }); }   // a pessoa anda dentro da tomada: o quadro vai junto, devagar
      if (P.push) c.keyframes.scale = [{ t: 0, v: r4(s) }, { t: r4(c.duration), v: r4(s * (1 + P.push)), ease: "linear" }];
    }
    return list.length;
  }

  /* ── Imagens ── */
  const aspect = (c) => { const b = F.base(c, S()); return b ? b.w / b.h : 1; };
  function fresh(c) { if (c.props.ljDur) { c.duration = c.props.ljDur; delete c.props.ljDur; } }
  function piles(R, pics) {   // imagens que aparecem uma atrás da outra ficam juntas na tela, como na referência
    const P = R.pictures, most = Math.max(1, P.pile || 1), near = Math.max(2.6, (P.seconds || 1.5) * 1.7), out = [];
    for (const c of pics) { const p = out[out.length - 1], z = p?.list[p.list.length - 1]; if (z && p.list.length < most && c.start - z.start <= near && c.start - end(z) <= 1) p.list.push(c); else out.push({ list: [c] }); }
    for (const [i, p] of out.entries()) { const next = out[i + 1]?.list[0]; p.a = p.list[0].start; p.b = Math.max(...p.list.map(end)); if (next && p.b > next.start) p.b = next.start; }
    return out;
  }
  /** O espaço livre em volta da pessoa durante a pilha: embaixo do queixo, ou dos lados do rosto. */
  function room(p, map, cap) {
    const Z = S(), f = reach(map, p.a, p.b), top = Z.h / 2 + cap.y * Z.h - cap.half, bottom = Z.h / 2 + cap.y * Z.h + cap.half, low = Z.h * (wide() ? .95 : .87);
    if (!f) return { under: [Z.w * .05, Math.max(Z.h * .5, cap.y > -.05 ? bottom + Z.h * .012 : 0), Z.w * .95, low] };
    const chin = f.b + Z.h * .015, y0 = bottom > chin - Z.h * .02 ? Math.max(chin, bottom + Z.h * .012) : chin, under = [Z.w * .05, y0, Z.w * .95, low]; if (!wide() && low - y0 >= Z.h * .165) return { under };
    const hair = f.w * .16, foot = Math.abs(cap.x) < .1 && cap.y > 0 ? Math.min(low, top - Z.h * .015) : low, L = [Z.w * .025, Z.h * .07, f.l - hair, foot], Q = [f.r + hair, Z.h * .07, Z.w * .975, foot], sides = [L, Q].filter((q) => q[2] - q[0] >= Z.w * .19 && !(Math.abs(cap.x) > .1 && (cap.x > 0) === (q === Q)));
    if (sides.length) return { sides: sides.sort((a, b) => (b[2] - b[0]) - (a[2] - a[0])) }; return low - y0 >= Z.h * .165 ? { under } : null;
  }
  function chooseModes(R, list, map, cap, kept) {
    const n = R.pictures.count || {}, all = (n.over || 0) + (n.full || 0) + (n.card || 0) || 1, share = { over: (n.over || 0) / all, full: (n.full || 0) / all, card: (n.card || 0) / all }, given = { over: 0, full: 0, card: 0 }, R0 = project.width / project.height;
    const loss = (p) => { const r = aspect(p.list[0]); return 1 - Math.min(r, R0) / Math.max(r, R0); };
    for (const [i, p] of list.entries()) {
      p.room = share.over ? room(p, map, cap) : null; const was = kept?.(p); if (was && was !== "backdrop") { p.mode = was === "full" && p.list.length > 1 ? (p.room ? "over" : "card") : was; given[p.mode] = (given[p.mode] || 0) + 1; continue; } const can = { over: !!p.room, full: p.list.length === 1, card: true }, kinds = ["over", "full", "card"].filter((k) => can[k] && share[k] > 0);
      p.mode = i === 0 && R.pace?.opens === "picture" && p.a < 3 && can.full && share.full > 0 ? "full" : p.list.length > 1 && can.over && share.over > 0 ? "over" : kinds.sort((a, b) => (share[b] * (i + 1) - given[b]) - (share[a] * (i + 1) - given[a]))[0] || (can.full ? "full" : "card"); given[p.mode]++;
    }
    if (!kept) for (let i = 1; i < list.length; i++) if (list[i].mode === "full") for (const j of [i - 1, i + 1]) {   // a tela cheia fica com a imagem que perde menos nas bordas
      const a = list[i], b = list[j]; if (!b || j === 0 || b.mode === "full" || b.list.length > 1 || loss(a) - loss(b) < .18 || b.mode === "over" && !a.room) continue; a.mode = b.mode; b.mode = "full"; break;
    }
  }
  function enter(c, R, first) {
    const kind = { cut: null, pop: "pop", fade: "fade", slide: "slide-up", zoom: "zoom" }[R.pictures.entry]; delete c.transitionOut; if (kind && first) c.transitionIn = { type: kind, duration: clip01(R.pictures.entrySeconds || .22, .1, .5) }; else delete c.transitionIn;
  }
  const still = (c) => { const k = c.keyframes || {}; for (const n of ["x", "y", "scale", "opacity"]) delete k[n]; c.keyframes = k; };
  function put(c, cx, cy, w, mode) {   // largura w na tela, centro em (cx, cy)
    const Z = S(); still(c); c.props.fit = "contain"; const b = F.base(c, Z); Object.assign(c.props, { scale: r4(w / b.w), x: r1(cx - Z.w / 2), y: r1(cy - Z.h / 2), opacity: 1, cornerRadius: 0, dropShadow: mode === "over" ? 42 : 0, lj: mode });
  }
  function fit(area, r, mw, mh) { let w = Math.sqrt(area * r), h = w / r; const q = Math.min(1, mw / w, mh / h); return [w * q, h * q]; }
  function placeOver(p, R) {
    const Z = S(), P = R.pictures.places?.length ? R.pictures.places : [[.18, .54, .34, .25], [.46, .68, .34, .24], [.66, .58, .27, .22]], n = p.list.length, mid = (q) => q[1] + q[3] / 2, tops = P.slice(0, n).map(mid), lo = Math.min(...tops), hi = Math.max(...tops);
    p.list.forEach((c, k) => {
      const q = P[k % P.length], r = aspect(c);
      if (p.room.under) {
        const [x0, y0, x1, y1] = p.room.under, rw = x1 - x0, rh = y1 - y0, [w, h] = fit(q[2] * q[3] * Z.w * Z.h * (n === 1 ? 1.5 : 1), r, rw * (n === 1 ? .84 : .6), rh * (n === 1 ? 1 : .84));
        const cx = (n === 1 ? .5 + (q[0] + q[2] / 2 - .5) * .35 : q[0] + q[2] / 2) * Z.w, cy = n === 1 ? y0 + rh / 2 : y0 + h / 2 + (hi > lo ? (mid(q) - lo) / (hi - lo) : .5) * (rh - h);
        put(c, clip01(cx, x0 + w / 2, x1 - w / 2), clip01(cy, y0 + h / 2, y1 - h / 2), w, "over");
      } else {
        const sd = p.room.sides, [x0, y0, x1, y1] = sd[k % sd.length], rw = x1 - x0, rh = y1 - y0, row = Math.floor(k / sd.length), rows = Math.ceil((n - k % sd.length) / sd.length), [w, h] = fit(rw * rh * .8, r, rw, rh / rows * (rows > 1 ? .94 : .8));
        put(c, x0 + rw / 2, y0 + rh * ((row + .5) / rows) + (rows === 1 ? rh * (k % 2 ? .1 : -.06) : 0), w, "over");
      }
    });
  }
  function placeCard(p, R, cap) {
    const Z = S(), P = R.pictures.card?.places?.length ? R.pictures.card.places : [[.14, .29, .7, .42], [.42, .56, .52, .39]], n = p.list.length, top = Math.max(Z.h * .1, Z.h / 2 + cap.y * Z.h + cap.half + Z.h * .02), low = Z.h * (wide() ? .94 : .86);
    p.list.forEach((c, k) => { const q = P[k % P.length], [w, h] = fit(q[2] * q[3] * Z.w * Z.h * (wide() ? 1.15 : 1), aspect(c), Z.w * (n === 1 ? .88 : .64), (low - top) * (n === 1 ? 1 : .7)); put(c, clip01((n === 1 ? .5 : q[0] + q[2] / 2) * Z.w, w / 2 + Z.w * .04, Z.w * .96 - w / 2), clip01((q[1] + q[3] / 2) * Z.h, top + h / 2, low - h / 2), w, "card"); });
  }
  function placeFull(p, R, i) {
    const c = p.list[0], Z = S(), z = clip01(R.pictures.fullZoom || 0, 0, .5); c.props.lj = "full"; c.props.dropShadow = 0; c.props.cornerRadius = 0; if (F.fills(c, Z)) return;   // já estava enquadrada: fica como estava
    still(c); c.props.opacity = 1; const far = z > .02 ? 1 + z : 1; F.aim(c, Z, i % 2 ? far : 1, i % 2 ? 1 : far);
  }
  function backdrop(p, colour) {
    const Z = S(), c = colour === "blur" ? newVisualClip("adjust", "Blurred background", "V2", { blur: 34, brightness: 42, saturation: 190 }) : newVisualClip("shape", "Card", "V2", { shapes: Motion.normalizeShapes([{ type: "rect", w: Z.w + 40, h: Z.h + 40, radius: 0, fill: colour }]) });
    return Object.assign(c, { start: p.a, duration: r4(p.b - p.a), props: { ...c.props, lj: "backdrop" } });
  }
  /** Reorganiza as faixas: gravação, fundo, imagens, o resto, legendas em cima. Devolve a faixa das legendas. */
  function lanes(list, cards, low) {
    const isPic = new Set(list.flatMap((p) => p.list.map((c) => c.id))), caps = new Set(G.caps().map((c) => c.id)), stay = project.clips.filter((c) => c.props.lj === "backdrop"), rest = project.clips.filter((c) => isVideoLane(c.track) && c.track !== "V1" && !isPic.has(c.id) && !caps.has(c.id) && !stay.includes(c)), lanesOf = (l) => [...new Set(l.map((c) => c.track))].sort((a, b) => num(a) - num(b));
    let n = 2; const go = new Map(), move = (l) => { for (const t of lanesOf(l)) go.set(t, "V" + n++); return l; }, below = move(rest.filter((c) => num(c.track) < low)); const map1 = new Map(go); go.clear();
    const back = cards.length || stay.length ? "V" + n++ : null, base = n, tall = Math.max(0, ...list.map((p) => p.list.length)); n += tall; const above = move(rest.filter((c) => num(c.track) >= low)), map2 = new Map(go); go.clear(); const words = G.caps(); move(words); const map3 = new Map(go), first = words.length ? null : "V" + n++;
    for (let guard = 0; guard < 20 && !TRACKS.some((t) => t.id === "V" + (n - 1)); guard++) if (!addTimelineTrack("video")) throw new Error("no more tracks");
    for (const t of new Set([...lanesOf(rest), ...lanesOf(words), ...list.flatMap((p) => p.list.map((c) => c.track))])) if (isTrackLocked(t)) { toast(`${t} is locked. Unlock it first`); return false; }
    for (let i = 2; i < n; i++) if (isTrackLocked("V" + i)) { toast(`V${i} is locked. Unlock it first`); return false; }
    for (const c of below) c.track = map1.get(c.track); for (const c of above) c.track = map2.get(c.track); for (const c of words) c.track = map3.get(c.track); for (const p of list) p.list.forEach((c, k) => { c.track = "V" + (base + k); }); for (const c of stay) c.track = back; for (const c of cards) { c.track = back; project.clips.push(c); }
    return first || true;
  }

  /* ── Transições ── */
  const JOIN = { flash: "flash", fade: "dip-black", blend: "cross", zoom: "cross-zoom", whip: "whip", slide: "slide-left", glitch: "glitch" };
  function joins(R) {
    const list = mains(); for (const c of list) { delete c.transitionIn; delete c.transitionOut; } const soft = Object.entries(R.transitions?.kinds || {}).filter(([k, n]) => k !== "cut" && n > 0 && JOIN[k]), total = soft.reduce((a, [, n]) => a + n, 0); if (!total || list.length < 3) return 0;
    const want = clip01(Math.round(total / Math.max(10, R.duration || 60) * length()), 1, 4), words = G.spoken(), covered = project.clips.filter((c) => ["full", "card"].includes(c.props.lj)), at = [];
    for (let i = 1; i < list.length; i++) { const c = list[i], a = list[i - 1]; if (c.start < 3 || c.start > length() - 2 || Math.abs(end(a) - c.start) > .05 || covered.some((p) => c.start > p.start - .1 && c.start < end(p) + .1)) continue; const w = words.find((x) => x.s >= c.start - .1), k = w ? words.indexOf(w) : -1, prev = words[k - 1]; at.push({ c, a, score: (w && /^\p{Lu}/u.test(w.w) ? 1.2 : 0) + (prev && /[.!?]$/.test(prev.w) ? 1 : 0) + (prev && w ? Math.min(1, (w.s - prev.e) * 2) : 0) }); }
    const picked = []; for (const q of at.sort((x, y) => y.score - x.score)) { if (picked.length >= want) break; if (q.score < .9) continue;   // só onde começa uma ideia nova
      if (picked.every((p) => Math.abs(p.c.start - q.c.start) > length() / (want + 1) * .6)) picked.push(q); }
    const bag = soft.flatMap(([k, n]) => Array(n).fill(k)); picked.sort((x, y) => x.c.start - y.c.start).forEach((q, i) => {
      const same = q.a.mediaId === q.c.mediaId, kind = JOIN[bag[i % bag.length]], type = kind === "cross" && same ? "dip-black" : kind, d = clip01(R.transitions.seconds || .3, .16, .6); if (type === "cross") { const sound = withLinked([q.c]).filter((x) => x.kind === "audio"), pair = sound.length ? crossfadeCuts(sound).find((x) => Math.abs(x.b.start - q.c.start) < .05) : null; if (pair) { EDIT.crossfadePairs([pair], d); return; } q.c.transitionIn = { type: "dip-black", duration: d }; return; }
      if (type === "dip-black") { q.a.transitionOut = { type, duration: r4(d / 2) }; q.c.transitionIn = { type, duration: r4(d / 2) }; } else q.c.transitionIn = { type, duration: d };
    }); return picked.length;
  }

  /* ── Tudo junto ── */
  /** Aplica a receita. `parts`: captions, pictures, pace, transitions. Precisa dos rostos (findFaces) e, para as legendas, das palavras. */
  function run(R, o, map) { try { return apply(R, o, map); } finally { G.hold(null); mark(); } }
  function apply(R, o, map) {
    if (o.entry) R = { ...R, pictures: { ...R.pictures, entry: o.entry } }; const did = { captions: 0, over: 0, full: 0, card: 0, joins: 0, clips: 0 }, parts = o.parts, pics = parts.pictures ? pictures() : [], colour = o.card || "#000000", locked = [...new Set([...(parts.pace || parts.transitions ? ["V1"] : [])])].find(isTrackLocked); if (locked) { toast(`${locked} is locked. Unlock it first`); return false; }
    if (parts.pictures && pics.some((c) => isClipLocked(c))) { toastLocked(); return false; } const tall = document.querySelector("#timelinePanel")?.getBoundingClientRect().height;
    if (o.spans?.length) did.pauses = cutPauses(o.spans); if (parts.pace) did.clips = pace(R, map);
    const soft = !!o.only && project.lujan?.style?.id === R.id; let changed = null;   // só mais uma imagem: o resto do vídeo fica como está
    const where = !soft && parts.captions && R.captions?.on !== false ? spot(R, map) : null, list = G.caps().filter((c) => c.props.captionRole !== "key"), Z = S();
    const cap = where || (list.length ? { x: cut(list.map((c) => +c.props.x), .5) / Z.w, y: cut(list.map((c) => +c.props.y), .5) / Z.h, half: cut(list.map((c) => c.props.fontSize * .62 * String(c.props.text).split("\n").length), .8), text: Z.w * .5 } : { x: 0, y: -1, half: 0, text: 0 });
    if (!soft && (where || parts.pace)) clear(map, cap); if (where) lower(map, where);
    if (parts.pictures) {
      const low = Math.min(99, ...pics.filter((c) => c.id !== o.only).map((c) => num(c.track))), old = new Set(o.only ? [] : backdrops(pics).map((c) => c.id)); project.clips = project.clips.filter((c) => !old.has(c.id)); if (!o.only) pics.forEach(fresh);
      const all = piles(R, pics), mode0 = (p) => p.list.find((c) => c.id !== o.only)?.props.lj, mine = o.only ? all.find((p) => p.list.some((c) => c.id === o.only)) : null; chooseModes(R, all, map, cap, mine && mode0); const set = looks(R, { card: colour }), m = C.metrics(set.card, Z.w, Z.h), over = { y: set.card.y, half: m.fontSize * .62 * m.lines }, cards = [];
      if (mine) changed = [mine.a, mine.b]; if (mine) for (const c of project.clips.filter((x) => x.props.lj === "backdrop" && x.start < mine.b - EPS && end(x) > mine.a + EPS)) old.add(c.id), project.clips.splice(project.clips.indexOf(c), 1);
      all.forEach((p, i) => {
        if (mine && p !== mine) return;   // as outras imagens ficam como a pessoa deixou
        for (const c of p.list) if (Math.abs(end(c) - p.b) > EPS) { c.props.ljDur = c.duration; c.duration = r4(p.b - c.start); }
        if (p.mode === "over") placeOver(p, R); else if (p.mode === "full") placeFull(p, R, i); else { placeCard(p, R, over); cards.push(backdrop(p, colour)); } p.list.forEach((c) => enter(c, R, p.mode !== "full")); did[p.mode] += p.list.length;
      });
      if (all.length && !lanes(all, cards, low)) return false;
    }
    if (!soft) project.lujan = { ...(project.lujan || {}), style: { id: R.id, name: R.name, parts: { ...parts }, card: colour, entry: o.entry || null, spot: where ? { x: where.x, y: where.y, ...(where.light ? { light: true } : {}), ...(where.under ? { under: true } : {}) } : project.lujan?.style?.id === R.id ? project.lujan.style.spot : null } };
    if (where) { register(R, { card: colour, spot: where }); const n = G.lay({ ...(o.keep?.key === "ref:" + R.id ? { ...o.keep, x: undefined, y: undefined } : {}), key: "ref:" + R.id }); if (n < 0) return false; did.captions = n; above(map); }
    if (soft && changed && parts.captions && follows() && G.mend(changed) < 0) return false;
    if (parts.transitions) did.joins = joins(R);
    for (let i = TRACKS.length; i-- > 0;) { const t = TRACKS.filter((x) => x.kind === "video").sort((a, b) => num(b.id) - num(a.id))[0]; if (num(t.id) <= 4 || project.clips.some((c) => c.track === t.id)) break; TRACKS.splice(TRACKS.indexOf(t), 1); syncTrackIds(); project.tracks = serializeTracks(); buildTrackDOM(); }   // faixas vazias no alto saem
    if (tall) setTimelineHeight(tall); return did;
  }

  /** Bons momentos para mais imagens: palavras concretas, longe das imagens que já existem. */
  const DIM = new Set("pra pro prazer minha minhas meu meus sua suas gente vocês vocês você pouco pouca meio longo vez vezes coisa coisas parte jeito maneira forma tipo caso respeito nome ano anos dia dias mês meses semana semanas hora horas época momento tempo idade verdade realidade exemplo enfoque foco start né aqui hoje ontem amanhã thing things way kind year years day days time times lot bit people guys part example cosa cosas vez veces año años día días forma manera tiempo parte ejemplo poco mucha mucho".split(" "));   // não dão uma imagem
  const kindOf = new Map(), bare = (w) => w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  /** Quais palavras são coisas, pessoas ou lugares. Sem resposta, vale o tamanho da palavra. */
  async function learn() {
    const words = G.spoken().map((w) => w.w), gen = runtime.projectGen; if (!words.length || words.every((w) => kindOf.has(bare(w)))) return false;
    let lang = null; for (const g of transcriptGroups()) lang = lang || transcriptOf(getMedia(g[0].mediaId).src)?.language || null;
    try { const { kinds } = await LJ.api("nomes", { words, lang }); if (gen !== runtime.projectGen) return false; const rank = { PlaceName: 4, PersonalName: 3, OrganizationName: 3, Noun: 2 }; words.forEach((w, i) => { const b = bare(w), v = rank[kinds[i]] || 0; kindOf.set(b, Math.max(kindOf.get(b) || 0, v)); }); return true; } catch (e) { console.warn("nomes", e.message); return false; }
  }
  function moments(R) {
    const words = G.spoken(), pics = pictures(), len = length(), n = R.pictures.count || {}, rate = Math.min(16, ((n.over || 0) + (n.full || 0) + (n.card || 0)) / Math.max(10, R.duration || 60) * 60); if (!words.length || !rate) return [];
    const want = clip01(Math.round(rate * len / 60) - pics.length, 0, 8), busy = [...pics, ...project.clips.filter((c) => c.kind === "comp")], phrases = C.cues(words, { chars: 24, lines: 2, words: 4, maxDur: 3, fps: projectFps(), sense: true }), pick = [];
    const known = kindOf.size > 0, score = (q) => Math.max(...q.words.map((w) => { const t = w.w.replace(/[^\p{L}\p{N}]/gu, ""); if (known) { const b = bare(w.w), v = DIM.has(b) ? 0 : kindOf.get(b) || 0; return v ? v * 4 + Math.min(2, t.length / 5) : 0; } return (t.length >= 5 ? t.length : t.length * .3) + (/^\p{Lu}/u.test(t) && t.length > 4 ? 2 : 0) + (/^\d+$/.test(t) ? 4 : 0); }));
    for (const q of phrases.map((p) => ({ ...p, score: score(p) })).sort((a, b) => b.score - a.score)) { if (pick.length >= want || (known && !q.score)) break; if (busy.some((c) => q.start < end(c) + .5 && q.end > c.start - .5) || pick.some((p) => Math.abs(p.start - q.start) < 2.2)) continue; pick.push(q); }
    return pick.sort((a, b) => a.start - b.start).map((q) => ({ t: q.start, d: r4(Math.max(1.2, Math.min(R.pictures.seconds || 1.6, q.end - q.start + .4))), text: q.text.replace(/\n/g, " ") }));
  }

  /* ── Depois de uma mudança à mão (mover, cortar, apagar, copiar uma imagem): o fundo vai junto e a legenda daquele trecho também ── */
  const follows = () => !!G.extra.get(G.now().key)?.at && G.caps().length > 0;   // legendas de um estilo de referência mudam sobre imagem e sobre fundo
  const same = (a, b) => Math.abs(a.a - b.a) < EPS && Math.abs(a.b - b.b) < EPS && a.mode === b.mode;
  let seen = null, late = 0, held = false;
  const mark = () => { clearTimeout(late); seen = { shots: takeovers(), backs: project.clips.filter((c) => c.props?.lj === "backdrop").map((c) => ({ a: c.start, b: end(c) })) }; };
  function tidy() {
    if (held || state.gesture) { late = setTimeout(tidy, 200); return; } if (!seen || !project.lujan?.style || state.compCtx || state.exporting) { mark(); return; }
    const sets = [], free = new Set(project.clips.filter((c) => c.props.lj === "backdrop")); let news = false;
    for (const c of pictures().filter((c) => c.props.lj === "card").sort((a, b) => a.start - b.start)) { const g = sets[sets.length - 1]; if (g && c.start < g.b - EPS) { g.b = Math.max(g.b, end(c)); g.list.push(c); } else sets.push({ a: c.start, b: end(c), list: [c] }); }
    const share = (g, c) => Math.min(g.b, end(c)) - Math.max(g.a, c.start), rest = [];
    for (const g of sets) { const c = [...free].filter((c) => share(g, c) > EPS).sort((x, y) => share(g, y) - share(g, x))[0]; if (!c) { rest.push(g); continue; } free.delete(c); if (Math.abs(c.start - g.a) > EPS || Math.abs(end(c) - g.b) > EPS) { c.start = g.a; c.duration = r4(g.b - g.a); news = true; } }
    for (const g of rest) {
      if (seen.backs.some((b) => Math.abs(b.a - g.a) < EPS && Math.abs(b.b - g.b) < EPS)) { for (const c of g.list) c.props.lj = "over"; news = true; continue; }   // a pessoa apagou o fundo: a imagem fica sobre o vídeo
      const c = [...free].find((c) => Math.abs(c.duration - (g.b - g.a)) < .05) || null; if (c) { free.delete(c); c.start = g.a; c.duration = r4(g.b - g.a); news = true; continue; }
      const n = backdrop(g, project.lujan.style.card || "#000000"); n.track = project.clips.find((x) => x.props.lj === "backdrop")?.track || "V2"; project.clips.push(n); news = true;
    }
    if (free.size) { project.clips = project.clips.filter((c) => !free.has(c)); news = true; }
    const now = takeovers(), diff = [...seen.shots.filter((s) => !now.some((n) => same(s, n))), ...now.filter((n) => !seen.shots.some((s) => same(s, n)))];
    if (diff.length && follows()) for (const s of diff.sort((x, y) => x.a - y.a)) if (G.mend([s.a, s.b]) > 0) news = true;
    mark(); if (news) { for (const id of [...state.selIds]) if (!getClip(id)) state.selIds.delete(id); state.dirtyTimeline = true; keep(); }
  }
  addEventListener("pointerdown", () => { held = true; }, true); for (const e of ["pointerup", "pointercancel", "blur"]) addEventListener(e, () => { held = false; }, true);
  const keep = scheduleSave; window.scheduleSave = function (...a) { clearTimeout(late); late = setTimeout(() => { try { tidy(); } catch (e) { console.warn("tidy", e); mark(); } }, 160); return keep(...a); };
  const sync = syncFromServer; window.syncFromServer = async function (...a) { const r = await sync(...a); mark(); return r; };

  /* ── Sem faixa escolhida, o que entra na agulha nunca cai em cima da gravação: vai para a primeira faixa livre acima dela, abaixo das legendas ── */
  function freeLane(t, d) {
    const hit = (n) => project.clips.some((c) => c.track === "V" + n && c.start < t + d - EPS && end(c) > t + EPS); if (!hit(1)) return "V1";
    const caps = G.caps().map((c) => num(c.track)), top = caps.length ? Math.min(...caps) : Infinity, all = () => TRACKS.filter((x) => x.kind === "video").map((x) => num(x.id)).sort((a, b) => a - b);
    for (const n of all()) if (n > 1 && n < top && !isTrackLocked("V" + n) && !hit(n)) return "V" + n;
    const stuck = all().some((n) => n >= top && isTrackLocked("V" + n)); if (!addTimelineTrack("video")) return "V" + all().pop(); const last = all().pop(); if (top === Infinity || stuck) return "V" + last;
    for (const c of project.clips) if (isVideoLane(c.track) && num(c.track) >= top) c.track = "V" + (num(c.track) + 1); return "V" + top;
  }
  const addClip = addClipFromMedia; window.addClipFromMedia = function (m, lane, at) {
    if (!lane && !state.compCtx && ["video", "image"].includes(m?.kind)) lane = freeLane(Math.max(0, at ?? state.time), m.kind === "video" ? m.duration || 5 : 5); return addClip(m, lane, at);
  };

  /* ── O caminho de volta: o jeito deste vídeo vira um estilo ── */
  function fromProject(name) {
    const Z = S(), main = mains(), len = length() || 1, pics = pictures(), old = backdrops(pics), a = G.now(), L = G.tuned(a), set = G.extra.get(a.key), keys = G.caps().filter((c) => c.props.captionRole === "key"), look = JSON.parse(JSON.stringify(L)), box = (c) => { const b = F.base(c, Z), k = kfChannel(c, "scale", c.duration / 2, +c.props.scale || 1), w = b.w * k / Z.w, h = b.h * k / Z.h; return [r4(.5 + kfChannel(c, "x", c.duration / 2, +c.props.x || 0) / Z.w - w / 2), r4(.5 + kfChannel(c, "y", c.duration / 2, +c.props.y || 0) / Z.h - h / 2), r4(w), r4(h)]; };
    if (!L.free) { look.y = C.drop(L.y, Z.w, Z.h); look.free = true; } const mode = (c) => F.fills(c, Z) ? "full" : c.props.lj === "card" || old.some((b) => twin(b, c)) ? "card" : "over", by = { over: [], card: [], full: [] }; for (const c of pics) by[mode(c)].push(c);
    const scales = main.map((c) => kfChannel(c, "scale", 0, +c.props.scale || 1)), lowest = cut(scales, .1) || 1, lev = [...new Set([.1, .4, .7, .95].map((q) => Math.round((cut(scales, q) || 1) / lowest * 50) / 50))], push = cut(main.map((c) => kfChannel(c, "scale", c.duration, +c.props.scale || 1) / kfChannel(c, "scale", 0, +c.props.scale || 1) - 1), .5) || 0, kinds = { cut: Math.max(0, main.length - 1) }; for (const c of main) if (c.transitionIn?.type) { const k = Object.keys(JOIN).find((q) => JOIN[q] === c.transitionIn.type) || "fade"; kinds[k] = (kinds[k] || 0) + 1; }
    const scenes = []; for (const c of main) scenes.push({ a: c.start, b: end(c), k: "person" }); for (const c of [...by.full, ...by.card]) scenes.push({ a: c.start, b: end(c), k: mode(c) === "full" ? "picture" : "card" }); const cuts = new Set([...main, ...by.full, ...by.card].map((c) => c.start.toFixed(1))).size, zoom = cut(by.full.map((c) => { const k = c.keyframes?.scale; return k?.length > 1 ? Math.abs(k[k.length - 1].v / k[0].v - 1) : 0; }), .5) || 0;
    const key = keys[0] && { font: keys[0].props.font, italic: !!keys[0].props.italic, weight: keys[0].props.weight || 700, color: keys[0].props.color };
    return { v: 1, by: "you", name, frame: [Z.w, Z.h], fps: projectFps(), duration: r4(len),
      captions: { on: G.caps().length > 0, look, font: L.props.font, weight: L.props.weight || 700, italic: !!L.props.italic, size: L.size, x: L.x || 0, y: look.y, color: L.props.color, words: Math.min(12, L.words || 6), anim: L.props.textAnim, case: L.props.uppercase ? "upper" : "none", over: set ? Object.fromEntries(["picture", "card"].filter((k) => set[k]).map((k) => [k, { look: JSON.parse(JSON.stringify(set[k])) }])) : {}, ...(key ? { keys: { props: key } } : {}) },
      pictures: { on: pics.length > 0, places: by.over.slice(0, 3).map(box), pile: Math.max(1, ...pics.map((c) => pics.filter((x) => x.start <= c.start + EPS && end(x) > c.start + EPS).length)), entry: { pop: "pop", fade: "fade", "slide-up": "slide", zoom: "zoom" }[pics.map((c) => c.transitionIn?.type).find(Boolean)] || "cut", entrySeconds: .22, seconds: r4(cut(pics.map((c) => c.duration), .5) || 1.5), count: { over: by.over.length, full: by.full.length, card: by.card.length }, fullZoom: Math.min(.5, r4(zoom)), card: { color: project.lujan?.style?.card || "#000000", places: by.card.slice(0, 2).map(box) } },
      pace: { perMinute: r1(cuts / len * 60), every: r1(len / Math.max(1, cuts)), punch: lev.length > 1 ? lev : [], push: Math.abs(push) > .015 ? r4(clip01(push, -.2, .3)) : 0, opens: pics[0]?.start < .5 && mode(pics[0]) === "full" ? "picture" : "person", share: {} }, transitions: { kinds, seconds: .3 }, titles: [], scenes: scenes.sort((x, y) => x.a - y.a) };
  }
  /** Troca só a cor do fundo; o que a pessoa ajustou nas imagens e no texto continua. */
  function recolour(R, colour) {
    const list = project.clips.filter((c) => c.props.lj === "backdrop"); for (const c of list) { const n = backdrop({ a: c.start, b: end(c) }, colour); project.clips[project.clips.indexOf(c)] = Object.assign(n, { id: c.id, track: c.track }); }
    const st = project.lujan?.style; if (st) project.lujan = { ...project.lujan, style: { ...st, card: colour } }; register(R, { card: colour, spot: st?.spot }); const ok = !follows() || takeovers().filter((s) => s.mode === "card").every((s) => G.mend([s.a, s.b]) >= 0); mark(); return ok;
  }
  /** Troca só o jeito de entrar das imagens. */
  function entry(R, kind) {
    for (const c of project.clips) if (["over", "card"].includes(c.props.lj)) enter(c, { ...R, pictures: { ...R.pictures, entry: kind } }, true); if (project.lujan?.style) project.lujan = { ...project.lujan, style: { ...project.lujan.style, entry: kind } }; return true;
  }
  window.LujanMotor = { above, down, slack, hides, boxes, seenAt, mark, learn, recolour, entry, raw, pauses, run, findFaces, reach, spot, looks, register, pictures, mains, piles, moments, fromProject, takeovers, length, lum, put: { over: placeOver, card: placeCard, full: placeFull } };
})();
