/* Lujan Resolve: o desenho dos carrosséis. O mesmo código desenha a tela, as miniaturas e o arquivo final.
   Medidas em pontos do slide (sempre 1080 de largura). Um carrossel é {w, h, slides: [{bg, items: [...]}]}; os itens vão do fundo para a frente:
   text {x, y, w, at, text, font…}   y é a borda que fica parada quando o texto cresce: at = top, middle ou bottom
   picture {x, y, w, h, src, iw, ih, fx, fy, zoom…}   fx, fy: ponto da imagem que fica no meio do quadro
   logo {x, y, w, part}  ·  shape {x, y, w, h, color} */
(function (root, make) {
  const api = make(); if (typeof module === "object" && module.exports) module.exports = api; else root.Carrossel = api;
})(typeof self !== "undefined" ? self : globalThis, function () {
  "use strict";
  const FORMATS = { "4:5": [1080, 1350], "3:4": [1080, 1440], "1:1": [1080, 1080] }, MAX = 20;
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), rid = () => Math.random().toString(36).slice(2, 9), sum = (l, f) => l.reduce((n, x) => n + f(x), 0);
  const formatOf = (d) => Object.keys(FORMATS).find((k) => FORMATS[k][1] === d.h) || "4:5";

  /* ── Texto ── as palavras entre *asteriscos* são o destaque: outra letra e outro tamanho, na mesma frase */
  const FONTS = { "Helvetica Neue": [300, 400, 500, 700], "Avenir Next": [400, 500, 600, 700, 800], "Avenir Next Condensed": [400, 500, 600, 700, 800], Futura: [500, 700], Impact: [400], "DIN Condensed": [700], "Arial Black": [900],
    "Times New Roman": [400, 700], Georgia: [400, 700], Didot: [400, 700], "Bodoni 72": [400, 700], Baskerville: [400, 600, 700], "American Typewriter": [300, 400, 600, 700], Rockwell: [400, 700], "Marker Felt": [400, 700], Menlo: [400, 700] };
  const known = new Map(), laid = new Map(), keep = (map, k, make, max) => { let v = map.get(k); if (v === undefined) { if (map.size > max) map.clear(); map.set(k, v = make()); } return v; };
  function pen(ctx, s) {   // sempre a 100: as medidas crescem na mesma proporção em qualquer tamanho
    ctx.font = `${s.italic ? "italic " : ""}${s.weight || 400} 100px "${s.font || "Helvetica Neue"}", "Helvetica Neue", sans-serif`;
    ctx.letterSpacing = `${s.spacing || 0}px`; ctx.fontKerning = "normal"; ctx.textRendering = "geometricPrecision"; ctx.textAlign = "left"; ctx.textBaseline = "alphabetic"; ctx.direction = "ltr";
  }
  const tag = (s) => `${s.font}|${s.weight}|${s.italic ? 1 : 0}|${s.spacing || 0}`;
  const wide = (ctx, s, t) => keep(known, tag(s) + "|" + t, () => { pen(ctx, s); return ctx.measureText(t).width - (s.spacing || 0); }, 9000);
  const tall = (ctx, s) => keep(known, tag(s) + "|↕", () => { pen(ctx, s); return ctx.measureText("H").actualBoundingBoxAscent; }, 9000);   // altura da maiúscula
  /** O destaque de um texto: o que ele não disser vale igual ao resto. */
  const keyOf = (t) => ({ font: t.font, weight: t.weight, italic: t.italic, spacing: t.spacing, scale: 1, color: t.color, ...(t.key || {}), ...(t.key?.color ? {} : { color: t.color }) });
  function split(text, caps) {
    const marks = ((text.match(/\*/g) || []).length >> 1) * 2, paras = [[]]; let seen = 0, key = false, word = null;
    const push = () => { if (word) paras.at(-1).push(word); word = null; };
    for (const ch of caps ? text.toLocaleUpperCase() : text) {
      if (ch === "*" && seen < marks) { seen++; key = !key; }
      else if (ch === "\n") { push(); paras.push([]); } else if (ch === " " || ch === "\t") push();
      else { word ||= []; const last = word.at(-1); if (last && last.key === key) last.s += ch; else word.push({ s: ch, key }); }
    }
    push(); return paras;
  }
  const plain = (text) => split(text || "", false).map((p) => p.map((w) => w.map((x) => x.s).join("")).join(" ")).join("\n");
  const SHORT = /^(a|o|e|é|à|as|os|ao|de|da|do|das|dos|em|no|na|nos|nas|um|uma|com|por|que|se|me|te|eu|mas|meu|minha|pra|the|an|of|to|in|and|or|i|y|el|la|un|en|los|las|con|mi|tu)$/i;
  /** Divide em linhas: parecidas entre si, com o menor número possível e sem deixar "de", "a", "que" pendurados no fim.
      No texto espalhado (spread) o que conta é o vão entre as palavras: nem colado, nem aberto demais, nem palavra sozinha. */
  function rows(ws, gap, max, spread) {
    const n = ws.length; if (!n) return { list: [[0, 0]], cost: 0 };
    let fewest = 1, w = 0; for (const x of ws) { const add = w ? gap + x.w : x.w; if (w && w + add > max) { fewest++; w = x.w; } else w += add; }
    const price = (a, b, width) => {   // ws[a..b), já com os espaços normais
      const hang = (b < n && ws[b - 1].short ? (spread ? .5 : .09) : 0) + (b < n && !spread && ws[b - 1].key && ws[b].key ? .22 : 0); if (!spread) return ((max - width) / max) ** 2 + hang + (b === n && b - a === 1 && a && width < max * .3 ? .2 : 0);
      if (b - a === 1) return n === 1 ? 0 : width > max * .7 ? .9 : 14; const g = (max - (width - gap * (b - a - 1))) / (b - a - 1) / 100, wideness = Math.max(0, g - .75) / 1.1; return (wideness < 1 ? wideness ** 2 : wideness * 1.6 - .6) + (g < .22 ? 1.5 : 0) + hang;
    };
    const solve = (lines) => {
      const best = Array.from({ length: lines + 1 }, () => new Float64Array(n + 1).fill(Infinity)), from = Array.from({ length: lines + 1 }, () => new Int16Array(n + 1)); best[0][0] = 0;
      for (let l = 1; l <= lines; l++) for (let b = l; b <= n; b++) { let width = -gap; for (let a = b - 1; a >= l - 1; a--) { width += ws[a].w + gap; if (width > max && a < b - 1) break; const c = best[l - 1][a] + price(a, b, width); if (c < best[l][b]) { best[l][b] = c; from[l][b] = a; } } }
      const list = []; for (let l = lines, b = n; l > 0; b = from[l][b], l--) list.unshift([from[l][b], b]); return { list, cost: best[lines][n] / lines + (spread ? lines * .1 : 0) };
    };
    let out = solve(fewest); if (spread) for (const l of [fewest + 1, fewest + 2]) if (l <= n) { const o = solve(l); if (o.cost < out.cost) out = o; } return out;
  }
  /** As linhas de um texto, sem a posição no slide: guardadas, porque medir custa. */
  function core(ctx, t) {
    return keep(laid, JSON.stringify([t.text, t.w, t.size, t.fit, t.font, t.weight, t.italic, t.spacing, t.line, t.caps, t.align, t.key]), () => {
      const K = keyOf(t), style = (key) => (key ? K : t), scale = (key) => (key ? K.scale || 1 : 1), paras = split(t.text || " ", t.caps), w100 = (x) => wide(ctx, style(x.key), x.s) * scale(x.key), spread = t.align === "spread";
      const all = paras.map((p) => p.map((parts) => ({ parts, w: sum(parts, w100), key: parts[0].key && parts.at(-1).key, short: SHORT.test(parts.map((x) => x.s).join("")) })));
      const gap = wide(ctx, t, "n n") - 2 * wide(ctx, t, "n"), longest = Math.max(1, ...all.flat().map((x) => x.w)), size = Math.min(t.size * (t.fit || 1), t.w / longest * 100), max = t.w / size * 100, lines = []; let y = 0, before = 1, cost = 0;   // a palavra mais longa nunca é cortada
      for (const p of all) {
        if (!p.length) { y += size * (t.line || 1.2) * .62; before = 1; continue; }   // linha em branco: um respiro
        const cut = rows(p, gap, max, spread); cost += cut.cost;
        for (const [a, b] of cut.list) {
          const ws = p.slice(a, b), m = Math.max(...ws.flatMap((x) => x.parts.map((q) => scale(q.key)))), cap = Math.max(...ws.flatMap((x) => x.parts.map((q) => tall(ctx, style(q.key)) * scale(q.key)))) * size / 100;
          y += lines.length ? size * (t.line || 1.2) * (.75 * m + .25 * before) : cap; before = m;
          const spaces = ws.slice(1).map((x, i) => (x.key && ws[i].key ? wide(ctx, K, "n n") - 2 * wide(ctx, K, "n") : gap) * (x.key && ws[i].key ? K.scale || 1 : 1)), natural = (sum(ws, (x) => x.w) + sum(spaces, (x) => x)) * size / 100;
          const open = spread && ws.length > 1 ? (t.w - sum(ws, (x) => x.w) * size / 100) / (ws.length - 1) : 0, width = open ? t.w : natural;
          let x = t.align === "left" || open ? 0 : t.align === "right" ? t.w - width : (t.w - width) / 2; const x0 = x, runs = [];
          ws.forEach((word, i) => {
            if (i) x += open || spaces[i - 1] * size / 100;
            for (const q of word.parts) {
              const last = runs.at(-1); if (last && last.key === q.key && !open) last.s += (q === word.parts[0] ? " " : "") + q.s; else runs.push({ s: q.s, x, key: q.key });   // a frase inteira num traço só, com o ajuste entre letras
              x += w100(q) * size / 100;
            }
          });
          lines.push({ y, x: x0, w: width, cap, m, runs });
        }
      }
      return { size, h: Math.max(1, y), lines, cost };
    }, 900);
  }
  /** Onde cai cada linha. A caixa vai do alto da primeira maiúscula à base da última linha, para o alinhamento ser o que o olho vê. */
  function lay(ctx, t) {
    const c = core(ctx, t), top = t.y - (t.at === "bottom" ? c.h : t.at === "middle" ? c.h / 2 : 0);
    return { ...c, top, boxes: c.lines.map((l) => [t.x + l.x, top + l.y - l.cap, t.x + l.x + l.w, top + l.y + c.size * l.m * .2]) };
  }
  function text(ctx, t, k) {
    const L = lay(ctx, t), K = keyOf(t);
    if (t.card) {
      const p = t.card.pad ?? 26, q = t.card.padX ?? p, x0 = Math.min(...L.lines.map((l) => l.x)), x1 = Math.max(...L.lines.map((l) => l.x + l.w));
      ctx.fillStyle = t.card.color || "#ffffff"; ctx.beginPath(); ctx.roundRect(t.x + x0 - q, L.top - p, x1 - x0 + 2 * q, L.h + 2 * p, Math.min(t.card.radius || 0, L.h / 2 + p)); ctx.fill();
    }
    for (const pass of t.halo > 0 ? ["halo", "ink"] : ["ink"]) for (const l of L.lines) for (const r of l.runs) {
      const s = r.key ? K : t, f = L.size / 100 * (r.key ? K.scale || 1 : 1);
      ctx.save(); ctx.translate(t.x + r.x, L.top + l.y); ctx.scale(f, f); pen(ctx, s);
      if (pass === "halo") {   // o mesmo contorno escuro e macio das legendas dos vídeos
        ctx.filter = `blur(${(.254 * t.halo * k).toFixed(2)}px)`; ctx.lineJoin = "round"; ctx.lineWidth = Math.max(2, .36 * t.halo) / f; ctx.strokeStyle = "rgba(0,0,0,.73)"; ctx.strokeText(r.s, 0, 0);
      } else { ctx.fillStyle = s.color || "#ffffff"; ctx.fillText(r.s, 0, 0); }
      ctx.restore();
    }
  }

  /* ── Imagem ── */
  function crop(it) {
    const iw = it.iw || 1, ih = it.ih || 1, k = Math.max(it.w / iw, it.h / ih) * Math.max(1, it.zoom || 1), sw = Math.min(iw, it.w / k), sh = Math.min(ih, it.h / k);
    return { k, sw, sh, sx: clamp((it.fx ?? .5) * iw - sw / 2, 0, iw - sw), sy: clamp((it.fy ?? .5) * ih - sh / 2, 0, ih - sh) };
  }
  /** Uma caixa da imagem (de 0 a 1) em pontos do slide. */
  const onSlide = (it, b) => { const c = crop(it); return [it.x + (b[0] * it.iw - c.sx) * c.k, it.y + (b[1] * it.ih - c.sy) * c.k, it.x + (b[2] * it.iw - c.sx) * c.k, it.y + (b[3] * it.ih - c.sy) * c.k]; };
  /** O que há na imagem atrás das caixas (em pontos do slide): brilho e detalhe, de 0 a 255, pelo mapa de 12 × 12 feito quando ela entrou. */
  function behind(it, boxes) {
    if (!it.map || it.map.length < 576) return { light: 110, busy: 40 }; const c = crop(it); let n = 0, light = 0, busy = 0; const seen = [];
    for (const b of boxes) {
      const g = [(b[0] - it.x) / c.k + c.sx, (b[1] - it.y) / c.k + c.sy, (b[2] - it.x) / c.k + c.sx, (b[3] - it.y) / c.k + c.sy].map((v, i) => v / (i % 2 ? it.ih : it.iw) * 12);
      for (let y = Math.max(0, Math.floor(g[1])); y < Math.min(12, g[3]); y++) for (let x = Math.max(0, Math.floor(g[0])); x < Math.min(12, g[2]); x++) { const i = (y * 12 + x) * 4, a = (Math.min(x + 1, g[2]) - Math.max(x, g[0])) * (Math.min(y + 1, g[3]) - Math.max(y, g[1])), l = parseInt(it.map.slice(i, i + 2), 16); n += a; light += a * l; busy += a * parseInt(it.map.slice(i + 2, i + 4), 16); seen.push(l); }
    }
    return n ? { light: light / n, busy: busy / n + (Math.max(...seen) - Math.min(...seen)) * .12 } : { light: 110, busy: 40 };
  }
  function picture(ctx, it, pic, screen) {
    const b = it.src && pic?.(it.src); ctx.save(); ctx.beginPath(); ctx.roundRect(it.x, it.y, it.w, it.h, Math.min(it.radius || 0, it.w / 2, it.h / 2)); ctx.save(); ctx.clip();
    if (b) {
      const c = crop(it), u = b.width / it.iw, v = b.height / it.ih; ctx.imageSmoothingQuality = "high"; if (it.bw) ctx.filter = "grayscale(1)";
      ctx.drawImage(b, c.sx * u, c.sy * v, c.sw * u, c.sh * v, it.x, it.y, it.w, it.h); ctx.filter = "none";
      if (it.shade > 0) {
        const a = clamp(it.shade / 100, 0, 1), from = it.shadeFrom || "bottom";
        if (from === "all") ctx.fillStyle = `rgba(0,0,0,${a})`;
        else { const g = from === "top" ? ctx.createLinearGradient(0, it.y, 0, it.y + it.h * .72) : ctx.createLinearGradient(0, it.y + it.h, 0, it.y + it.h * .28); for (const [p, q] of [[0, 1], [.28, .86], [.55, .5], [.8, .15], [1, 0]]) g.addColorStop(p, `rgba(0,0,0,${(a * q).toFixed(3)})`); ctx.fillStyle = g; }
        ctx.fillRect(it.x, it.y, it.w, it.h);
      }
    } else if (screen) {
      ctx.fillStyle = "#141414"; ctx.fillRect(it.x, it.y, it.w, it.h); ctx.strokeStyle = "#ffffff66"; ctx.lineWidth = 2; ctx.setLineDash(it.src ? [] : [14, 12]); ctx.strokeRect(it.x + 1, it.y + 1, it.w - 2, it.h - 2);
      if (!it.src) { const s = Math.min(it.w, it.h) * .09, x = it.x + it.w / 2, y = it.y + it.h / 2; ctx.setLineDash([]); ctx.lineWidth = 3; ctx.strokeStyle = "#ffffff"; ctx.beginPath(); ctx.moveTo(x - s, y); ctx.lineTo(x + s, y); ctx.moveTo(x, y - s); ctx.lineTo(x, y + s); ctx.stroke(); }
    }
    ctx.restore(); if (it.border > 0) { ctx.lineWidth = it.border; ctx.strokeStyle = it.borderColor || "#ffffff"; ctx.stroke(); } ctx.restore();
  }

  /* ── Marca ── a estrela e as letras do logotipo do Kevin */
  const STAR = "M547.00 112.00C564.42 429.97 634.06 520.10 984.00 528.00C631.42 536.29 537.96 625.33 538.50 958.00C522.70 608.17 461.85 529.93 96.00 528.00C416.30 512.62 551.15 413.31 547.00 112.00ZM551.00 293.00C533.44 410.85 445.83 474.91 333.00 502.00C503.65 498.84 557.06 448.97 551.00 293.00ZM747.00 543.00C567.10 534.40 522.47 581.73 533.00 748.00C539.34 634.66 620.86 566.12 747.00 543.00Z", LETTERS = "M157.50 481.87L186.50 481.81L187.50 481.87L188.74 482.50L189.00 488.50L188.87 585.50L188.90 586.50L189.50 587.47L284.89 587.50L285.50 587.69L285.98 588.50L286.01 615.50L285.50 616.24L284.50 616.50L163.50 616.46L157.50 616.39L156.50 616.01L156.20 615.50L156.17 608.50L156.55 486.50L156.76 482.50ZM295.75 482.50L296.50 481.95L297.50 481.89L322.50 481.79L326.50 481.85L327.64 482.50L328.07 552.50L329.30 561.50L331.20 567.50L333.16 571.50L336.50 576.36L339.50 579.61L344.50 583.57L348.50 585.71L354.50 588.02L358.50 589.04L365.50 590.03L378.50 589.96L384.50 588.98L391.50 586.80L397.50 583.53L401.50 580.64L405.64 576.50L409.61 570.50L411.07 567.50L412.60 562.50L413.54 555.50L413.03 485.50L413.04 483.50L413.50 482.31L414.50 481.92L416.50 481.89L444.50 482.02L444.94 482.50L445.14 484.50L445.50 513.50L445.62 555.50L444.76 564.50L442.04 575.50L439.58 581.50L436.95 586.50L433.78 591.50L429.58 596.50L420.50 604.73L413.21 609.50L405.35 613.50L394.50 617.02L385.50 618.86L372.50 619.96L360.50 619.49L349.50 617.92L341.50 615.78L332.50 612.50L326.84 609.50L319.98 604.50L313.35 598.50L307.73 591.50L304.02 585.50L301.28 579.50L299.20 573.50L298.21 569.50L297.21 564.50L296.32 555.50L295.43 484.50ZM561.50 482.07L562.08 483.50L562.34 512.50L562.51 551.50L562.44 559.50L562.05 563.50L561.54 567.50L559.76 575.50L557.53 581.50L553.83 588.50L548.50 595.85L540.18 603.50L534.50 607.66L524.50 612.54L521.50 613.68L515.50 615.20L511.50 616.00L503.50 616.64L448.50 616.37L446.50 616.22L445.97 615.50L458.50 590.79L459.50 589.00L460.50 588.11L503.50 587.88L507.50 587.05L513.50 584.83L517.83 582.50L522.62 578.50L525.73 574.50L527.83 570.50L529.65 565.50L530.83 559.50L530.39 483.50L530.62 482.50L531.50 481.77ZM663.50 481.95L663.87 482.50L663.50 483.49L656.55 497.50L614.65 577.50L602.20 600.50L594.50 615.65L593.50 616.36L592.50 616.47L562.50 616.38L560.50 616.04L560.27 615.50L563.42 609.50L581.72 576.50L632.42 482.50L633.50 481.87L634.50 481.76ZM740.50 616.45L711.50 616.46L708.50 616.20L707.84 615.50L674.25 551.50L654.42 512.50L664.50 491.64L668.50 483.40L669.50 482.47L670.50 483.62L740.81 614.50L741.31 615.50ZM747.68 482.50L748.50 481.93L752.50 481.84L775.50 481.85L776.50 482.30L864.50 567.62L870.50 573.06L871.29 572.50L871.51 564.50L870.96 527.50L870.65 485.50L870.87 482.50L871.50 481.88L897.50 481.82L901.50 481.90L902.31 482.50L902.60 485.50L902.79 504.50L903.29 613.50L903.28 615.50L902.50 616.28L874.50 616.37L872.50 616.02L804.97 551.50L781.50 528.35L780.50 527.85L780.02 528.50L780.03 532.50L780.89 615.50L780.50 616.03L779.50 616.33L750.50 616.37L749.50 616.12L749.08 615.50L748.39 567.50L747.44 487.50Z";
  const MARKS = { full: [96, 90, 888, 890], star: [96, 90, 888, 890], letters: [155, 480, 749, 141] }; let star = null, letters = null;
  const logoH = (it) => { const v = MARKS[it.part] || MARKS.letters; return it.w * v[3] / v[2]; };
  function logo(ctx, it) {
    star ||= new Path2D(STAR); letters ||= new Path2D(LETTERS); const v = MARKS[it.part] || MARKS.letters, k = it.w / v[2], base = ctx.globalAlpha;
    ctx.save(); ctx.translate(it.x, it.y); ctx.scale(k, k); ctx.translate(-v[0], -v[1]); ctx.fillStyle = it.color || "#ffffff"; ctx.strokeStyle = it.color || "#ffffff";
    if (it.part !== "letters") { if (it.line) { ctx.lineWidth = it.line / k; ctx.stroke(star); } else { if (it.part === "full") ctx.globalAlpha = base * .16; ctx.fill(star, "evenodd"); ctx.globalAlpha = base; } }
    if (it.part !== "star") ctx.fill(letters, "evenodd"); ctx.restore();
  }

  function boxOf(ctx, it) {
    if (it.kind === "text") { const L = lay(ctx, it); return { x: it.x, y: L.top, w: it.w, h: L.h }; }
    return { x: it.x, y: it.y, w: it.w, h: it.kind === "logo" ? logoH(it) : it.h };
  }
  function item(ctx, it, { pic, k, screen }) {
    ctx.save(); if (it.alpha != null) ctx.globalAlpha = clamp(it.alpha, 0, 1);
    if (it.kind === "text") text(ctx, it, k); else if (it.kind === "picture") picture(ctx, it, pic, screen); else if (it.kind === "logo") logo(ctx, it);
    else if (it.kind === "shape") { ctx.fillStyle = it.color || "#ffffff"; ctx.beginPath(); ctx.roundRect(it.x, it.y, it.w, it.h, Math.min(it.radius || 0, it.w / 2, it.h / 2)); ctx.fill(); }
    ctx.restore();
  }
  /** Desenha o slide i. `pic(src)` devolve a imagem já aberta; k é o tamanho (1 = 1080 de largura); screen mostra os quadros ainda vazios. */
  function draw(ctx, doc, i, { pic, k = 1, screen = false, only } = {}) {
    const sl = doc.slides[i]; if (!sl) return;
    ctx.save(); ctx.setTransform(k, 0, 0, k, 0, 0); ctx.globalAlpha = 1; ctx.filter = "none"; ctx.beginPath(); ctx.rect(0, 0, doc.w, doc.h); ctx.clip(); ctx.fillStyle = sl.bg || "#000000"; ctx.fillRect(0, 0, doc.w, doc.h);
    for (let j = Math.max(0, i - 3); j < i; j++) for (const it of doc.slides[j].items) if (it.flow && it.x + it.w > (i - j) * doc.w + 1) { ctx.save(); ctx.translate((j - i) * doc.w, 0); item(ctx, it, { pic, k, screen }); ctx.restore(); }   // a imagem que continua do slide anterior
    for (const it of sl.items) if (!only || only(it)) item(ctx, it, { pic, k, screen });
    ctx.restore();
  }

  /* ── Estilos ── a receita de um carrossel: letra, cores e onde fica cada coisa em cada tipo de slide.
     layouts: cover (capa), words (só texto), picture (imagem na tela toda), card (imagem com moldura sobre uma cor), person (pessoa com imagens por cima), cta (final).
     Medidas em partes da largura do slide; `cy` é a altura do centro (0 a 1). */
  const KEY = { font: "Times New Roman", weight: 700, italic: true, spacing: -1, scale: 1.2 };   // o destaque aprovado para os vídeos do Kevin
  const HOUSE = {
    v: 1, kind: "carousel", id: "lujan", name: "LUJAN", margin: .078, colors: { bg: "#000000", text: "#ffffff" }, rhythm: ["picture", "card"],
    type: { title: { font: "Helvetica Neue", weight: 700, size: .088, line: 1.06, spacing: -2.5 }, key: KEY, body: { font: "Helvetica Neue", weight: 400, size: .041, line: 1.36, spacing: 0 }, small: { font: "Helvetica Neue", weight: 500, size: .027, line: 1.3, spacing: 0 } },
    layouts: { cover: { full: true, at: "bottom", align: "left", size: 1.16, shade: 72 }, words: { at: "middle", align: "left" }, picture: { full: true, at: "bottom", align: "left", size: .76, shade: 66 },
      card: { frames: [[.078, .5, .844, .8]], at: "bottom", align: "left", size: .66, border: 0 }, person: { full: true, at: "middle", align: "left", size: .62, frames: [[.1, .5, .36, .4], [.46, .62, .42, .46]] }, cta: { at: "middle", align: "left", size: 1.1 } },
  };
  const LOOKS = { cover: "Cover", words: "Words only", picture: "Full picture", card: "Framed picture", person: "Pictures on top", cta: "Ending" };
  const rgb = (h) => [1, 3, 5].map((i) => parseInt(String(h || "#000000").slice(i, i + 2), 16) || 0), lin = (v) => (v /= 255, v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4);
  const lum = (h) => { const c = Array.isArray(h) ? h : rgb(h); return .2126 * lin(c[0]) + .7152 * lin(c[1]) + .0722 * lin(c[2]); }, ratio = (a, b) => (Math.max(a, b) + .05) / (Math.min(a, b) + .05), apart = (a, b) => ratio(lum(a), lum(b));
  /** O estilo com as cores do Kevin (preto e branco) no lugar das cores da referência. */
  function mine(S) {
    const swap = (c) => (c ? (lum(c) > .5 ? "#ffffff" : "#000000") : c), o = structuredClone(S), light = lum(S.colors.bg) > .5; o.colors = { ...o.colors, bg: swap(S.colors.bg), text: light ? "#000000" : "#ffffff" };
    for (const L of Object.values(o.layouts)) { if (L.bg) L.bg = swap(L.bg); if (L.color) L.color = L.bg ? (lum(L.bg) > .5 ? "#000000" : "#ffffff") : swap(L.color); if (L.card) L.card = { ...L.card, color: swap(L.card.color) }; }
    if (o.type.key?.color) delete o.type.key.color; return o;
  }
  /** Do estilo de edição lido num vídeo para um estilo de carrossel: as mesmas letras, cores, lugares e ritmo. */
  function fromVideo(r) {
    const c = r.captions, on = c.over || {}, k = (r.frame?.[1] || 1920) / (r.frame?.[0] || 1080), card = { ...c, ...(on.card || {}) }, pic = { ...c, ...(on.picture || {}) }, base = card.size || c.size || .053, serif = /times|georgia|didot|bodoni|baskerville/i.test(c.font);
    const slot = (b) => [b[0], b[1] + b[3] / 2, b[2], b[3] * k], bg = r.pictures?.card?.color || "#000000", text = lum(bg) > .5 ? "#000000" : "#ffffff", spread = !!pic.spread, side = spread ? "spread" : "center", tight = serif || card.weight < 600 ? 0 : -1;
    const order = (r.scenes || []).map((s) => ({ person: "picture", picture: "picture", card: "card" })[s.k]).filter(Boolean), rhythm = order.filter((x, i) => x !== order[i - 1]);
    const type = (s) => ({ font: s.font, weight: s.weight || 700, italic: !!s.italic }), caps = c.case === "upper";
    return {
      v: 1, kind: "carousel", id: r.id, name: r.name, ref: [r.ref || r.id], by: r.by || "", read: r.read || "", from: "video", margin: .1, colors: { bg, text }, rhythm: rhythm.length ? rhythm : ["card", "picture"],
      type: { title: { ...type(card), size: base * 1.08, line: 1.2, spacing: tight, caps }, key: serif ? { font: "Helvetica Neue", weight: 700, italic: false, spacing: -1, scale: .9 } : { ...KEY, scale: 1.24 },
        body: { font: c.font, weight: 400, italic: false, size: .039, line: 1.36, spacing: 0 }, small: { font: c.font, weight: 400, size: .026, line: 1.3, spacing: 0 } },
      layouts: {
        cover: { full: true, at: "middle", cy: .5 + (pic.y || 0), align: side, size: (pic.size || base) / base * 1.5, type: type(pic) }, words: { bg, at: "middle", align: side, size: 1.3 },
        picture: { full: true, at: "middle", cy: .5 + (pic.y || 0), align: side, size: (pic.size || base) / base, type: type(pic) },
        card: { bg, frames: (r.pictures?.card?.places?.length ? r.pictures.card.places : [[.133, .285, .683, .421]]).map(slot), at: "top", align: spread ? "spread" : "center" },
        person: { full: true, at: "middle", cy: .5 + (c.y || 0), align: "center", type: type({ ...c, weight: Math.max(400, c.weight || 400) }), frames: (r.pictures?.places?.length ? r.pictures.places : [[.167, .551, .308, .262], [.45, .696, .383, .248]]).slice(0, r.pictures?.pile || 2).map(slot) },
        cta: { bg, at: "middle", align: side, size: 1.4 },
      },
    };
  }

  /* ── Arrumar um slide ── cada texto e imagem no lugar que o estilo manda, sem texto sobre rosto nem para fora */
  const partOf = (sl, p) => sl.items.find((x) => x.kind === "text" && x.part === p), picsOf = (sl) => sl.items.filter((x) => x.kind === "picture" && !x.free);
  const portrait = (p) => !!p?.faces?.length && (p.from?.video || p.faces.some((b) => b[3] - b[1] > .13));
  function lookOf(doc, i, S) {
    const sl = doc.slides[i], pics = picsOf(sl), has = (n) => !!S.layouts[n];
    if (sl.look && has(sl.look) && (pics.length || !["picture", "card", "person"].includes(sl.look))) return sl.look;
    if (!pics.length) return i === 0 && has("cover") ? "cover" : i === doc.slides.length - 1 && (sl.role === "cta") && has("cta") ? "cta" : "words";
    if (i === 0 && has("cover")) return "cover";
    if (sl.role === "cta" && has("cta") && !portrait(pics[0])) return "cta";
    if (portrait(pics[0])) return pics.length > 1 && has("person") ? "person" : "picture"; if (pics.length > 1) return "card";
    const beat = (S.rhythm || []).filter((x) => x === "card" || x === "picture"), nth = doc.slides.slice(0, i).filter((s, j) => j && picsOf(s).length === 1 && !portrait(picsOf(s)[0])).length, next = beat.length ? beat[nth % beat.length] : "card";
    return next === "picture" && crowded(pics[0], doc.w, doc.h) > .95 ? "card" : next;   // imagem cheia demais para levar texto por cima: vai com moldura
  }
  const cross = (a, b) => Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
  const wider = (b, up, side, down) => { const w = b[2] - b[0], h = b[3] - b[1]; return [b[0] - w * side, b[1] - h * up, b[2] + w * side, b[3] + h * down]; };
  const facesOf = (it) => (it.faces || []).map((b) => wider(onSlide(it, b), .16, .06, .1)), headsOf = (it) => (it.faces || []).map((b) => wider(onSlide(it, b), .98, .16, .1));   // o rosto; a cabeça com o cabelo
  /** Quanto a imagem aguenta texto por cima quando ocupa o slide todo: 0 = tem um lugar calmo e o assunto cabe inteiro. */
  function crowded(p, W, H) {
    const t = { ...p, x: 0, y: 0, w: W, h: H, zoom: 1 }; if (!p.map || !p.iw) return 0; const b = p.focus && p.focus.kind !== "none" ? p.focus.box : null; if (b) { t.fx = (b[0] + b[2]) / 2; t.fy = (b[1] + b[3]) / 2; }
    const area = (r) => (r[2] - r[0]) * (r[3] - r[1]), q = b ? onSlide(t, b) : null, lost = q ? 1 - cross(q, [0, 0, W, H]) / area(q) : 0;
    const zones = [[.1, .1, .9, .32], [.1, .4, .9, .62], [.1, .7, .9, .92]].map((z) => [z[0] * W, z[1] * H, z[2] * W, z[3] * H]); return Math.max(0, lost - .1) * 4 + Math.min(...zones.map((z) => behind(t, [z]).busy / 55 + (q ? cross(z, q) / area(q) * 1.6 : 0)));
  }
  /** Textos empilhados entre y0 e y1; encolhem juntos até caber. Devolve onde a pilha ficou. */
  function pile(ctx, ts, x, w, y0, y1, at, cy, start = 1, loose = true) {
    if (!ts.length) return [y0, y0]; const least = (t, f) => Math.max(f, Math.min(1, (t.part === "title" ? 46 : 36) / t.size));
    const fit = (t) => {   // no espalhado, a largura que deixa os vãos mais bonitos
      t.x = Math.round(x); t.w = Math.round(w); if (!loose || t.align !== "spread" || t.part !== "title") return;
      let best = null; for (const k of [1, .93, .86, .79, .72, .65]) { t.w = Math.round(w * k); const c = core(ctx, t), cost = c.cost + (1 - k) * .8 + (c.size < t.size * t.fit - .5 ? 2 : 0); if (!best || cost < best[0] - 1e-6) best = [cost, t.w]; } t.w = best[1]; t.x = Math.round(x + (w - t.w) / 2);
    };
    const set = (f) => { for (const t of ts) { t.fit = least(t, f); fit(t); } }; for (const t of ts) { t.at = "top"; t.y = 0; } set(start); const lead = ts[0]; if (lead.align === "spread") for (const t of ts.slice(1)) { t.x = lead.x; t.w = lead.w; }
    const gap = (t) => t.size * t.fit * .3 + 22, all = () => sum(ts, (t) => core(ctx, t).h) + sum(ts.slice(0, -1), gap) + sum(ts.slice(1), (t) => (t.card ? (t.card.pad || 0) * 1.3 : 0));
    for (let f = start * .97; all() > y1 - y0 && f > .4; f *= .97) { set(f); if (lead.align === "spread") for (const t of ts.slice(1)) { t.x = lead.x; t.w = lead.w; } }
    const h = all(), top = at === "top" ? y0 : at === "bottom" ? y1 - h : clamp((cy ?? (y0 + y1) / 2) - h / 2, y0, Math.max(y0, y1 - h)); let y = top;
    for (const t of ts) { const tallness = core(ctx, t).h; if (t.card) y += (t.card.pad || 0) * (t === ts[0] ? 0 : 1.3); t.at = at === "bottom" ? "bottom" : at === "middle" && ts.length === 1 ? "middle" : "top"; t.y = Math.round(t.at === "bottom" ? y + tallness : t.at === "middle" ? y + tallness / 2 : y); if (t.pill && t.align === "left") { t.x += t.card.padX; t.w -= t.card.padX; } y += tallness + gap(t); }
    return [top, top + h];
  }
  const aim = (p, y, H) => { const f = p.faces?.length ? p.faces.reduce((a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])]) : p.focus?.box || [.5, .5, .5, .5], c = crop(p); p.fx = clamp((f[0] + f[2]) / 2, 0, 1); p.fy = clamp(((f[1] + f[3]) / 2 * p.ih - y * H / c.k + c.sh / 2) / p.ih, 0, 1); };
  /** O tamanho de uma imagem com moldura: a área que a referência usa, na proporção da própria imagem (nada é cortado). */
  function framed(p, slot, W, maxW, maxH) { const r = clamp(p.iw / p.ih || 1, .5, 2.2), area = slot[2] * slot[3] * W * W; let w = Math.sqrt(area * r), h = w / r; const f = Math.min(1, maxW / w, maxH / h); w *= f; h *= f; return [Math.round(w), Math.round(h)]; }

  /** Só a roupa: letra, tamanho e cores do estilo, sem mexer nos lugares. O que o Kevin mudou à mão (own) continua dele. */
  function clothe(doc, i, S) {
    const sl = doc.slides[i], W = doc.w, name = lookOf(doc, i, S), L = S.layouts[name] || S.layouts.words, pics = picsOf(sl), full = !!L.full && pics.length > 0, mark = sl.items.find((x) => x.kind === "logo" && !x.free && !x.deep), deep = sl.items.find((x) => x.deep);
      if (!sl.ownBg) sl.bg = L.bg || S.colors.bg; const over = full && !L.card;
      for (const t of sl.items) if (t.kind === "text") {
        const part = S.type[t.part] ? t.part : "body", s = { ...S.type[part], ...(part === "title" ? L.type : {}) }, K = S.type.key ? { ...S.type.key } : null, color = t.pill ? (apart("#ffffff", t.pill) >= 3 ? "#ffffff" : "#000000") : over ? "#ffffff" : L.color || S.colors.text;
        if (K?.color && (t.pill || apart(K.color, over ? "#3a3a3a" : L.card && part === "title" ? L.card.color : sl.bg) < (over ? 4.5 : 3))) delete K.color;   // cor de destaque só onde dá para ler
        Object.assign(t, { font: s.font, weight: s.weight || 400, italic: !!s.italic, spacing: s.spacing || 0, line: s.line || 1.2, caps: !!s.caps, size: Math.round(W * s.size * (part === "title" ? L.size || 1 : 1)), fit: 1, color, halo: over ? (part === "title" ? 34 : 30) : 0,
          card: part === "title" && L.card ? { ...L.card } : t.pill ? { color: t.pill, pad: 24, padX: 38, radius: 999 } : null, align: t.pill && L.align !== "left" ? "center" : part === "title" ? L.align || "left" : L.align === "spread" ? (part === "small" ? "spread" : "left") : L.align || "left", key: K ? { ...K, ...(part === "title" ? {} : { scale: Math.min(K.scale || 1, 1.12) }) } : null }, t.own || {});
      }
      for (const m of [mark, deep]) if (m && !m.own) m.color = over ? "#ffffff" : L.color || S.colors.text;
      for (const p of pics) { if (!p.hand) p.zoom = 1; if (p.own) continue; p.radius = L.radius || 0; p.border = 0; p.shade = 0; if (!full && L.border) { p.border = L.border; p.borderColor = S.colors.text; } }
  }

  function arrange(ctx, doc, i, S, restyle = false) {
    const sl = doc.slides[i], W = doc.w, H = doc.h, name = lookOf(doc, i, S), L = S.layouts[name] || S.layouts.words, mx = Math.round(W * (S.margin || .078)), my = Math.round(Math.max(W * .078, H * .062)), pics = picsOf(sl), full = !!L.full && pics.length > 0;
    const parts = { title: partOf(sl, "title"), body: partOf(sl, "body"), small: partOf(sl, "small") }, mark = sl.items.find((x) => x.kind === "logo" && !x.free && !x.deep), deep = sl.items.find((x) => x.deep);
    if (restyle) clothe(doc, i, S);
    let floor = H - my; const ts = [parts.title, parts.body].filter(Boolean);
    if (parts.small) { pile(ctx, [parts.small], mx, W - 2 * mx, my, floor, "bottom"); floor -= lay(ctx, parts.small).h + 34; }
    let where = L.at || "middle", band = [my, my];
    if (full) {
      const P = pics[0], more = pics.slice(1); Object.assign(P, { x: 0, y: 0, w: W, h: H, full: true, radius: 0, border: 0 }); const mid = (L.cy ?? .5) * H, free = more.length ? H * .5 : 0, person = !!P.faces?.length;   // com imagens por cima, elas ficam embaixo do texto
      const spots = []; for (const at of [...new Set(more.length ? [where, "middle", "top"] : [where, "bottom", "top", "middle"])]) for (const cy of at === "middle" ? [mid, mid + H * .06, mid + H * .12, mid - H * .1] : [null]) for (const y of P.hand ? [null] : person ? (at === "top" ? (more.length ? [.46, .52, .42] : [.64, .7, .58]) : at === "bottom" ? [.34, .4, .45, .28, .23] : [.27, .22, .31]) : [.5, .38, .62]) spots.push({ at, cy, y });
      const thing = P.focus && P.focus.kind !== "none" && P.focus.kind !== "look" ? P.focus.box : null, floorOf = (s) => floor - (s.at === "bottom" ? free : 0), ceil = (s) => (s.at === "top" ? Math.max(my, 136) : my); let best = null;   // no alto, abaixo do número de página do Instagram
      for (const f of ts.length ? [1, .86, .74, .63] : [1]) {   // primeiro procura lugar; só depois diminui a letra
        for (const s of spots) {
          if (s.y != null) aim(P, s.y, H); pile(ctx, ts, mx, W - 2 * mx, ceil(s), floorOf(s), s.at, s.cy, f); const boxes = ts.flatMap((t) => lay(ctx, t).boxes), area = (b) => (b[2] - b[0]) * (b[3] - b[1]), faces = facesOf(P);
          const hit = sum(boxes, (b) => sum(faces, (q) => cross(b, q))) / (sum(faces, area) || 1), hair = sum(boxes, (b) => sum(headsOf(P), (q) => cross(b, q))) / (sum(faces, area) || 1), out = (faces.some((b) => b[1] < -6 || b[3] > H + 6) ? .4 : 0) + clamp(Math.max(0, ...headsOf(P).map((b) => -b[1])) / H * 14, 0, .8), it = thing && !person ? onSlide(P, thing) : null, cover = it && area(it) < W * H * .6 ? sum(boxes, (b) => cross(b, it)) / area(it) : 0, back = boxes.length ? behind(P, boxes) : { light: 0, busy: 0 };
          const room = more.length ? floor - Math.max(...faces.map((b) => b[3]), s.at === "middle" ? Math.max(0, ...boxes.map((b) => b[3])) : 0, 0) : H, score = hit * 60 + hair * 9 + Math.max(0, .37 - room / H) * 9 + out + cover * 2.2 + back.busy / 70 + back.light / 500 + (s.at === where ? 0 : .3) + (s.at === "middle" && s.cy !== mid ? .08 : 0) + (s.y === (person ? null : .5) ? 0 : .04) + (1 - f) * .5; if (!best || score < best.score - 1e-6) best = { ...s, f, score, hit: hit + hair, out, light: back.light };
        }
        if (best.hit < .004 && best.out < .06) break;
      }
      if (best.y != null) aim(P, best.y, H); band = pile(ctx, ts, mx, W - 2 * mx, ceil(best), floorOf(best), best.at, best.cy, best.f); where = best.at;
      if (!P.own) { const need = ts.length ? clamp((best.light - 80) / 150 * 46, 0, 40) : 0; P.shade = Math.round(Math.max(L.shade ? (where === "middle" ? L.shade * .5 : L.shade) : 0, need)); P.shadeFrom = where === "middle" ? "all" : where; }   // own: o Kevin escolheu o escurecido na mão
      if (more.length) {   // imagens por cima, em escada, embaixo do texto e longe do rosto
        const slots = more.map((p, n) => L.frames?.[n] || [.12 + .28 * n, .6 + .08 * n, .36, .4]), sizes = more.map((p, n) => framed(p, slots[n], W * (more.length > 1 ? 1 : 1.12), W * .56, H * .38)), y0 = Math.max(ts.length ? band[1] + 30 : 0, ...facesOf(P).map((b) => b[3])), y1 = floor + (parts.small ? 0 : my * .4), step = more.length > 1 ? .55 : 0;
        const need = sizes.reduce((y, s, n) => Math.max(y, sizes.slice(0, n).reduce((a, q) => a + q[1] * step, 0) + s[1]), 0), f = Math.min(1, (y1 - y0) / need), wideness = sizes.reduce((a, s, n) => a + s[0] * f * (n ? .72 : 1), 0); let x = more.length > 1 ? (W - wideness) / 2 : clamp((slots[0][0] + slots[0][2] / 2) * W - sizes[0][0] * f / 2, mx * .6, W - mx * .6 - sizes[0][0] * f), y = y0 + Math.max(0, (y1 - y0 - need * f) / 2);
        more.forEach((p, n) => { const [w, h] = sizes[n]; Object.assign(p, { x: Math.round(x), y: Math.round(y), w: Math.round(w * f), h: Math.round(h * f), full: false }); x += w * f * .72; y += h * f * step; });
      }
    } else if (pics.length === 2 && ts.length) {   // duas imagens em escada, com o texto no meio
      const inner = mx * .55, h0 = (() => { band = pile(ctx, ts, mx, W - 2 * mx, my, floor, "middle"); return band[1] - band[0]; })(), room = (floor + (parts.small ? 0 : my * .4) - my * .6 - h0) / 2 - 40;
      const [a, b] = pics.map((p) => framed(p, [0, 0, .62, .6], W, W * .66, room)); Object.assign(pics[0], { x: Math.round(inner), y: Math.round(my * .6), w: a[0], h: a[1], full: false }); Object.assign(pics[1], { x: Math.round(W - inner - b[0]), y: Math.round(floor + (parts.small ? 0 : my * .4) - b[1]), w: b[0], h: b[1], full: false });
      const mid = (pics[0].y + pics[0].h + pics[1].y) / 2; band = pile(ctx, ts, mx, W - 2 * mx, my, floor, "middle", mid);
    } else if (pics.length) {
      const over = where === "top", open = name === "cover" && pics.length === 1 && pics[0].faces?.length; let slim = false; /* na capa, a pessoa ocupa a largura toda */ const slot = L.frames?.[0] || [.133, .5, .683, .75], one = pics.length === 1, gap = Math.round(W * .03), titles = over ? ts.slice(0, 1) : ts, under = over ? ts.slice(1) : []; let size, f = 1, textW, x, need;
      for (; ;) {   // a imagem encolhe até tudo caber
        size = one && open ? [W - 2 * mx, (W - 2 * mx) * .92] : one ? framed(pics[0], slot, W, where !== "top" && L.align === "left" ? W - 2 * mx : W - mx * 1.1, H * .66) : [W - 2 * mx, W * .9]; size = open ? [size[0], size[1] * f] : size.map((v) => v * f); slim = size[0] < W * .6; textW = slim ? W * .72 : size[0]; x = clamp((slot[0] + slot[2] / 2) * W - textW / 2, mx * .55, W - mx * .55 - textW); if ((open || where !== "top") && L.align === "left") { x = mx; textW = W - 2 * mx; }
        const h = (l) => { pile(ctx, l, x, textW, 0, H * .42, "top", null, 1, slim); return l.length ? sum(l, (t) => lay(ctx, t).h) + (l.length - 1) * 30 + gap : 0; }; need = size[1] + h(titles) + h(under); if (need <= floor - my * 1.9 || f < .45) break; f *= .96;
      }
      const start = clamp((slot[1] ?? .5) * H - need / 2 + (parts.small ? 0 : H * .005), my, Math.max(my, floor - need)), tH = titles.length ? (pile(ctx, titles, x, textW, 0, H * .42, "top", null, 1, slim), sum(titles, (t) => lay(ctx, t).h) + (titles.length - 1) * 30 + gap) : 0; const py = over ? start + tH : start;
      if (one) Object.assign(pics[0], { x: Math.round((open || where !== "top") && L.align === "left" ? mx : L.align === "left" ? x : x + (textW - size[0]) / 2), y: Math.round(py), w: Math.round(size[0]), h: Math.round(size[1]), full: false });
      else { const cols = pics.length > 4 ? 3 : 2, g = 14, lines = Math.ceil(pics.length / cols), cw = (size[0] - g * (cols - 1)) / cols, ch = (size[1] - g * (lines - 1)) / lines; pics.forEach((p, n) => { const last = n === pics.length - 1 && pics.length % cols === 1; Object.assign(p, { x: Math.round(x + (n % cols) * (cw + g)), y: Math.round(py + Math.floor(n / cols) * (ch + g)), w: Math.round(last ? size[0] : cw), h: Math.round(ch), full: false }); }); }
      const tight = one && size[0] >= W * .46 ? [pics[0].x, pics[0].w] : [x, textW];   // o texto respeita as bordas da imagem
      if (over) { pile(ctx, titles, x, textW, my * .5, py - gap, "bottom", null, 1, slim); if (under.length) pile(ctx, under, ...tight, py + size[1] + gap, floor, "top", null, 1, false); band = [start, py + size[1]]; } else band = pile(ctx, ts, x, textW, py + size[1] + gap, floor, "top", null, 1, false);
      for (const p of pics) if (!p.hand) { const b = p.focus?.box || [.5, .5, .5, .5]; p.fx = (b[0] + b[2]) / 2; p.fy = (b[1] + b[3]) / 2; }
      if (open && !pics[0].hand) {   // a cabeça inteira dentro da moldura, com o cabelo
        const p = pics[0]; aim(p, .5, p.h); const tall = () => Math.max(...facesOf(p).map((b) => b[3])) - Math.min(...headsOf(p).map((b) => b[1])), s = p.h / (tall() * 1.12); if (s < 1) { p.w = Math.round(p.w * s); if (L.align !== "left") p.x = Math.round((W - p.w) / 2); aim(p, .5, p.h); }
        for (let n = 0; n < 60 && Math.min(...headsOf(p).map((b) => b[1])) < p.y + p.h * .03 && p.fy > 0; n++) p.fy = Math.max(0, p.fy - .01);
      }
    } else band = pile(ctx, ts, mx, W - 2 * mx, my, floor, where, (L.cy ?? .5) * H);
    if (deep) { deep.x = Math.round((W - deep.w) / 2); deep.y = Math.round((H - logoH(deep)) / 2); }   // a estrela grande em linha fina, atrás de tudo
    if (mark) {   // no canto livre, longe da cabeça
      const mh = logoH(mark), high = band[0] > my + mh + 40, spots = high ? [[mx, my], [my * .62, my], [my * .62, my * .62], [mx, my]] : [[mx, floor - mh], [my * .62, floor - mh]], heads = full ? headsOf(pics[0]) : [], ok = ([a, b]) => !heads.some((h) => cross(h, [a - 14, b - 14, a + mark.w + 14, b + mh + 14])); const over = ([a, b]) => sum(heads, (h) => cross(h, [a, b, a + mark.w, b + mh])), [a, b] = spots.find(ok) || spots.reduce((p, q) => (over(q) < over(p) ? q : p)); mark.x = Math.round(a); mark.y = Math.round(b);
    }
    const rank = (x) => (x.deep ? .5 : x.kind === "picture" ? (x.full ? 0 : 1) : x.kind === "shape" ? 2 : x.kind === "text" ? 3 : 4); sl.items = sl.items.map((x, n) => [x, n]).sort((a, b) => (a[0].free || b[0].free ? a[1] - b[1] : rank(a[0]) - rank(b[0]) || a[1] - b[1])).map((x) => x[0]);
    sl.auto = true; return sl;
  }
  /** Veste o carrossel (ou só alguns slides) com um estilo. Muda letra, cores e lugares; as palavras e as imagens são as do Kevin. */
  function dress(ctx, doc, style, { colors = "mine", only } = {}) {
    if (!style) { const S = styleOf(doc); doc.slides.forEach((sl, i) => { if (!only || only.includes(sl.id)) arrange(ctx, doc, i, S, true); }); return doc; }
    const S = colors === "mine" ? mine(style) : style; for (const sl of doc.slides) if (!only || only.includes(sl.id)) { delete sl.ownBg; for (const it of sl.items) delete it.own; }
    doc.slides.forEach((sl, i) => { if (!only || only.includes(sl.id)) arrange(ctx, doc, i, S, true); });
    if (!only || only.length === doc.slides.length || !doc.style) doc.style = { ...structuredClone(style), colorsFrom: colors }; return doc;
  }
  const styleOf = (doc) => { const s = doc.style?.layouts ? doc.style : HOUSE; return s.colorsFrom && s.colorsFrom !== "mine" ? s : mine(s); };   // mine, reference ou own (cores escolhidas na mão)
  function reshape(ctx, doc, key) {
    const [w, h] = FORMATS[key], was = doc.h, d = h - was; if (!d) return doc; doc.w = w; doc.h = h; const S = styleOf(doc);
    doc.slides.forEach((sl, i) => { if (sl.auto) arrange(ctx, doc, i, S); else for (const it of sl.items) { if (it.full) { it.y = 0; it.h = h; continue; } const b = boxOf(ctx, it), c = (b.y + b.h / 2) / was; it.y = Math.round(it.y + (c < .34 ? 0 : c > .66 ? d : d / 2)); } });
    return doc;
  }
  /** O que um comando deixou para fazer aqui, onde as letras podem ser medidas. Devolve true se mudou algo. */
  function settle(ctx, doc, styles) {
    const todo = doc.todo || []; delete doc.todo;
    for (const t of todo) { if (t.do === "dress") dress(ctx, doc, t.style ? styles[t.style] || HOUSE : null, t); else if (t.do === "format") reshape(ctx, doc, t.key); else if (t.do === "tidy") { const S = styleOf(doc); doc.slides.forEach((sl, i) => { if (t.only.includes(sl.id)) arrange(ctx, doc, i, S); }); } }
    return todo.length > 0;
  }
  /** Um slide novo a partir do conteúdo: {title, body, small, pictures, mark, role, look, note}. */
  function slide(o = {}) {
    const items = (o.pictures || []).map((p) => ({ id: rid(), kind: "picture", x: 0, y: 0, w: 1080, h: 1350, fx: .5, fy: .5, zoom: 1, ...p }));
    for (const part of ["title", "body", "small"]) if (o[part]) items.push({ id: rid(), kind: "text", part, text: String(o[part]).normalize("NFC"), x: 84, y: 84, w: 912, at: "top", size: 90, font: "Helvetica Neue", weight: 700, align: "left", line: 1.2, color: "#ffffff" });
    if (o.pill && items.at(-1)?.part === "body") items.at(-1).pill = o.pill === true ? "#7000ff" : o.pill;   // o convite numa etiqueta roxa
    if (o.star) items.push({ id: rid(), kind: "logo", part: "star", deep: true, line: 2.4, alpha: .42, x: 0, y: 0, w: 1120, color: "#ffffff" });
    if (o.mark) items.push({ id: rid(), kind: "logo", part: o.mark === true ? "letters" : o.mark, x: 84, y: 84, w: o.mark === "star" ? 64 : 150, color: "#ffffff" });
    return { id: rid(), bg: "#000000", auto: true, role: o.role || "", look: o.look || "", items, note: o.note ? { text: String(o.note), at: Date.now() } : null };
  }

  /* ── Conferir ── o que atrapalharia a leitura no celular */
  let probe = null;
  function check(ctx, doc, i, { pic } = {}) {
    const sl = doc.slides[i], W = doc.w, H = doc.h, out = [], faces = [], say = (it, what, words) => { if (!out.some((x) => x.item === it.id && x.what === what)) out.push({ slide: i, item: it.id, what, text: words }); }; let px = null;
    const under = (b) => {   // o fundo atrás de uma linha, sem os textos
      if (!px) { probe ||= document.createElement("canvas"); probe.width = 180; probe.height = Math.round(180 * H / W); const c = probe.getContext("2d", { willReadFrequently: true }); draw(c, doc, i, { pic, k: 180 / W, only: (x) => x.kind !== "text" }); px = c.getImageData(0, 0, probe.width, probe.height); }
      const k = 180 / W, v = []; for (let y = Math.max(0, Math.floor(b[1] * k)); y < Math.min(px.height, b[3] * k); y++) for (let x = Math.max(0, Math.floor(b[0] * k)); x < Math.min(180, b[2] * k); x++) { const n = (y * 180 + x) * 4; v.push([px.data[n], px.data[n + 1], px.data[n + 2]]); } return v;
    };
    sl.items.forEach((it, z) => {
      if (it.kind === "picture") {
        if (!it.src) say(it, "empty", "This picture frame is still empty"); else if (pic && !pic(it.src)) say(it, "missing", "This picture's file is missing");
        else { if (crop(it).k > 1.7) say(it, "soft", "This picture is small, so it will look soft"); for (const b of it.faces || []) { const q = onSlide(it, b), f = [Math.max(q[0], it.x), Math.max(q[1], it.y), Math.min(q[2], it.x + it.w), Math.min(q[3], it.y + it.h)]; if (f[2] > f[0] && f[3] > f[1]) faces.push({ f, z }); } }
      }
      if (it.kind !== "text") return; if (!plain(it.text).trim()) { say(it, "blank", "This text is empty"); return; }
      const T = lay(ctx, it), K = keyOf(it), low = Math.min(...T.lines.flatMap((l) => l.runs.map((r) => T.size * (r.key ? K.scale || 1 : 1))));
      if (T.boxes.some((b) => b[0] < -1 || b[1] < -1 || b[2] > W + 1 || b[3] > H + 6)) say(it, "cut", "This text goes past the edge of the slide"); else if (T.boxes.some((b) => b[0] < 34 || b[1] < 34 || b[2] > W - 34 || b[3] > H - 30)) say(it, "edge", "This text is too close to the edge");
      if (T.boxes.some((b) => cross(b, [W - 190, 0, W, 118]) > 0)) say(it, "counter", "Instagram's page number can cover this text"); if (low < 25) say(it, "tiny", "This text is too small to read on a phone");
      for (const { f, z: at } of faces) if (at < z && T.boxes.some((b) => cross(b, f) > (f[2] - f[0]) * (f[3] - f[1]) * .02)) say(it, "face", "This text is over the face");
      if (sl.items.slice(z + 1).some((x) => x.kind === "picture" && T.boxes.some((b) => cross(b, [x.x, x.y, x.x + x.w, x.y + x.h]) > (b[2] - b[0]) * (b[3] - b[1]) * .05))) say(it, "behind", "Part of this text is behind a picture");
      for (const o of sl.items.slice(0, z)) if (o.kind === "text" && plain(o.text).trim() && lay(ctx, o).boxes.some((a) => T.boxes.some((b) => cross(a, b) > Math.min((a[2] - a[0]) * (a[3] - a[1]), (b[2] - b[0]) * (b[3] - b[1])) * .06))) say(it, "over", "Two texts are on top of each other");
      if (typeof document === "undefined") return; const veil = it.halo > 0 ? .62 * Math.min(1, it.halo / 45) : 0;
      for (const [n, b] of T.boxes.entries()) for (const color of new Set(T.lines[n].runs.map((r) => (r.key ? K.color : it.color) || "#ffffff"))) {
        const ink = lum(color), back = (it.card ? [lum(it.card.color || "#ffffff")] : under(b).map((c) => lum(c.map((v) => v * (1 - veil))))).sort((x, y) => x - y); if (!back.length) continue;
        if (ratio(ink, back[Math.floor((back.length - 1) * (ink > .4 ? .8 : .2))]) < (T.size >= 40 ? 3 : 4)) say(it, "faint", "This text is hard to read over this background");
      }
    });
    return out;
  }
  return { FORMATS, MAX, FONTS, HOUSE, KEY, LOOKS, MARKS, rid, formatOf, plain, lay, crop, onSlide, behind, boxOf, logoH, draw, lookOf, clothe, arrange, dress, reshape, settle, slide, check, fromVideo, mine, styleOf, lum, ratio, partOf, picsOf, facesOf, headsOf, crowded, portrait, aim };
});
