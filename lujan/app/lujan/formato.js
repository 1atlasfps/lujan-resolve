/* Lujan Resolve: o mesmo vídeo em outro formato (9:16, 4:3, 4:5, 1:1, 16:9).
   Ao trocar o formato, a gravação é reenquadrada em volta do rosto e as legendas e imagens
   mudam de tamanho e de lugar. Primeiro uma conta rápida (refit); depois, com o rosto de verdade,
   o acerto fino (settle): nenhum texto encosta no rosto, e um vídeo com estilo de referência recebe
   o estilo de novo, na forma nova. Na Home, "Another format" faz isso numa cópia. */
(function () {
  "use strict";
  const C = FableCutCaptions, r1 = (v) => Math.round(v * 10) / 10, r4 = (v) => Math.round(v * 1e4) / 1e4, VIS = ["video", "image", "svg", "comp"];
  const FORMATS = { reel: [1080, 1920, "9:16", "9x16"], classic: [1440, 1080, "4:3", "4x3"], post: [1080, 1350, "4:5", "4x5"], square: [1080, 1080, "1:1", "1x1"], youtube: [1920, 1080, "16:9", "16x9"] };
  const face = (S) => -S.h * (S.w > S.h ? .06 : .11), line = (S) => S.h * C.drop(.151, S.w, S.h), limit = (v, m) => Math.max(-Math.max(0, m), Math.min(Math.max(0, m), v));
  function size(c) {
    const m = c.kind === "comp" ? getComp(c.compId) : getMedia(c.mediaId), p = c.props; if (!m || !(m.width > 0)) return null;
    return { w: m.width * (1 - ((+p.cropL || 0) + (+p.cropR || 0)) / 100), h: m.height * (1 - ((+p.cropT || 0) + (+p.cropB || 0)) / 100) };
  }
  function base(c, S) {   // tamanho na tela S com escala 1
    const z = size(c); if (!z) return null; const f = c.props.fit === "cover" ? Math.max(S.w / z.w, S.h / z.h) : c.props.fit === "none" ? 1 : Math.min(S.w / z.w, S.h / z.h);
    return { w: z.w * f, h: z.h * f };
  }
  const smallest = (c) => Math.min(...(c.keyframes?.scale?.length ? c.keyframes.scale.map((k) => k.v) : [+c.props.scale || 1]));
  const fills = (c, S) => { const b = base(c, S), s = smallest(c); return !!b && b.w * s >= S.w * .985 && b.h * s >= S.h * .985; };
  const copy = (o) => (o ? JSON.parse(JSON.stringify(o)) : o);
  /** Muda x, y e escala juntos, em cada ponto de animação. */
  function each(c, fn) {
    const k = c.keyframes || {}, times = [...new Set(["x", "y", "scale"].flatMap((n) => (k[n] || []).map((q) => q.t)))].sort((a, b) => a - b), at = (n, t, d) => kfChannel(c, n, t, d);
    const vals = times.map((t) => [t, fn(at("x", t, +c.props.x || 0), at("y", t, +c.props.y || 0), at("scale", t, +c.props.scale || 1))]);
    const [x, y, s] = fn(+c.props.x || 0, +c.props.y || 0, +c.props.scale || 1); Object.assign(c.props, { x: r1(x), y: r1(y), scale: r4(s) });
    for (const [i, n] of [[0, "x"], [1, "y"], [2, "scale"]]) if (times.length && (k[n] || i < 2 && k.scale)) { const ease = new Map((k[n] || k.scale).map((q) => [q.t, q.ease])); k[n] = vals.map(([t, v]) => ({ t, v: i === 2 ? r4(v[i]) : r1(v[i]), ...(ease.get(t) ? { ease: ease.get(t) } : {}) })); }
  }
  /** A gravação no formato B, com o ponto do rosto onde estava. */
  const framed = (A, B, a, b, zoom) => (x, y, s) => { const n = zoom(s), u = (0 - x) / (a.w * s), v = (face(A) - y) / (a.h * s); return [limit(-u * b.w * n, (b.w * n - B.w) / 2), limit(face(B) - v * b.h * n, (b.h * n - B.h) / 2), n]; };
  /* ── O assunto de cada imagem, para o recorte de tela cheia não cortar a cabeça de ninguém ── */
  const focus = new Map();
  async function learn() {
    const srcs = [...new Set(project.clips.filter((c) => c.kind === "image").map((c) => getMedia(c.mediaId)?.src))].filter((s) => s && !focus.has(s)); if (!srcs.length) return;
    try { for (const [s, f] of Object.entries((await LJ.api("foco", { srcs })).focus)) focus.set(s, f); } catch (e) { console.warn("foco", e.message); }
  }
  const subject = (c) => { const f = focus.get(getMedia(c.mediaId)?.src); return f?.box && !["cropL", "cropR", "cropT", "cropB"].some((k) => +c.props[k]) ? f : null; };
  /** O centro da janela (0 a 1 na imagem) que mantém à vista a parte do assunto que já aparecia. was e now: tamanho da janela antes e agora. */
  function hold(v, was, now, lo, hi, tall) {
    const a = Math.max(lo, v - was / 2), b = Math.min(hi, v + was / 2); if (b - a < (hi - lo) * .4) return v;
    if (b - a <= now * .92) return Math.max(b + now * .04 - now / 2, Math.min(a - now * .04 + now / 2, v)); return tall ? a - now * .05 + now / 2 : (a + b) / 2;   // maior que a janela: começa pelo alto
  }
  /** Enche a tela S com a imagem, mostrando o assunto acima da legenda. from e to: quanto ela aproxima do começo ao fim. */
  function aim(c, S, from, to = from) {
    c.props.fit = "cover"; const b = base(c, S), f = subject(c), box = f?.box, tall = b.w / b.h < S.w / S.h * .8;
    const at = (n) => {
      const w = S.w / (b.w * n), h = S.h / (b.h * n); let u = .5, v = tall ? .42 : .5; if (box) { const small = f.kind === "face" && box[3] - box[1] < .12 && f.scene, [l, t, r, d] = small || box; u = (l + r) / 2; v = d - t <= h * .74 ? (t + d) / 2 + h * .06 : small || f.kind === "look" ? (t + d) / 2 : t - h * .05 + h / 2; if (small) { u = hold(u, 1, w, box[0], box[2]); v = hold(v, 1, h, box[1], box[3], true); } }   // maior que a janela: começa pelo alto; rosto pequeno: vale a cena toda, sem perder o rosto
      return [r1(limit((.5 - u) * b.w * n, (b.w * n - S.w) / 2)), r1(limit((.5 - v) * b.h * n, (b.h * n - S.h) / 2)), r4(n)];
    };
    const p = at(from), q = at(to), k = (c.keyframes ||= {}); Object.assign(c.props, { x: p[0], y: p[1], scale: p[2] }); ["x", "y", "scale"].forEach((n, i) => { delete k[n]; if (from !== to) k[n] = [{ t: 0, v: p[i] }, { t: r4(c.duration), v: q[i], ease: "ease-out" }]; });
  }
  let filled = [];
  /** Uma imagem de tela cheia continua de tela cheia: com o mesmo passeio, se couber, ou aproximando do assunto. */
  function full(c, A, B) {
    const a = base(c, A), least = Math.max(A.w / a.w, A.h / a.h), box = subject(c)?.box, ends = [0, c.duration].map((t) => ["x", "y", "scale"].map((n) => kfChannel(c, n, t, +c.props[n] || (n === "scale" ? 1 : 0))));
    c.props.fit = "cover"; const b = base(c, B);
    const go = (x, y, s) => { const n = Math.max(1, s / least), w = B.w / (b.w * n), h = B.h / (b.h * n); let u = .5 - x / (a.w * s), v = .5 - y / (a.h * s); if (box) { u = hold(u, A.w / (a.w * s), w, box[0], box[2]); v = hold(v, A.h / (a.h * s), h, box[1], box[3], true); } return { u, v, n, ok: Math.abs(u - .5) <= (1 - w) / 2 + .02 && Math.abs(v - .5) <= (1 - h) / 2 + .02 }; };
    const [p, q] = ends.map((e) => go(...e)), walk = Math.hypot(p.u - q.u, p.v - q.v);
    if (walk > .03 && p.ok && q.ok) { each(c, (x, y, s) => { const { u, v, n } = go(x, y, s); return [limit((.5 - u) * b.w * n, (b.w * n - B.w) / 2), limit((.5 - v) * b.h * n, (b.h * n - B.h) / 2), n]; }); return; }
    const z0 = Math.min(1.35, p.n), z1 = Math.min(1.35, q.n), moved = Math.hypot(ends[0][0] - ends[1][0], ends[0][1] - ends[1][1]) > A.w * .02; aim(c, B, z0, Math.abs(z1 / z0 - 1) < .02 && moved ? z0 * 1.08 : z1);   // sem espaço para andar: aproxima devagar
  }

  /* ── Título atrás da pessoa: a cena de dentro também muda de forma ── */
  const pen = document.createElement("canvas").getContext("2d"), near = (a, b) => Math.abs(a.w / a.h - b.w / b.h) < .01;
  function scene(c, A) { const k = c.kind === "comp" ? getComp(c.compId) : null, S = k && { w: k.width, h: k.height }; return k && near(S, A) && k.clips.some((x) => x.kind === "text") && k.clips.some((x) => x.kind === "video" && fills(x, S)) ? k : null; }
  const layers = (k) => k.clips.filter((x) => x.kind === "video" && x.props.fit === "cover"), SOFT = "Soft sides";   // parede, pessoa e recorte
  /** As letras do título, por unidade de corpo (altura e centro), e a altura que ele pede sem passar da largura. */
  function letters(c, k) {
    const p = c.props; pen.font = `${p.italic ? "italic " : ""}${p.weight || 400} 100px "${p.font}"`; pen.textBaseline = "middle"; const m = pen.measureText(p.uppercase ? String(p.text).toUpperCase() : p.text), up = m.actualBoundingBoxAscent / 100, down = m.actualBoundingBoxDescent / 100;
    return { cap: up + down, mid: (down - up) / 2, tall: Math.min(k.width * .93 / (m.width / 100 + (+p.letterSpacing || 0) * p.text.length / (p.fontSize || 100)) * (up + down), k.height * (broad(k) ? .2 : .13)) };
  }
  const broad = (k) => k.width >= k.height * .95, margin = (k) => k.height * (broad(k) ? .04 : .1);
  /** O título fica no alto, com o pé das letras escondido atrás do cabelo. top = onde começa o cabelo. */
  function title(k, top) {
    for (const c of k.clips) if (c.kind === "text") {
      const p = c.props, q = letters(c, k), tall = Math.min(q.tall, Math.max(k.height * .11, (top - margin(k)) / .6)), size = tall / q.cap; p.letterSpacing = r1((+p.letterSpacing || 0) * size / (p.fontSize || 100)); p.fontSize = r1(size);
      p.x = 0; p.y = r1(Math.max(margin(k), Math.min(top - tall * .6, k.height * .5)) + tall / 2 - q.mid * size - k.height / 2); for (const n of ["x", "y", "fontSize"]) if (c.keyframes) delete c.keyframes[n];
    }
  }
  function reshape(k, B) {
    const A = { w: k.width, h: k.height }, wider = B.w / B.h > A.w / A.h; for (const x of k.clips) if (["video", "image"].includes(x.kind) && (fills(x, A) || layers(k).includes(x))) { const a = base(x, A), b = base(x, B); each(x, framed(A, B, a, b, (s) => (wider ? 1 + Math.max(0, s - 1) * .15 : Math.max(1, s)))); }
    k.width = B.w; k.height = B.h; title(k, B.h * (B.w > B.h ? .2 : .27));
  }

  function refit(A, B) {
    const grow = C.side(B.w, B.h) / C.side(A.w, A.h), wider = B.w / B.h > A.w / A.h, main = project.clips.filter((c) => c.track === "V1" && VIS.includes(c.kind) && fills(c, A)), widest = Math.min(...main.map(smallest));
    const isMain = new Set(main.map((c) => c.id)), done = new Set(), loose = [], words = new Map(project.clips.filter((c) => VIS.includes(c.kind)).map((c) => [c.id, wordsTop(c.start, stop(c), A.h, null)])); filled = [];
    for (const c of project.clips) {
      if (c.kind === "text") {
        const p = c.props, move = (y) => (y > A.h * .05 && y < A.h * .42 ? line(B) + (y - line(A)) * grow : y * B.h / A.h);
        p.fontSize = r1((p.fontSize || 72) * grow); p.y = r1(move(+p.y || 0)); p.x = r1((+p.x || 0) * B.w / A.w); if (p.boxW) p.boxW = Math.round(p.boxW * B.w / A.w);
        for (const [n, f] of [["y", move], ["x", (v) => v * B.w / A.w], ["fontSize", (v) => v * grow]]) for (const q of c.keyframes?.[n] || []) q.v = r1(f(q.v));
      } else if (VIS.includes(c.kind)) {
        const a = base(c, A); if (isMain.has(c.id)) c.props.fit = "cover"; const b = base(c, B); if (!a) continue;   // a gravação que enchia a tela continua enchendo
        if (isMain.has(c.id)) each(c, framed(A, B, a, b, (s) => (wider ? 1 + Math.max(0, s / widest - 1) * .15 : Math.max(1, s * a.w / b.w * grow))));   // o ponto do rosto continua no lugar dele
        else if (done.has(c.compId) || scene(c, A)) { if (!done.has(c.compId)) { done.add(c.compId); reshape(getComp(c.compId), B); } Object.assign(c.props, { x: 0, y: 0 }); }
        else if (c.kind === "comp" && fills(c, A)) { c.props.fit = "cover"; const k = base(c, B); each(c, (x, y, s) => [limit(x * k.w / a.w, (k.w * s - B.w) / 2), limit(wider ? k.h * .21 : y * k.h / a.h, (k.h * s - B.h) / 2), s]); }   // título atrás da pessoa: mostra o alto da cena
        else if (fills(c, A)) { filled.push({ id: c.id, props: copy(c.props), keyframes: copy(c.keyframes) }); full(c, A, B); }
        else loose.push([c, a, b]);
      }
    }
    for (const [c, a, b] of loose) {   // imagem solta: mesma parte da tela, sem encostar na legenda
      const at = (n) => kfChannel(c, n, c.duration / 2, +c.props[n] || 0), x0 = at("x"), y0 = at("y"), most = Math.max(...(c.keyframes?.scale?.length ? c.keyframes.scale.map((q) => q.v) : [+c.props.scale || 1])), top = B.h * .05, under = words.get(c.id);
      const use = (S) => S.h * (S.w > S.h ? .75 : 1), big = Math.min(1, Math.max(a.w * most / A.w, a.h * most / use(A))), clear = under != null && A.h / 2 + y0 + a.h * most / 2 <= under + A.h * .01, low = clear ? wordsTop(c.start, stop(c), B.h, null) : null, floor = low == null ? B.h * .96 : low - B.h * .025;
      const least = smallest(c), strip = a.w * least >= A.w * .985 ? B.w / (b.w * least) : 0;   // faixa: vai de um lado ao outro da tela o tempo todo
      if (strip && b.h * most * strip <= floor) { const h = b.h * most * strip, y1 = Math.min(floor - h / 2, Math.max(h / 2, B.h / 2 + (Math.abs(y0) < A.h * .12 && B.w > B.h ? -B.h * .125 : y0 / A.h * B.h))) - B.h / 2; each(c, (x, y, s) => [limit(x / (a.w * s) * b.w * s * strip, (b.w * s * strip - B.w) / 2), y1 + (y - y0) / A.h * B.h, s * strip]); continue; }
      const one = Math.min(big * B.w / b.w, big * use(B) / b.h, B.h * .62 / b.h, (floor - top) / b.h) / most, w = b.w * most * one, h = b.h * most * one, mid = Math.abs(y0) < A.h * .12;
      let y1 = mid && B.w > B.h ? -B.h * .125 : y0 / A.h * B.h; if (B.h / 2 + y1 + h / 2 > floor) y1 = (mid ? (top + floor) / 2 : floor - h / 2) - B.h / 2; y1 = Math.max(top + h / 2 - B.h / 2, y1); const x1 = limit(x0 / A.w * B.w, Math.max(0, (B.w - w) / 2 - B.w * .04));
      each(c, (x, y, s) => [x1 + (x - x0) / A.w * B.w, y1 + (y - y0) / A.h * B.h, s * one]);
    }
  }

  /* ── Acerto fino, com o rosto de verdade ── */
  const cut = (l, q) => { const s = [...l].sort((a, b) => a - b); return s[Math.max(0, Math.min(s.length - 1, Math.round((s.length - 1) * q)))]; }, stop = (c) => c.start + c.duration;
  /** Onde começa, na altura, o texto de baixo que aparece entre a e b. */
  function wordsTop(a, b, H, none = H * .8) { const l = project.clips.filter((c) => c.kind === "text" && c.start < b - .1 && stop(c) > a + .1 && +c.props.y > -H * .05 && +c.props.y < H * .45).map((c) => H / 2 + +c.props.y - String(c.props.text).split("\n").length * (+c.props.fontSize || 60) * .6); return l.length ? Math.min(...l) : none; }
  /** Quanto a imagem sobe ou desce para o queixo ficar acima do texto, com o cabelo dentro do quadro quando cabe. */
  function lift(boxes, low, H) { const chin = cut(boxes.map((f) => f.b), .95), hair = cut(boxes.map((f) => f.t - f.h * .3), .05); return chin > low ? low - chin : hair < H * .03 ? Math.min(low - chin, H * .03 - hair) : 0; }
  function slide(c, S, dx, dy) { const b = base(c, S); if (Math.abs(dx) + Math.abs(dy) > 2) each(c, (x, y, s) => [limit(x + dx, (b.w * s - S.w) / 2), limit(y + dy, (b.h * s - S.h) / 2), s]); }
  function tune(map, A) {
    const M = LujanMotor, S = { w: project.width, h: project.height };
    for (const c of M.mains()) { const f = M.boxes(map, c); if (!f.length) continue; slide(c, S, S.w / S.h < A.w / A.h ? S.w / 2 - cut(f.map((q) => q.cx), .5) : 0, lift(f, wordsTop(c.start, stop(c), S.h) - S.h * .015, S.h)); }
  }
  async function people() {   // o rosto dentro de cada cena com título
    const S = { w: project.width, h: project.height }, out = []; for (const c of project.clips) { const k = scene(c, S); if (!k || out.some((q) => q.k === k)) continue; const v = layers(k), src = v.map((x) => getMedia(x.mediaId)?.src).filter(Boolean); const times = []; for (let t = 0; t <= c.duration + .01; t += .5) times.push(+v[0].in + t); let faces = {}; for (const s of src.reverse()) { try { faces = (await LJ.api("rostos", { src: s, times })).faces || {}; } catch { faces = {}; } if (Object.values(faces).some(Boolean)) break; } out.push({ k, c, f: Object.values(faces).filter(Boolean) }); }
    return out;
  }
  /** A cena com título: a pessoa inteira acima da legenda e o título atrás do cabelo. Quando falta altura, a pessoa fica um pouco menor que a parede, para o título caber em cima. */
  function stage(list) {
    const S = { w: project.width, h: project.height }, wide = broad(project), far = S.h * .015;
    for (const { k, c, f } of list) {
      const [wall, ...who] = layers(k), names = k.clips.filter((x) => x.kind === "text"); if (!f.length || !wall) continue;
      const b = base(wall, S), s = +wall.props.scale || 1, chin = cut(f.map((q) => q[1] + q[3]), .95), hairs = f.map((q) => q[1] - q[3] * .5), hair = cut(hairs, .5), near = cut(hairs, 0), tall = Math.max(...names.map((x) => letters(x, k).tall)), head = (chin - hair) * b.h * s, need = margin(k) + tall * .6;
      const under = project.clips.filter((x) => x.kind === "text" && x.start < stop(c) - .1 && stop(x) > c.start + .1 && +x.props.y > 0 && +x.props.y < S.h * .45);
      under.push(...project.clips.filter((x) => x.kind === "text" && !under.includes(x) && +x.props.y > 0 && under.some((u) => x.start < stop(u) - .04 && stop(x) > u.start + .04)));   // o destaque que entra com a linha ainda no ar anda junto com ela
      const foot = Math.max(0, ...under.map((x) => S.h / 2 + +x.props.y + String(x.props.text).split("\n").length * (+x.props.fontSize || 60) * .6));
      const give = Math.min(S.h * (wide ? .95 : .8) - foot, need + head + far - wordsTop(c.start, stop(c), S.h)); if (foot && give > 2) for (const x of under) x.props.y = r1(+x.props.y + give);   // a legenda desce um pouco para o título caber em cima
      const low = wordsTop(c.start, stop(c), S.h) - far, fit = Math.max(.5, Math.min((low - need) / head, (low - margin(k) - tall * .4) / ((chin - near) * b.h * s))), n = who.length && fit < .94 ? fit : 1;   // no momento mais perto da câmera, ainda aparece quase metade das letras
      const now = S.h / 2 + (+wall.props.y || 0) + (chin - .5) * b.h * s, at = n < 1 ? low : Math.min(low, Math.max(now, need + head)), y = (z) => at - S.h / 2 - (chin - .5) * b.h * z, back = limit(y(s), (b.h * s - S.h) / 2);
      for (const x of [wall, ...who]) { for (const q of ["x", "y", "scale"]) if (x.keyframes) delete x.keyframes[q]; Object.assign(x.props, { y: r1(back), scale: r4(s) }); const m = (x.props.masks || []).filter((q) => q.name !== SOFT); if (m.length) x.props.masks = m; else delete x.props.masks; }
      if (n < 1) wall.props.y = r1(limit(at - (chin - near) * b.h * s * n - S.h / 2 - (near - .5) * b.h * s, (b.h * s - S.h) / 2));   // a parede desce junto com o cabelo: a sombra de onde a pessoa estava fica escondida atrás dela
      if (n < 1) who.forEach((x, i) => { Object.assign(x.props, { y: r1(y(s * n)), scale: r4(s * n) }); if (!i) x.props.masks = [...(x.props.masks || []), { name: SOFT, shape: "rect", mode: x.props.masks ? "intersect" : "add", x: .5, y: .5, w: r4(1 - 160 / (b.w * s * n)), h: 4, feather: 160 }]; });   // os ombros somem aos poucos, sem corte reto
      title(k, n < 1 ? at - head * n : S.h / 2 + back + (hair - .5) * b.h * s);
    }
  }
  let turn = 0, sat = new Set();   // sat: as legendas que estavam no lugar do estilo
  async function settle(A) {
    const M = window.LujanMotor, my = ++turn, gen = runtime.projectGen, W = project.width, H = project.height; if (!M || !M.mains().length) return false;
    const [map, who] = [await M.findFaces(), await people()]; await LujanLegendas.watch(); if (my !== turn || gen !== runtime.projectGen || project.width !== W || project.height !== H || state.compCtx || snap() !== after) return false;   // já mexeram: fica como está
    const S = { w: W, h: H }; for (const q of filled) { const c = getClip(q.id); if (c) { c.props = copy(q.props); c.keyframes = copy(q.keyframes); full(c, A, S); } }   // de novo, sabendo onde está o assunto
    tune(map, A); window.LujanEstilos?.again(map); LujanLegendas.seat(sat); stage(who); LujanLegendas.apart(); LujanLegendas.sit(sat); M.above(map); runtime.compGen = (runtime.compGen || 0) + 1; M.mark(); after = snap(); state.dirtyTimeline = true; pruneSelection(); scheduleSave(); renderInspector(); seekMediaWhilePaused(); return true;
  }

  const memo = new Map(), key = (S) => `${runtime.projectId} ${S.w}x${S.h}`; let after = "";
  const snap = () => JSON.stringify({ clips: project.clips, comps: project.comps || [], lujan: project.lujan || null });
  const bring = (j) => { const s = JSON.parse(j); project.clips = s.clips; project.comps = s.comps; if (s.lujan) project.lujan = s.lujan; else delete project.lujan; runtime.compGen = (runtime.compGen || 0) + 1; };
  const plain = setCanvasSize;
  window.setCanvasSize = function (w, h) {
    const A = { w: project.width, h: project.height }, B = { w, h };
    if (project.clips.length && Math.abs(A.w / A.h - w / h) > .01 && !state.compCtx) {
      const now = snap(), known = now === after && memo.has(key(B)); turn++;
      if (known) bring(memo.get(key(B)));   // voltou sem mexer: tudo como era
      else { sat = LujanLegendas.sitting(); LujanLegendas.loosen(); LujanMotor.down(); try { refit(A, B); } catch (e) { console.error(e); bring(now); } }
      memo.set(key(A), now); after = snap(); runtime.compGen = (runtime.compGen || 0) + 1;
      runtime.undo.length = runtime.redo.length = 0; pruneSelection(); state.dirtyTimeline = true; plain(w, h); if (!known) { LujanLegendas.seat(sat); after = snap(); } window.LujanEstilos?.remember(); renderInspector();
      toast("Everything was refitted to the new format"); if (!known) api.ready = settle(A).catch((e) => { console.warn("settle", e); return false; }); return;
    }
    plain(w, h);
  };

  /* ── Uma gravação que entra na faixa principal preenche o quadro, com o rosto no lugar ── */
  const untouched = (c) => !+c.props.x && !+c.props.y && +(c.props.scale ?? 1) === 1 && !["x", "y", "scale"].some((k) => c.keyframes?.[k]?.length), pauseFor = (ms) => new Promise((ok) => setTimeout(ok, ms));
  async function fill(c) {
    const m = getMedia(c?.mediaId), gen = runtime.projectGen, S = { w: project.width, h: project.height }; if (!m || c.kind !== "video" || c.track !== "V1" || !untouched(c)) return;
    const shape = () => { const q = m.width / m.height / (S.w / S.h); return Math.min(q, 1 / q); };   // quanto da gravação continua à vista
    if (m.width > 0 && shape() < .99 && shape() >= .4) c.props.fit = "cover";   // já entra cheia; o rosto acerta o lugar em seguida
    for (let i = 0; i < 60 && !(m.width > 0 && m.duration > 0); i++) await pauseFor(250); if (!(m.width > 0) || shape() >= .99) return;
    const len = Math.min(+c.duration || m.duration, m.duration || 1e9), times = Array.from({ length: 11 }, (_, i) => Math.round(((+c.in || 0) + len * (i + .5) / 11) * 2) / 2); let faces = [];
    try { faces = Object.values((await LJ.api("rostos", { src: m.src, times: [...new Set(times)] })).faces || {}).filter(Boolean); } catch (e) { console.warn("rosto", e.message); }
    if (gen !== runtime.projectGen || project.width !== S.w || project.height !== S.h) return; let hit = false;
    for (const x of project.clips) {
      if (x.mediaId !== c.mediaId || x.kind !== "video" || x.track !== "V1" || !untouched(x) || isClipLocked(x)) continue; if (faces.length < 3) { if (shape() >= .4 && x.props.fit === "contain") { x.props.fit = "cover"; hit = true; } continue; }
      x.props.fit = "cover"; const b = base(x, S), mid = (n) => cut(faces.map(n), .5); hit = true;
      Object.assign(x.props, { x: r1(limit((.5 - mid((q) => q[0] + q[2] / 2)) * b.w, (b.w - S.w) / 2)), y: r1(limit(face(S) - (mid((q) => q[1] + q[3] / 2) - .5) * b.h, (b.h - S.h) / 2)) });
      const y = (v) => S.h / 2 + x.props.y + (v - .5) * b.h, more = lift(faces.map((q) => ({ t: y(q[1]), b: y(q[1] + q[3]), h: q[3] * b.h })), S.h / 2 + line(S) - S.h * .045, S.h); x.props.y = r1(limit(x.props.y + more, (b.h - S.h) / 2));   // o cabelo dentro do quadro, o queixo acima de onde vai a legenda
    }
    if (hit) { state.dirtyTimeline = true; scheduleSave(); renderInspector(); }
  }
  const enter = addClipFromMedia; window.addClipFromMedia = function (...a) { const c = enter(...a); if (c) api.ready = fill(c); return c; };
  for (const n of ["insertAt", "overwriteAt"]) { const put = EDIT[n]; EDIT[n] = function (...a) { const r = put.apply(EDIT, a); if (r?.clip) api.ready = fill(r.clip); return r; }; }

  /* ── Home: uma cópia do vídeo em outro formato ── */
  const details = pjDetailHtml;
  window.pjDetailHtml = function (p) {
    const html = details(p); if (!p || p.unreadable || p.archived || !p.clips) return html;
    const now = Object.entries(FORMATS).filter(([, f]) => Math.abs(f[0] / f[1] - p.width / p.height) > .01);
    return html.replace('<label class="pj-field"><span>Notes</span>', `<div class="lj-versoes"><span>Another format, in a copy</span><div>${now.map(([k, f]) => `<button type="button" data-lj-versao="${k}" title="Make a ${f[0]} × ${f[1]} copy of this video"><i style="aspect-ratio:${f[0]}/${f[1]}"></i>${f[2]}</button>`).join("")}</div></div><label class="pj-field"><span>Notes</span>`);
  };
  async function version(p, kind) {
    const f = FORMATS[kind]; if (!p || !f || pj.busy) return; if (exportBusy()) { toast("Wait for the export to finish first"); return; }
    const root = p.name.replace(/ \d+x\d+$/, "") + " " + f[3]; let name = root, n = 2; while (pj.list.some((q) => q.name === name)) name = `${root} ${n++}`;
    pj.busy = true;
    try {
      if (!(await flushSaveBeforeSwitch())) return;
      await pjSnapThumb(); pj.selfSwitch = true;
      const out = await pjPost({ action: "duplicate", id: p.id, name, open: true }); if (!out) return;
      await syncFromServer(true); fetch("/api/lujan/pasta", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ from: p.id, to: runtime.projectId }) }).catch(() => { });
      setCanvasSize(f[0], f[1]); document.querySelector('#ljAreas [data-area="edit"]').click(); toast(`${name} is open. The original wasn't changed.`);
      await Promise.race([api.ready, new Promise((ok) => setTimeout(ok, 15000))]);   // o acerto fino termina antes de trocar de vídeo
    } finally { pj.busy = false; pj.selfSwitch = false; }
  }
  document.querySelector("#projectsOverlay").addEventListener("click", (e) => {
    const b = e.target.closest("[data-lj-versao]"); if (!b) return; e.stopPropagation(); version(pj.list.find((p) => p.id === pj.sel), b.dataset.ljVersao);
  }, true);
  const api = window.LujanFormato = { refit, FORMATS, base, fills, face, line, learn, aim, slide, ready: null };
})();
