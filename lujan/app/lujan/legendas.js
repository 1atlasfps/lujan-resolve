/* Lujan Resolve: legendas dinâmicas. A aba Captions mostra os estilos desenhados pelo mesmo motor da
   exportação, com as palavras do próprio vídeo; troca o estilo de todas de uma vez, ajusta tamanho, altura,
   palavras e cor, e deixa corrigir o texto numa lista. O que muda fica em clipes de texto normais. */
(function () {
  "use strict";
  const { $1, $$, el, api, wait, edit, seg, calm, clock } = LJ, C = FableCutCaptions, S2 = (v) => Math.round(v * 100) / 100;
  const split = (t) => String(t || "").split(/\s+/).filter(Boolean), caps = () => project.clips.filter(C.isCaption).sort((a, b) => a.start - b.start);

  /* A frase de destaque aprovada pelo Kevin: serifada, maior, um pouco abaixo da legenda. */
  const KEY = { key: "key", label: "Key phrase", lines: 2, size: 0.087, y: 0.206, maxDur: 9, glyph: 0.46, props: { font: "Times New Roman", italic: true, weight: 700, letterSpacing: -1, color: "#ffffff", textShadow: 0, halo: 50, textAnim: "none" } };
  const ENTER = (d) => ({ scale: [{ t: 0, v: .92, ease: "ease-out" }, { t: Math.min(.2, d / 2), v: 1 }], opacity: [{ t: 0, v: 0, ease: "ease-out" }, { t: Math.min(.12, d / 3), v: 1 }] });
  const COLORS = ["#7000ff", "#ffffff", "#000000", "#ffe14d", "#ff2b2b"], FONTS = ["Helvetica Neue", "Avenir Next", "Avenir Next Condensed", "Futura", "Impact", "DIN Condensed", "Arial Black", "Times New Roman", "Georgia", "Didot", "Bodoni 72", "Baskerville", "American Typewriter", "Rockwell", "Marker Felt", "Menlo"];
  const ink = (hex) => { const n = parseInt(hex.slice(1), 16); return .299 * (n >> 16) + .587 * (n >> 8 & 255) + .114 * (n & 255) > 150 ? "#000000" : "#ffffff"; };
  const extra = new Map();   // estilos de fora (uma referência): chave → {person, picture, card, key}
  const pen = document.createElement("canvas").getContext("2d");
  /** Largura média de uma letra nesta fonte, em relação ao tamanho. */
  const glyph = (p) => { const t = p.uppercase ? "EU QUERO COMPARTILHAR COM VOCÊS" : "eu quero compartilhar com vocês"; setTextFont(pen, { ...DEFAULT_PROPS, ...p, letterSpacing: 0 }, 100); return Math.max(.3, Math.min(1, pen.measureText(t).width / t.length / 100 * 1.06)); };

  /** Uma palavra comprida demais para o quadro fica menor, só ela. */
  function snug(p, part = .9) {
    if (p.boxW || !p.text) return; const text = p.uppercase ? String(p.text).toUpperCase() : String(p.text), room = project.width * part; setTextFont(pen, { ...DEFAULT_PROPS, ...p }, +p.fontSize || 60);
    const w = Math.max(...text.split("\n").map((l) => pen.measureText(l).width)) * (1 + (+p.hlScale || 0) / 2); if (w > room) p.fontSize = Math.max(12, Math.floor(p.fontSize * room / w));
  }

  /* ── Palavras ── */
  function usual(list) {
    const n = new Map(); for (const c of list) { const k = c.props.font + "|" + Math.round(c.props.fontSize / 4); n.set(k, (n.get(k) || 0) + split(c.props.text).length); }
    const top = [...n].sort((a, b) => b[1] - a[1])[0]?.[0]; const c = list.find((x) => x.props.font + "|" + Math.round(x.props.fontSize / 4) === top); return c ? { font: c.props.font, size: c.props.fontSize } : null;
  }
  const isKey = (c, u) => c.props.captionRole ? c.props.captionRole === "key" : !!u && c.props.font !== u.font && c.props.fontSize > u.size * 1.25;
  function times(c, room = c.duration) {   // o tempo de cada palavra; sem ele, a fala é repartida pelo tamanho das palavras
    const ws = split(c.props.text), t = c.props.wordTimes; if (Array.isArray(t) && t.length === ws.length) return t;
    const size = ws.map((w) => w.length + 2), all = size.reduce((a, b) => a + b, 0) || 1; let at = 0; return size.map((n) => { const a = at; at += room * n / all; return [a, at]; });
  }
  const same = (t) => String(t).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  /** O texto das legendas fica como está; o tempo de cada palavra vem da fala, quando ela já foi ouvida. */
  /** As palavras ouvidas, no tempo do vídeo. O reconhecimento estica o fim de uma palavra pela pausa seguinte: quem decide se ela está num clipe é o tempo que leva para ser dita. */
  function listened() {
    if (typeof transcriptGroups !== "function") return []; const out = [];
    for (const g of transcriptGroups()) {
      const c = g[0], d = transcriptOf(getMedia(c.mediaId).src); if (!d || c.keyframes?.speed?.length) continue;
      const k = clipSpeed(c), a = +c.in || 0, b = a + c.duration * k, T = (t) => Math.round((c.start + (Math.min(Math.max(t, a), b) - a) / k) * 1e4) / 1e4;
      for (const [w, s, e] of d.words) { const mid = (s + Math.min(e, s + .16 + .075 * w.length)) / 2; if (mid > b) break; if (mid >= a) out.push({ w, s: T(s), e: T(e) }); }
    }
    return out.sort((x, y) => x.s - y.s || x.e - y.e);
  }
  let held = null;   // palavras guardadas enquanto as pausas saem da timeline
  const hold = (words) => { held = words; };
  function match(out) {
    const heard = listened(), used = new Set();
    if (heard.length) for (const w of out) {
      let best = -1, far = 1.3; const t = same(w.w); for (let i = 0; i < heard.length; i++) { const h = heard[i]; if (h.s < w.s - 1.3) continue; if (h.s > w.s + 1.3) break; const d = Math.abs(h.s - w.s); if (d < far && !used.has(i) && same(h.w) === t) { far = d; best = i; } }
      if (best >= 0) { used.add(best); w.s = heard[best].s; w.e = heard[best].e; w.sure = true; }
    }
    for (let i = 0; i < out.length; i++) {   // as que não foram achadas ficam entre as vizinhas, e nada volta no tempo
      const w = out[i], a = out[i - 1], b = out.slice(i + 1, i + 6).find((x) => x.sure); if (!w.sure && b && w.s > b.s - .06) { w.s = Math.max(a ? a.e : 0, b.s - .2); w.e = b.s; }
      if (a && w.s < a.s + .03) w.s = a.s + .03; if (a && a.e > w.s) a.e = w.s; if (w.e < w.s + .05) w.e = w.s + .05;
    }
    return out;
  }
  /** Tudo o que é dito no vídeo, na ordem: das legendas que já existem (texto já corrigido) ou da transcrição. */
  function spoken() {
    if (held) return held.map((w) => ({ ...w })); const list = caps(), u = usual(list); let out = [];
    if (list.length) { list.forEach((c, k) => { const over = list[k + 1], t = times(c, over && over.start > c.start + .05 ? Math.min(c.duration, over.start - c.start) : c.duration), key = isKey(c, u); split(c.props.text).forEach((w, i) => out.push({ w, s: c.start + t[i][0], e: c.start + t[i][1], key: key ? c.id : null, src: c.id })); }); return match(out); }
    out = listened().map((x) => ({ ...x, key: null }));
    return out.filter((x, i) => !i || !(x.w === out[i - 1].w && x.s - out[i - 1].s < .05));
  }

  /* ── Do estilo para os clipes ── */
  /* ── O rosto: sem altura escolhida pela pessoa, a legenda nunca cai em cima dele ── */
  let looked = null, chinAt = null; const stamp = () => runtime.projectGen + "|" + project.clips.filter((c) => c.track === "V1").map((c) => [c.id, c.in, c.duration]).join();
  async function watch() { const M = window.LujanMotor, s = stamp(); if (!M || looked?.s === s) return; try { const map = await M.findFaces(); if (s === stamp()) { looked = { s, map }; chinAt = null; } } catch (e) { console.warn("rostos", e.message); } }
  /** Do alto do cabelo ao queixo, o espaço que a pessoa ocupa na tela, fora das cenas em que uma imagem ou um título cobre a pessoa. */
  function chin() {
    if (!looked || !looked.s.startsWith(runtime.projectGen + "|")) return null; if (chinAt && performance.now() - chinAt.at < 400) return chinAt.f;
    const M = LujanMotor, over = M.hides(), low = [], top = [];
    for (const c of M.mains()) { const give = M.slack(c), times = [c.start + c.duration - .01]; for (let t = c.start + .01; t < c.start + c.duration; t += .25) times.push(t); for (const t of times) { if (over.some((o) => o.start <= t && o.start + o.duration > t)) continue; const q = M.seenAt(looked.map, c, t); if (q) { low.push(q.b - Math.min(give, Math.max(0, q.t - project.height * .02))); top.push(q.t - q.h * .5); } } }   // onde a tomada pode subir, é ela que abre espaço
    const at = (l, q) => l.sort((a, b) => a - b)[Math.round((l.length - 1) * q)]; chinAt = { at: performance.now(), f: low.length ? { b: at(low, 1), t: at(top, .03) } : null }; return chinAt.f;
  }
  function away(L) {   // logo abaixo do queixo, quando a altura do estilo encostaria no rosto; sem espaço ali, acima da cabeça
    const f = Math.abs(L.x || 0) < .05 ? chin() : null; if (!f) return null; const W = project.width, H = project.height, m = C.metrics(L, W, H), half = ((m.lines - 1) * .6 + .37) * m.fontSize, y = L.free ? L.y : C.drop(L.y, W, H), at = H * (y + .5), foot = H * (W > H ? .96 : .84);
    if (at - half >= f.b || at + half <= f.t) return null; const gap = Math.min(H * .018, H * .004 + f.b - at + half), under = f.b + gap + half, over = f.t - H * .018 - half, z = under + half <= foot ? under : over - half >= H * .09 ? over : foot - half; return Math.round((z / H - .5) * 1e4) / 1e4;
  }
  const baseOf = (k, kind) => { const set = extra.get(k); return set ? set[kind] || set.person : C.STYLES[k] || C.STYLES.lujan; };
  function tuned(a, kind = "person") {   // o estilo com os ajustes da pessoa; num estilo de referência, também sobre imagem e sobre cartão
    const base = baseOf(a.key, kind), L = { ...base, key: a.key, props: { ...base.props } }, main = base === baseOf(a.key, "person");
    if (a.size) L.size = base.size * a.size; if (a.words) { L.words = a.words; if (a.words > 5) L.lines = Math.max(2, L.lines); }
    if (a.caps != null) L.props.uppercase = a.caps; if (a.font) { L.props.font = a.font; L.glyph = glyph(L.props); }
    if (main && a.y != null) { L.y = a.y; L.free = true; if (base.x && a.y !== base.y) L.x = a.x ?? base.x; }
    if (a.y == null && !extra.has(a.key)) { const y = away(L); if (y != null) { L.y = y; L.free = L.moved = true; } }
    if (main && a.accent) { const k = base.accent || "color"; L.props[k] = a.accent; if (k === "hlBox") L.props.highlightColor = ink(a.accent); if (k === "bgColor") L.props.color = ink(a.accent); }
    return L;
  }
  /** Palavras viram legendas; uma nova começa quando muda o tipo (destaque, sobre imagem, sobre cartão). */
  function cues(words, lookOf) {
    const out = [], seen = project.clips.filter((c) => c.kind !== "text" && c.kind !== "audio" && c.kind !== "adjust").map((c) => c.start + c.duration), finish = seen.length ? Math.max(...seen) : Infinity; let run = [];   // finish: a última legenda não passa do fim da imagem
    const flush = (next) => {
      if (!run.length) return; const kind = run[0].kind, L = lookOf(kind), m = C.metrics(L, project.width, project.height), limit = Math.min(run[0].until ?? Infinity, next ? Math.max(next.s, next.from ?? 0) : finish);
      const list = C.cues(run, { chars: m.chars, lines: m.lines, words: kind === "key" ? Infinity : m.words, maxDur: m.maxDur, fps: projectFps(), sense: kind !== "key" });
      if (list[0] && run[0].from != null && list[0].start < run[0].from) list[0].start = Math.min(run[0].from, list[0].end - 1 / projectFps());   // a legenda troca junto com a imagem
      let last = list[list.length - 1], late = []; if (last && kind !== "key" && run[0].until != null && run[0].until - last.start < .2) {   // piscaria na troca da imagem: essas palavras vão com a próxima cena, ou com a frase de antes
        if (next && !next.key && next.s - last.end < .3) { late = list.pop().words.map((x) => ({ ...x, from: run[0].until })); last = list[list.length - 1]; }
        else if (list.length > 1 && run[0].until - last.start < .1) { list.pop(); const p = list[list.length - 1]; p.words = [...p.words, ...last.words]; p.end = last.end; p.text += " " + last.text.replace(/\n/g, " "); last = p; }
      }
      if (last && last.end > limit) last.end = Math.max(last.start + 1 / projectFps(), Math.round(limit * projectFps()) / projectFps());
      for (const q of list) out.push({ ...q, look: L, kind }); run = []; return late;
    };
    for (const w of words) { const kind = w.kind || (w.key ? "key" : "person"), id = kind + "|" + (w.key || "") + "|" + (w.until ?? ""); let late = []; if (run.length && run.id !== id) late = flush(w); if (!run.length) { run.id = id; for (const l of late) run.push({ ...l, kind, key: w.key, until: w.until, from: w.from ?? l.from }); } run.push({ ...w, kind }); }
    flush(null); return out;
  }
  function clipOf(q, track) {
    const c = { ...C.clip(q, { style: q.look, width: project.width, height: project.height, track }), id: "c_" + uid(), in: 0 }; c.props = { ...DEFAULT_PROPS, ...c.props }; snug(c.props);
    if (q.kind === "key") { c.props.captionRole = "key"; c.keyframes = ENTER(c.duration); c.name = "Key phrase"; } else c.props.captionRole = "line";
    return c;
  }
  /** Troca as legendas por estas. `keep` são as que ficam como estão. Usado dentro de LJ.edit. */
  function put(list, keep = new Set(), lane) {
    if (!list.length) return true; const old = caps().filter((c) => !keep.has(c.id)); if (old.some(isGroupLocked)) { toastLocked(); return false; }
    const n = new Map(); for (const c of old) n.set(c.track, (n.get(c.track) || 0) + 1); let track = lane || [...n].sort((a, b) => b[1] - a[1])[0]?.[0];
    if (!track) { const t = C.trackFor({ ...project, tracks: serializeTracks() }, list[0].start, list[list.length - 1].end); track = t.track; if (t.add) { const x = addTimelineTrack("video"); if (!x) return false; track = x.id; } }
    if (isTrackLocked(track)) { toast(`${track} is locked. Unlock it for the captions`); return false; }
    let high = track; if (list.some((q) => q.kind === "key")) {   // o destaque fica numa faixa acima, porque a linha comum continua no ar com ele
      const up = TRACKS.filter((t) => t.kind === "video" && +t.id.slice(1) > +track.slice(1)).map((t) => t.id).sort((a, b) => a.slice(1) - b.slice(1)).find((id) => !isTrackLocked(id) && !project.clips.some((c) => c.track === id && !C.isCaption(c)));
      high = up || addTimelineTrack("video")?.id || track;
    }
    const gone = new Set(old.map((c) => c.id)); project.clips = project.clips.filter((c) => !gone.has(c.id)); for (const q of list) project.clips.push(clipOf(q, q.kind === "key" ? high : track)); return true;
  }

  /* ── Estado da aba ── */
  let view = "styles", busy = null, box = null, gesture = false;
  function now() {
    const a = project.lujan?.captions; if (a && (C.STYLES[a.key] || extra.has(a.key))) return a;
    const n = new Map(); for (const c of caps()) if (c.props.captionRole !== "key") n.set(c.props.captionStyle, (n.get(c.props.captionStyle) || 0) + 1);
    const k = [...n].sort((x, y) => y[1] - x[1])[0]?.[0]; return { key: C.STYLES[k] ? k : "lujan" };
  }
  /** As legendas deste estilo, cortadas para o vídeo como ele está agora. */
  function build(a, only) {   // only: refaz só as palavras destas legendas
    const words = spoken(), set = extra.get(a.key), L = tuned(a), stand = a.stand ?? (!set || !!set.key), marks = project.lujan?.keys || [], keep = new Set(stand && !set ? words.filter((w) => w.key).map((w) => w.key) : []);
    const ranges = words.some((w) => w.key) ? [...new Set(words.filter((w) => w.key).map((w) => w.key))].map((id) => words.filter((w) => w.key === id)).map((l) => [Math.min(...l.map((w) => w.s)), Math.max(...l.map((w) => w.e))]) : marks;   // pelas palavras, não pelo clipe: assim nada se perde ao refazer
    const enters = ranges.map(([p, q]) => { const at = set?.at?.({ s: (p + q) / 2, e: q }).from; return at != null && p > at - .25 ? at : undefined; });   // um destaque sobre imagem entra com ela
    const plain = words.filter((w) => !keep.has(w.key) && (!only || only.has(w.src))).map((w) => {
      const at = stand && !keep.size ? ranges.findIndex((r) => w.s >= r[0] - .04 && w.s < r[1] - .04) : -1; if (at >= 0) return { ...w, key: "m" + at, until: ranges[at][1], from: enters[at] };
      return { ...w, key: null, ...(set?.at ? set.at(w) : {}) };
    });
    // onde há uma frase de destaque, a legenda comum para e recomeça depois
    const holds = stand ? ranges.map((r) => r[0]) : []; for (const w of plain) { const h = w.key ? null : holds.find((t) => t > w.s + .01); if (h != null) w.until = Math.min(w.until ?? Infinity, Math.max(h, w.e)); }
    const looks = new Map(), lookOf = (kind) => { if (!looks.has(kind)) looks.set(kind, kind === "key" ? set?.key || (set ? { ...KEY, y: L.y, free: true } : KEY) : tuned(a, kind)); return looks.get(kind); }, list = cues(plain, lookOf);
    if (L.words >= 3 && ["none", "word-appear"].includes(L.props.textAnim)) for (const r of stand ? ranges : []) {   // a linha comum fica no ar junto com o destaque que a completa
      const i = list.findLastIndex((q) => q.kind !== "key" && q.start <= r[0] + .02), next = list.find((q, k) => k > i && q.kind !== "key"); if (i >= 0 && r[0] - list[i].end < .5) list[i].end = Math.max(list[i].end, Math.min(r[1], next?.start ?? Infinity));
    }
    return { list, keep, L, words, ranges };
  }
  /** A altura de tudo: as linhas no lugar do estilo, o destaque logo abaixo da linha que ele completa ou, sozinho, no lugar dela. Num quadro deitado o conjunto inteiro cabe na tela. ids: só estas legendas (troca de formato). */
  function place(a, L, ids) {
    const set = extra.get(a.key), W = project.width, H = project.height, wide = W > H, all = caps().sort((p, q) => p.start - q.start), key = (c) => c.props.captionRole === "key", hit = (c) => !ids || ids.has(c.id), rows = (c) => String(c.props.text).split("\n").length;
    const lines = all.filter((c) => !key(c)), keys = all.filter(key), stop = (c) => c.start + c.duration, n = Math.max(1, ...lines.map(rows)), usualLook = !L.moved && !wide && a.key === "lujan" && !a.size && a.y == null && !a.font, at = (Q) => H * (Q.free ? Q.y : C.drop(Q.y, W, H)), m = C.metrics(L, W, H);
    let low = false, last = -1; const below = new Map(keys.map((k) => { low = lines.some((q) => q.start < stop(k) - .04 && stop(q) > k.start + .04) || low && k.start - last < .12; last = stop(k); return [k, low]; }));   // com uma linha comum no ar
    const under = (k, size, r) => r * size * .6 + k.props.fontSize * (.64 + (rows(k) - 1) * .6), foot = (k) => k.props.fontSize * ((rows(k) - 1) * .6 + .37);
    let y = at(L); if (wide && !set && a.y == null) y = Math.min(y, H * .46 - Math.max((n - 1) * m.fontSize * .6 + m.fontSize * .37, ...keys.map((k) => (below.get(k) ? under(k, m.fontSize, n) : 0) + foot(k))));
    if (!set && (ids || wide)) for (const c of lines) if (hit(c)) { c.props.y = Math.round(y); if (ids) c.props.x = Math.round(W * (L.x || 0)); }
    if (usualLook) {   // o destaque volta para onde estava antes de outro estilo o mudar de lugar
      for (const k of keys) if (hit(k)) { const h = k.props.ljHome, same = h && h[2] === W && h[3] === H; delete k.props.ljHome; if (ids || h && !same) { k.props.y = Math.round(H * C.drop(KEY.y, W, H)); if (h) k.props.x = 0; } else if (h) { k.props.x = h[0]; k.props.y = h[1]; } }
      return;
    }
    for (const k of keys) {
      if (!hit(k)) continue; if (!ids && !wide && !k.props.ljHome) k.props.ljHome = [+k.props.x || 0, +k.props.y || 0, W, H]; const kind = set?.at?.({ s: k.start, e: stop(k) }).kind, Q = kind ? tuned(a, kind) : L, size = kind ? C.metrics(Q, W, H).fontSize : m.fontSize, y0 = kind ? at(Q) : y, f = k.props.fontSize; if (!below.get(k)) { k.props.x = Math.round(W * (Q.x || 0)); k.props.y = Math.round(y0); continue; }
      const down = y0 + under(k, size, n), fits = wide && !set ? down + foot(k) <= H * .465 : down < H / 2 - f; k.props.y = Math.round(fits && kind !== "card" && !(L.moved && L.y < 0) ? down : y0 - n * size * .6 - f * (.64 + (rows(k) - 1) * .6));
    }
  }
  /* ── Trocar de formato sem refazer as legendas: só a altura muda, e só das que estavam no lugar do estilo ── */
  const sitting = () => new Set(caps().filter((c) => c.props.ljAt != null && Math.abs(c.props.ljAt - c.props.y) < 1).map((c) => c.id)), sit = (ids) => { for (const c of caps()) if (!ids || ids.has(c.id)) c.props.ljAt = +c.props.y || 0; };
  function seat(ids) { for (const c of project.clips) if (c.kind === "text" && !c.keyframes?.fontSize?.length) snug(c.props, .95); const a = now(); if (!ids.size || extra.has(a.key)) return; chinAt = null; place(a, tuned(a), ids); }
  /* ── Um título na mesma altura da legenda: os dois se afastam o que for preciso ── */
  const block = (c) => { const p = c.props, L = String(p.text).split("\n"), w = Math.max(...L.map((l) => l.length)) * p.fontSize * .55; return { w, h: ((L.length - 1) * .6 + .37) * p.fontSize + (+p.bgOpacity ? p.fontSize * .28 : 0) + Math.abs(Math.sin((+p.rotation || 0) * Math.PI / 180)) * w / 2 }; };
  const nudge = (c, d) => { c.props.y = Math.round(((+c.props.y || 0) + d) * 10) / 10; for (const q of c.keyframes?.y || []) q.v = Math.round((q.v + d) * 10) / 10; };
  const titles = () => project.clips.filter((c) => c.kind === "text" && !C.isCaption(c) && !isClipLocked(c));
  const loosen = () => { for (const t of titles()) { const was = t.props.ljMoved; if (was) { if (Math.abs(was[1] - t.props.y) < 1) nudge(t, was[0] - was[1]); delete t.props.ljMoved; } } };   // cada título volta ao lugar escolhido antes de olhar de novo
  function apart() {
    loosen(); const H = project.height, gap = H * .008, stop = (c) => c.start + c.duration, list = caps();
    for (const t of titles()) {
      const T = block(t), y0 = +t.props.y || 0, near = list.filter((c) => c.start < stop(t) - .05 && stop(c) > t.start + .05).map((c) => ({ c, ...block(c), y: +c.props.y || 0 })).filter((q) => Math.abs((+q.c.props.x || 0) - (+t.props.x || 0)) < (T.w + q.w) / 2);
      const lack = (q) => q.h + T.h + gap - Math.abs((+t.props.y || 0) - q.y), need = Math.max(0, ...near.map(lack)); if (!need) continue;
      const hit = near.filter((q) => lack(q) > 0), below = y0 >= hit.reduce((a, q) => a + q.y, 0) / hit.length, d = Math.min(need, Math.max(0, below ? H * .47 - y0 - T.h : H * .46 + y0 - T.h));
      if (d > 0) { nudge(t, below ? d : -d); t.props.ljMoved = [y0, +t.props.y]; } for (const q of hit) { const left = lack(q); if (left > 0) nudge(q.c, below ? -left : left); }
    }
  }
  /** Põe as legendas na timeline. Usado dentro de LJ.edit; devolve quantas, ou -1 se algo estava travado. */
  function lay(a) {
    const b = build(a), { L } = b; if (!b.words.length) return 0; if (!put(b.list, b.keep)) return -1;
    for (const id of b.keep) { const k = getClip(id); if (k) k.props.captionRole = "key"; }   // continua sendo destaque mesmo num estilo maior
    place(a, L);
    for (const k of caps().filter((c) => c.props.captionRole === "key")) for (const c of caps()) { const late = c.start + c.duration - k.start; if (c !== k && c.props.captionRole !== "key" && c.start < k.start && late > 0 && late < .06 && !isClipLocked(c)) c.duration = Math.round((k.start - c.start) * 1e5) / 1e5; }   // a linha sai no quadro em que o destaque entra
    apart(); sit(); if (!extra.has(a.key) && a.y == null && looked?.s === stamp() && LujanMotor.mains().some((c) => LujanMotor.slack(c) > 0)) LujanMotor.above(looked.map);
    project.lujan = { ...(project.lujan || {}), captions: a, ...(b.ranges.length ? { keys: b.ranges.map((r) => r.map(S2)) } : {}) }; return b.list.length;
  }
  /** Refaz só as legendas deste trecho: uma imagem entrou, saiu ou mudou ali. As outras ficam como a pessoa deixou. Usado dentro de uma edição; -1 se algo estava travado. */
  function mend([from, to], a = now()) {
    const line = (c) => c.props.captionRole !== "key", hit = caps().filter((c) => line(c) && c.start < to - .02 && c.start + c.duration > from + .02); if (!hit.length) return 0;
    const ids = new Set(hit.map((c) => c.id)), rest = caps().filter((c) => !ids.has(c.id)), { list } = build(a, ids); if (!list.length) return 0;
    for (const q of list) {   // sem invadir as vizinhas
      const near = rest.filter(line); q.end = Math.min(q.end, ...near.filter((c) => c.start > q.start).map((c) => c.start)); q.start = Math.min(Math.max(q.start, ...near.filter((c) => c.start <= q.start).map((c) => c.start + c.duration)), q.end - 1 / projectFps());
    }
    if (!put(list, new Set(rest.map((c) => c.id)))) return -1; sit(new Set(caps().filter((c) => !rest.includes(c)).map((c) => c.id))); apart(); return list.length;
  }
  function apply(a, { undo = true, say = true } = {}) {
    let n = 0; if (!spoken().length) { toast("Create the captions first"); return; }
    const ok = edit(() => (n = lay(a)) >= 0, { undo }); if (ok && looked?.s !== stamp()) watch().then(() => { if (looked?.s === stamp() && project.lujan?.captions === a && !gesture) { edit(() => lay(a) >= 0, { undo: false }); paint(); } });   // os rostos ainda estavam sendo lidos: acerta a altura quando chegarem
    if (ok && say) toast(`${baseOf(a.key, "person").label || "Style"} on ${n} captions. Cmd+Z undoes it`);
    paint();
  }
  function change(patch, live) {   // arrastar um controle é um passo só no desfazer
    apply({ ...now(), ...patch }, { undo: !gesture, say: false }); gesture = !!live;
  }

  /* ── Amostras: desenhadas pelo motor do vídeo ── */
  function sampleCue() {
    const w = spoken(), i = Math.max(0, w.findIndex((x) => x.e > state.time)), some = w.slice(i, i + 4); const t = some.length > 1 ? some.map((x) => x.w.replace(/[.,;:!?]+$/, "")) : ["Your", "words", "go", "here"];
    return t;
  }
  function draw(cv, L, words, t) {
    const X = cv.getContext("2d"), room = L.lines > 1 ? 4 : words.findIndex((_, i) => words.slice(0, i + 1).join(" ").length >= 11) + 1 || 4, n = Math.min(words.length, Math.max(1, L.words || 4), room), gap = .34, ws = words.slice(0, L.words === 1 ? words.length : n);
    const shown = L.words === 1 ? [ws[Math.floor(t / .5) % ws.length]] : ws, at = L.words === 1 ? t % .5 : t, times = shown.map((_, i) => [i * gap, (i + 1) * gap]);
    const cue = { start: 0, end: Math.max(.5, shown.length * gap), words: shown.map((w, i) => ({ w, s: times[i][0], e: times[i][1] })), text: (L.lines > 1 && shown.length > 2 ? [shown.slice(0, 2).join(" "), shown.slice(2).join(" ")] : [shown.join(" ")]).join("\n") };
    const c = C.clip(cue, { style: L, width: 1080, height: 1920 }), p = { ...DEFAULT_PROPS, ...c.props, halo: 0 }, W = cv.width, H = cv.height;
    X.setTransform(1, 0, 0, 1, 0, 0); X.clearRect(0, 0, W, H); setTextFont(X, p, p.fontSize); const text = p.uppercase ? p.text.toUpperCase() : p.text, lines = text.split("\n");
    if (L.spread) p.boxW = Math.max(...lines.map((l) => X.measureText(l).width)) * 1.7;
    const wide = L.spread ? p.boxW : Math.max(...lines.map((l) => X.measureText(l).width)), k = Math.min(W * .84 / Math.max(wide, p.fontSize * 2.6), H * .66 / (lines.length * p.fontSize * 1.2)) * (p.bgOpacity ? .9 : 1);
    p.glow *= k; p.textShadow = 0; const keep = ctx2d; X.setTransform(k, 0, 0, k, W / 2, H / 2); X.save();
    try { ctx2d = X; drawTextPass({ duration: cue.end }, p, at); } finally { ctx2d = keep; X.restore(); }
  }
  const tiles = new Map(); let words4 = [], raf = 0, hot = null, last = 0;
  function still(k) { const o = tiles.get(k); if (o) draw(o.cv, o.L, words4, o.L.words === 1 ? .3 : ["highlight"].includes(o.L.props.textAnim) ? .45 : o.L.props.textAnim === "karaoke" ? .62 : 9); }
  function loop(ts) {
    raf = 0; if (!hot || !tiles.has(hot) || !box?.isConnected || document.hidden) return;
    if (ts - last > 32) { last = ts; const o = tiles.get(hot); draw(o.cv, o.L, words4, ((ts - o.t0) / 1000) % (words4.length * .34 + .8)); }
    raf = requestAnimationFrame(loop);
  }
  function heat(k) { if (hot === k) return; if (hot) { const h = hot; hot = null; still(h); } hot = k; if (k && tiles.has(k) && !calm.matches) { tiles.get(k).t0 = performance.now(); if (!raf) raf = requestAnimationFrame(loop); } }
  function tile(k, L, on, pick) {
    const cv = el("canvas", { width: 280, height: 116, "aria-hidden": "true" });
    const b = el("button", { type: "button", class: "lj-amostra", "aria-pressed": String(on), title: L.hint || L.label, onclick: () => pick(k), onpointerenter: () => heat(k), onpointerleave: () => heat(null), onfocus: () => heat(k), onblur: () => heat(null) }, cv, el("span", {}, L.label));
    tiles.set(k, { cv, L, t0: 0 }); return b;
  }

  /* ── Nomes com a grafia certa ──
     A escuta erra sobrenome e marca. A pessoa ensina uma vez, e vale para este vídeo e para os próximos. */
  let names = []; api("grafia").then((r) => { names = r.names; if (state.binTab === "captions") paint(); }).catch(() => {});
  function apart2(a, b) {   // quantas letras separam duas palavras
    let row = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) { const next = [i]; for (let j = 1; j <= b.length; j++) next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); row = next; }
    return row[b.length];
  }
  /** Recebe as palavras na ordem e devolve outra lista, do mesmo tamanho, com os nomes corrigidos. */
  function spell(ws) {
    const out = ws.slice(), core = /^([^\p{L}\p{N}]*)(.*?)([^\p{L}\p{N}]*)$/su, bare = ws.map(same), done = new Set(), put = (i, name) => { if (done.has(i)) return; done.add(i); out[i] = ws[i].replace(core, (_, a, w, z) => a + (w.length > 1 && w === w.toUpperCase() && w !== w.toLowerCase() ? name.toUpperCase() : name) + z); };   // o que está todo em maiúsculas continua assim
    const lone = (i, part) => {   // sozinho, só com certeza: igual sem contar acento e maiúscula, ou uma letra trocada numa palavra que já veio como nome
      const p = same(part); if (p.length < 4 || !bare[i]) return false; if (bare[i] === p) return true;
      return p.length >= 5 && bare[i].length === p.length && bare[i][0] === p[0] && apart2(bare[i], p) === 1 && i > 0 && !/[.?!…]["”’)]*$/.test(ws[i - 1]) && /^[^\p{L}]*\p{Lu}/u.test(ws[i]);
    };
    const all = names.map((n) => n.split(" ")).filter((p) => p.every(same)); for (const parts of all) {   // primeiro os nomes completos; depois cada parte sozinha
      const P = parts.map(same); if (P.length > 1) for (let i = 0; i + P.length <= ws.length; i++) { const d = P.map((p, j) => bare[i + j] ? apart2(bare[i + j], p) : 9); if (d.every((x, j) => x <= (P[j].length < 4 ? 0 : P[j].length < 8 ? 1 : 2)) && d.reduce((a, b) => a + b) <= 2) parts.forEach((p, j) => put(i + j, p)); }
    }
    for (const part of all.flat()) for (let i = 0; i < ws.length; i++) if (!done.has(i) && lone(i, part)) put(i, part);
    return out;
  }
  async function teach(text) {
    try { names = (await api("grafia", { names: text.split(/[,;\n]/) })).names; } catch (e) { toast(e.message); return; }
    for (const src of new Set(transcriptGroups().map((g) => getMedia(g[0].mediaId).src))) {   // a fala guardada também, para as próximas legendas
      const d = transcriptOf(src); if (!d) continue; const ws = d.words.map((w) => w[0]), ok = spell(ws); if (ok.every((w, i) => w === ws[i])) continue;
      const r = await fetch("/api/transcript?src=" + encodeURIComponent(src), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...d, words: d.words.map((w, i) => [ok[i], ...w.slice(1)]) }) }).catch(() => null); if (r?.ok) await loadTranscript(src, true);
    }
    const list = caps(), all = list.flatMap((c) => split(c.props.text)), ok = spell(all); let n = 0, k = 0;
    const todo = list.map((c) => { const t = String(c.props.text).replace(/\S+/g, () => ok[k++]); return t === c.props.text || isGroupLocked(c) ? null : [c.id, t]; }).filter(Boolean);
    if (todo.length) edit(() => { for (const [id, t] of todo) { const c = getClip(id); if (!c) continue; c.props.text = t; c.name = split(t).join(" "); n++; } });
    toast(n ? `${n} ${n === 1 ? "caption" : "captions"} fixed. The next videos will come out right too.` : names.length ? "Saved. Your next captions will use it." : "Saved"); paint();
  }
  function teacher() {
    const i = el("input", { type: "text", value: names.join(", "), placeholder: "Your name, your brand", spellcheck: "false", "aria-label": "Names to spell right" });
    i.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Enter") { e.preventDefault(); i.blur(); } else if (e.key === "Escape") { i.value = names.join(", "); i.blur(); } });
    i.addEventListener("change", () => teach(i.value)); return el("label", { class: "lj-nomes", title: "The app writes these names your way in every video. Separate them with commas." }, el("span", {}, "Names to spell right"), i);
  }

  /* ── Criar a partir da fala ── */
  /** Garante que as palavras do vídeo são conhecidas; ouve a fala se for preciso. Devolve false se não há fala. */
  async function listen(tick) {
    if (spoken().length) return true; const gen = runtime.projectGen, srcs = [...new Set(transcriptGroups().map((g) => getMedia(g[0].mediaId).src))]; if (!srcs.length) return false;
    for (const [i, src] of srcs.entries()) {
      if (await loadTranscript(src, true)) continue;
      const { job } = await api("ouvir", { src }), doc = await wait(job, (f) => tick?.((i + f) / srcs.length)), right = spell(doc.words.map((w) => w[0])); doc.words.forEach((w, k) => { w[0] = right[k]; });
      const r = await fetch("/api/transcript?src=" + encodeURIComponent(src), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(doc) }); if (!r.ok) throw new Error("The words couldn't be saved");
      await loadTranscript(src, true);
    }
    if (gen !== runtime.projectGen) throw new Error("Another video was opened. Its captions weren't touched"); return spoken().length > 0;
  }
  async function create() {
    if (busy) return; if (!transcriptGroups().length) { toast("Put a clip with someone talking on the timeline first"); return; }
    busy = { f: 0, text: "Listening to your video" }; paint();
    try { const ok = await listen((f) => { busy.f = f; meter(); }); if (ok) await watch(); busy = null; if (!ok) { toast("No speech was found in this video"); paint(); return; } apply(now()); }
    catch (e) { busy = null; toast(e.message); paint(); }
  }
  function meter() { const m = $1(".lj-medidor i", box); if (m && busy) m.style.transform = `scaleX(${busy.f.toFixed(3)})`; }

  /* ── Lista de textos ── */
  function rows() {
    const list = caps(), u = usual(list), row = (c) => {
      const key = isKey(c, u), t = el("input", { type: "text", value: split(c.props.text).join(" "), spellcheck: "true", "aria-label": `Caption at ${clock(c.start)}` });
      t.addEventListener("focus", () => setTime(c.start + .02)); t.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Enter") { e.preventDefault(); t.blur(); t.closest("li").nextElementSibling?.querySelector("input")?.focus(); } else if (e.key === "Escape") { t.value = split(c.props.text).join(" "); t.blur(); } });
      t.addEventListener("change", () => { const ws = split(t.value), live = getClip(c.id); if (!live) return; edit(() => {
        if (!ws.length) { project.clips = project.clips.filter((x) => x.id !== c.id); return; }
        const L = key ? KEY : tuned(now()), m = C.metrics(L, project.width, project.height), old = times(live); live.props.text = C.wrap(ws, m.chars, Math.max(m.lines, String(live.props.text).split("\n").length)).map((l) => l.join(" ")).join("\n"); live.name = ws.join(" ");
        live.props.wordTimes = old.length === ws.length ? old : C.wordTimes({ start: 0, end: live.duration, text: ws.join(" ") });
      }); if (!ws.length) paint(); });
      return el("li", { "data-id": c.id }, el("button", { type: "button", class: "lj-hora", onclick: () => setTime(c.start + .02), title: "Go to this caption" }, clock(c.start)), t,
        el("button", { type: "button", class: "lj-destaque", "aria-pressed": String(key), title: key ? "Back to a normal caption" : "Make it a key phrase: bigger, in serif", "aria-label": "Key phrase", onclick: () => mark(c.id, !key) }, star()));
    };
    return el("ul", { class: "lj-textos" }, list.map(row));
  }
  const star = () => { const s = document.createElementNS("http://www.w3.org/2000/svg", "svg"); s.setAttribute("viewBox", "0 0 24 24"); s.innerHTML = '<path d="M12 1.5C12.6 8.2 15.8 11.4 22.5 12 15.8 12.6 12.6 15.8 12 22.5 11.4 15.8 8.2 12.6 1.5 12 8.2 11.4 11.4 8.2 12 1.5Z"/>'; return s; };
  function mark(id, on) {
    const c = getClip(id); if (!c) return; if (isGroupLocked(c)) { toastLocked(); return; } const set = extra.get(now().key);
    edit(() => { const q = { start: c.start, end: c.start + c.duration, text: split(c.props.text).join(" "), words: split(c.props.text).map((w, i) => ({ w, s: c.start + times(c)[i][0], e: c.start + times(c)[i][1] })) }, L = on ? set?.key || KEY : tuned(now()), m = C.metrics(L, project.width, project.height); q.text = C.wrap(split(q.text), m.chars, m.lines).map((l) => l.join(" ")).join("\n");
      const n = clipOf({ ...q, look: L, kind: on ? "key" : "person" }, c.track); n.id = c.id; n.start = c.start; n.duration = c.duration; if (on && now().key !== "lujan") Object.assign(n.props, { x: c.props.x, y: c.props.y }); project.clips[project.clips.indexOf(c)] = n; if (on) project.lujan = { ...(project.lujan || {}), captions: { ...now(), stand: true } }; }); setTime(c.start + .25); paint();
  }

  /* ── A aba ── */
  function slider(label, min, max, step, value, show, on) {
    const out = el("output", {}, show(value)), i = el("input", { type: "range", min, max, step, value, "aria-label": label });
    i.addEventListener("input", () => { out.textContent = show(+i.value); on(+i.value, true); }); i.addEventListener("change", () => { gesture = false; }); i.addEventListener("keydown", (e) => e.stopPropagation());
    return el("label", { class: "lj-linha" }, el("span", {}, label), i, out);
  }
  function controls(a) {
    const L = tuned(a), base = baseOf(a.key, "person"), y = L.free ? L.y : C.drop(L.y, project.width, project.height), acc = base.accent ? L.props[base.accent] : L.props.color, keys = caps().some((c) => isKey(c, usual(caps())));
    const step = (d) => change({ words: Math.max(1, Math.min(12, (L.words || 6) + d)) });
    const colour = el("input", { type: "color", value: /^#[0-9a-f]{6}$/i.test(acc) ? acc : "#ffffff", "aria-label": "Another colour" }); colour.addEventListener("input", () => change({ accent: colour.value }, true)); colour.addEventListener("change", () => { gesture = false; });
    const font = el("select", { "aria-label": "Font" }, [...new Set([base.props.font, ...FONTS])].map((f) => el("option", { value: f, selected: f === L.props.font }, f))); font.addEventListener("change", () => change({ font: font.value === base.props.font ? null : font.value }));
    return el("div", { class: "lj-ajustes" },
      slider("Size", 50, 200, 5, Math.round((a.size || 1) * 100), (v) => v + "%", (v, live) => change({ size: v / 100 }, live)),
      slider("Height", 5, 95, 1, Math.round((y + .5) * 100), (v) => v < 34 ? "Top" : v < 60 ? "Middle" : v < 80 ? "Lower" : "Bottom", (v, live) => change({ y: v / 100 - .5 }, live)),
      el("div", { class: "lj-linha" }, el("span", {}, "Words"), el("div", { class: "lj-passo" }, el("button", { type: "button", onclick: () => step(-1), "aria-label": "Fewer words at a time" }, "−"), el("b", {}, String(Math.min(12, L.words || 6))), el("button", { type: "button", onclick: () => step(1), "aria-label": "More words at a time" }, "+")), seg([["n", "Aa"], ["u", "AA"]], L.props.uppercase ? "u" : "n", (k) => change({ caps: k === "u" }), "Letters")),
      el("div", { class: "lj-linha" }, el("span", {}, "Colour"), el("div", { class: "lj-cores" }, COLORS.map((c) => el("button", { type: "button", style: `--c:${c}`, "aria-label": c, "aria-pressed": String(c === String(acc).toLowerCase()), onclick: () => change({ accent: c }) })), colour)),
      el("div", { class: "lj-linha" }, el("span", {}, "Font"), font),
      keys || project.lujan?.keys?.length ? el("label", { class: "lj-linha lj-troca" }, el("span", {}, "Key phrases stand out"), (() => { const i = el("input", { type: "checkbox", checked: keys }); i.addEventListener("change", () => change({ stand: i.checked })); return i; })()) : null);
  }
  /** As palavras já ouvidas de cada arquivo (o servidor guarda), para o tempo exato de cada uma. */
  const prime = () => { watch(); for (const g of transcriptGroups()) { const { src } = getMedia(g[0].mediaId); if (!transcriptCache.has(src)) loadTranscript(src); } };
  function paint() {
    if (state.binTab !== "captions") return; prime(); if (project.lujan?.captions?.key?.startsWith("ref:") && !extra.has(project.lujan.captions.key)) window.LujanEstilos?.remember(); const list = els.libList, top = $1(`.lj-legendas-${view} .lj-rola`, list)?.scrollTop || 0; heat(null); tiles.clear();
    const has = caps().length, a = now(); words4 = sampleCue();
    box = el("div", { class: `lj-aba lj-legendas-${view}` });
    if (busy) box.append(el("div", { class: "lj-vazio" }, el("p", {}, busy.text), el("div", { class: "lj-medidor", role: "progressbar" }, el("i")), el("p", { class: "hint" }, "It happens on this Mac. You can keep editing.")));
    else if (!has) box.append(el("div", { class: "lj-vazio" }, el("p", {}, "This video has no captions yet."), el("button", { type: "button", class: "btn primary", onclick: create }, "Create captions"), el("p", { class: "hint" }, "The app listens to the speech and writes each word at the moment it is said."), teacher()));
    if (!busy || has) {
      const grid = el("div", { class: "lj-amostras" }, [...(extra.has(a.key) ? [tile(a.key, tuned(a), true, () => { })] : []), ...Object.entries(C.STYLES).map(([k, L]) => tile(k, k === a.key ? { ...tuned(a), label: L.label } : L, !!has && k === a.key, (key) => { const b = now(); if (!caps().length) { project.lujan = { ...(project.lujan || {}), captions: { key } }; scheduleSave(); create(); return; } apply({ key, ...(b.y != null ? { y: b.y } : {}), ...(b.stand === false ? { stand: false } : {}) }); }))]);
      if (has) box.append(el("div", { class: "lj-topo" }, seg([["styles", "Styles"], ["text", "Text"]], view, (k) => { view = k; paint(); }, "Captions"), el("span", { class: "lj-conta" }, `${has} captions`)));
      if (has && view === "text") box.append(teacher());
      box.append(el("div", { class: "lj-rola" }, has && view === "text" ? rows() : grid)); if (has && view === "styles") box.append(controls(a));
    }
    list.replaceChildren(box); $1(".lj-rola", box)?.scrollTo(0, top); meter(); for (const k of tiles.keys()) still(k);
  }
  const back = restoreSnapshot; window.restoreSnapshot = function (j) {
    back(j); gesture = false; const n = TRACKS.length; ensureTracksCoverClips(); if (TRACKS.length !== n) { project.tracks = serializeTracks(); buildTrackDOM(); syncAllTrackDisabledUI(); state.dirtyTimeline = true; }   // uma faixa que saiu volta com o clipe dela
    if (state.binTab === "captions") queueMicrotask(paint);
  };
  // o vídeo mudou por fora desta aba (outro vídeo aberto, um corte na timeline, o Claude): a aba acompanha
  const sig = () => runtime.projectId + JSON.stringify(project.lujan?.captions || 0) + caps().map((c) => c.id + c.start + c.props.text + c.props.fontSize + c.props.y).join("|"); let seen = "";
  setInterval(() => { if (state.binTab !== "captions" || gesture || !box?.isConnected || document.hidden || box.contains(document.activeElement) && document.activeElement.matches("input[type=text], select")) return; const s = sig(); if (s === seen) return; seen = s; paint(); }, 700);
  window.LujanLegendas = { watch, apart, loosen, sitting, seat, sit, block, KEY, extra, caps, spoken, hold, usual, isKey, tuned, cues, put, clipOf, draw, paint, create, listen, spell, teach, prime, build, lay, mend, apply, now, split, times, sampleCue, glyph, ink, ENTER };
})();
