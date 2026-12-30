/* FableCut captions — a transcript's words become caption clips, and caption
   clips become subtitle files. Zero dependencies; loaded by the editor as a
   plain script (global `FableCutCaptions`) and required by the MCP server, so
   the Transcript tab's Add captions and `fablecut_captions` make the same clips.

   cues(words) groups timeline words (transcribe.js layout) into captions: a
   line as long as fits the canvas at the style's size, one or two lines, a new
   caption at a pause, after a sentence, or when it would run too long. clip()
   turns a cue into a text clip: the style's look, the text, `wordTimes` (each
   word's start and end, seconds from the clip's start, which word-pop, karaoke
   and highlight follow) and `caption: true` so captions can be found, replaced
   and exported. toSRT / toVTT / parse read and write subtitle files. */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.FableCutCaptions = api;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  /** The looks. Sizes and placement follow the canvas: `size` is a fraction of its shorter
   *  side, `y` of its height below the centre. `words` caps a caption (pop, highlight). */
  /** LUJAN: só fontes que já vêm no Mac. `accent` diz qual cor do estilo a pessoa pode trocar. */
  const HN = { font: "Helvetica Neue", weight: 700, letterSpacing: -1, color: "#ffffff", textShadow: 0, halo: 50 };
  const AN = { font: "Avenir Next", weight: 800, letterSpacing: -1, color: "#ffffff", textShadow: 0, halo: 42 };
  const STYLES = {
    lujan: { label: "LUJAN", hint: "One short line at a time. The look you approved.", lines: 1, size: 0.0545, y: 0.151, maxDur: 2.2, words: 5, glyph: 0.54, props: { ...HN, textAnim: "none" } },
    one: { label: "One word", hint: "A single word at a time, right when it is said.", lines: 1, size: 0.1, y: 0.16, maxDur: 1.4, words: 1, glyph: 0.56, props: { ...HN, letterSpacing: -2, textAnim: "word-pop" } },
    highlight: { label: "Spoken word", hint: "A colour box follows the voice.", accent: "hlBox", lines: 2, size: 0.064, y: 0.17, maxDur: 2.8, words: 5, glyph: 0.62, props: { ...AN, highlightColor: "#ffffff", hlBox: "#7000ff", hlScale: 0.03, textAnim: "highlight" } },
    focus: { label: "Focus", hint: "The word being said is bright, the others step back.", lines: 2, size: 0.06, y: 0.16, maxDur: 3, words: 6, glyph: 0.56, props: { ...HN, highlightColor: "#ffffff", hlDim: 58, hlScale: 0.02, textAnim: "highlight" } },
    karaoke: { label: "Karaoke", hint: "Words light up and stay lit.", lines: 2, size: 0.06, y: 0.16, maxDur: 3.4, words: 7, glyph: 0.56, props: { ...HN, textAnim: "karaoke" } },
    pop: { label: "Pop", hint: "Each word jumps in.", lines: 1, size: 0.086, y: 0.17, maxDur: 2, words: 3, glyph: 0.73, props: { ...AN, font: "Futura", letterSpacing: 0, uppercase: true, textAnim: "word-pop" } },
    rise: { label: "Rise", hint: "Words slide up into place.", lines: 2, size: 0.062, y: 0.16, maxDur: 2.8, words: 5, glyph: 0.6, props: { ...AN, weight: 700, textAnim: "word-slide" } },
    build: { label: "Build", hint: "The line grows word by word.", lines: 1, size: 0.0545, y: 0.151, maxDur: 2.4, words: 5, glyph: 0.54, props: { ...HN, textAnim: "word-appear" } },
    impact: { label: "Impact", hint: "Two huge words at a time.", lines: 1, size: 0.125, y: 0.19, maxDur: 1.8, words: 2, glyph: 0.5, props: { font: "Impact", weight: 400, letterSpacing: 0, wordGap: 0.3, color: "#ffffff", uppercase: true, strokeWidth: 9, strokeColor: "#000000", textShadow: 0, halo: 24, textAnim: "word-pop" } },
    outline: { label: "Outline", hint: "Only the contour, filled as it is said.", lines: 2, size: 0.08, y: 0.17, maxDur: 2.6, words: 4, glyph: 0.66, props: { ...AN, letterSpacing: 0, uppercase: true, halo: 30, hollow: true, textAnim: "karaoke" } },
    boxed: { label: "White box", hint: "Black letters on a white label.", accent: "bgColor", lines: 2, size: 0.05, y: 0.18, maxDur: 3, words: 6, glyph: 0.56, props: { ...HN, color: "#000000", halo: 0, bgColor: "#ffffff", bgOpacity: 1, bgRadius: 5, textAnim: "none" } },
    subtitle: { label: "Black box", hint: "Quiet subtitles, two lines.", lines: 2, size: 0.043, y: 0.2, maxDur: 5, words: 10, glyph: 0.52, props: { ...HN, weight: 500, letterSpacing: 0, halo: 0, bgColor: "#000000", bgOpacity: 0.82, bgRadius: 5, textAnim: "none" } },
    serif: { label: "Serif", hint: "Small italic, one to three words.", lines: 1, size: 0.06, y: 0.15, maxDur: 1.8, words: 3, glyph: 0.46, props: { ...HN, font: "Times New Roman", italic: true, weight: 400, textAnim: "none" } },
    typed: { label: "Typewriter", hint: "Letters are typed with the voice.", lines: 2, size: 0.05, y: 0.16, maxDur: 3.6, words: 7, glyph: 0.6, props: { ...HN, font: "American Typewriter", weight: 400, letterSpacing: 0, textAnim: "typewriter" } },
    neon: { label: "Glow", hint: "Colour light around the letters.", accent: "glowColor", lines: 2, size: 0.066, y: 0.17, maxDur: 2.4, words: 4, glyph: 0.6, props: { ...AN, weight: 700, halo: 0, glow: 62, glowColor: "#7000ff", textAnim: "word-appear" } },
    wide: { label: "Wide", hint: "Words spread from side to side.", lines: 1, size: 0.058, y: 0.004, maxDur: 2, words: 4, glyph: 0.6, spread: true, props: { ...HN, align: "justify", textAnim: "word-appear" } },
    yellow: { label: "Colour word", hint: "The word being said changes colour.", accent: "highlightColor", lines: 2, size: 0.072, y: 0.17, maxDur: 2.6, words: 4, glyph: 0.52, props: { ...AN, font: "Avenir Next Condensed", letterSpacing: 0, uppercase: true, highlightColor: "#ffe14d", hlScale: 0.07, halo: 50, textAnim: "highlight" } },
    comic: { label: "Marker", hint: "Hand-drawn letters, word by word.", accent: "color", lines: 2, size: 0.068, y: 0.17, maxDur: 2.6, words: 4, glyph: 0.52, props: { ...HN, font: "Marker Felt", weight: 400, letterSpacing: 0, strokeWidth: 6, strokeColor: "#000000", halo: 20, textAnim: "word-pop" } },
    minimal: { label: "Minimal", hint: "Thin and discreet.", lines: 1, size: 0.042, y: 0.16, maxDur: 3, words: 6, glyph: 0.52, props: { ...HN, weight: 400, letterSpacing: 0, halo: 44, textAnim: "none" } },
  };
  const DEFAULT_STYLE = "lujan";
  /** An average glyph's width as a fraction of the font size, when a style doesn't give its own. */
  const GLYPH = 0.56;

  const r4 = (x) => Math.round(x * 10000) / 10000 || 0;
  const num = (x) => typeof x === "number" && Number.isFinite(x);

  function style(s) {
    const k = s == null || s === "" ? DEFAULT_STYLE : String(s);
    if (!STYLES[k]) throw new Error(`style must be ${Object.keys(STYLES).join(", ")}`);
    return k;
  }
  /** LUJAN: what a caption is measured against. A phone shows a wide video smaller than a tall one,
   *  so its letters grow a little (4:3 most of all), and they sit lower, out of the face. */
  const side = (w, h) => Math.min(w, h) * (w > h ? (w / h < 1.5 ? 1.22 : 1.08) : 1);
  const drop = (y, w, h) => (w > h ? Math.max(y, 0.27) : y);
  /** The style's font size and line length on a canvas. */
  /** A style by name, or a look of our own (a reference's), already in the same shape. */
  const look = (st) => (st && typeof st === "object" ? st : STYLES[style(st)]);
  function metrics(st, width, height, opts = {}) {
    const S = look(st);
    const fontSize = Math.round(side(width, height) * S.size * (+opts.scale > 0 ? +opts.scale : 1));
    const chars = Math.max(8, Math.floor((width * 0.84) / (fontSize * (S.glyph || GLYPH))));
    return { fontSize, chars, lines: opts.lines > 0 ? Math.min(3, Math.round(opts.lines)) : S.lines, words: opts.words > 0 ? Math.round(opts.words) : S.words || Infinity, maxDur: S.maxDur };
  }

  const sentenceEnd = (t) => /[.!?…。！？]["')\]]?$/.test(t) && !/^(\p{L}\.)+$/u.test(t);
  const softEnd = (t) => /[,;:—–]["')\]]?$/.test(t);
  const wordOf = (w) => (w.w != null ? w.w : w[0]);
  const startOf = (w) => (w.s != null ? w.s : w[1]);
  const endOf = (w) => (w.e != null ? w.e : w[2]);

  /** Break words into at most `lines` lines of about `chars` characters, as even as it can. */
  function wrap(words, chars, lines) {
    const text = words.join(" ");
    if (lines <= 1 || words.length < 2 || text.length <= chars) return [words.slice()];   // one word stays whole, however long
    // the split that keeps the longest line shortest
    let best = null;
    for (let k = 1; k < words.length; k++) {
      const a = words.slice(0, k).join(" ").length, b = words.slice(k).join(" ").length;
      const worst = Math.max(a, b);
      if (!best || worst < best.worst || (worst === best.worst && a >= b)) best = { k, worst };
    }
    return [words.slice(0, best.k), words.slice(best.k)];
  }

  /* LUJAN: words that lean on the next one. A caption that ends on them reads broken ("quando eu | tinha"). */
  const LEAN = new Set(("a o as os um uma uns umas de da do das dos em no na nos nas num numa com sem por pra pro pras pros para pelo pela e ou mas que se ao aos à às eu ele ela meu minha meus minhas seu sua seus suas nosso nossa é foi era quando como muito mais não já me te " +
    "the an of to in on at and or but for with my your his her our its is are was i we you he she they not el la los las un una unos unas del al y pero con sin mi tu su es en lo le").split(" "));
  const bare = (t) => String(t).toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
  /** Groups of words that read as a thought: about `words` each, never across a pause or a full stop,
   *  not ending on a word that leans on the next. The cheapest way to cut the whole run is chosen.
   *  A caption that would flash by (3 frames or less) goes with its neighbour. */
  function thoughts(words, { chars, lines, words: want, maxDur, gap }) {
    const n = words.length, room = chars * lines, most = Math.min(want || 99, 14), goal = Math.min(most, Math.max(1, Math.round(room / 6.4))), best = Array(n + 1).fill(Infinity), from = Array(n + 1).fill(0); best[0] = 0;
    // a new sentence written without the full stop before it: "...da orelha" | "Prazer, meu nome"
    const starts = words.map((w, k) => k > 0 && /^\p{Lu}/u.test(w.w) && !/^\p{Lu}/u.test(words[k - 1].w) && (LEAN.has(bare(w.w)) || softEnd(w.w) || w.s - words[k - 1].e >= 0.14 || !LEAN.has(bare(words[k - 1].w))));
    for (let i = 0; i < n; i++) for (let j = i, len = -1, comma = 0; j < n && j - i < most + (most === 2 ? 1 : most === 1 ? 2 : 0); j++) {
      const w = words[j], prev = words[j - 1], many = j - i + 1; if (j > i && (w.s - prev.e >= gap || sentenceEnd(prev.w))) break;
      len += w.w.length + 1; if (many > 1 && (len > room || w.e - words[i].s > maxDur)) break; if (j > i && softEnd(prev.w)) comma++; if (j > i && starts[j]) comma += 2.4;
      const next = words[j + 1], rest = !next || next.s - w.e >= gap * 0.6 || sentenceEnd(w.w) || softEnd(w.w) || starts[j + 1], shown = (next ? next.s : w.e + 0.3) - words[i].s;
      const cost = (many < goal ? ((goal - many) / goal) ** 2 : 0) + (many > most ? (most === 1 ? 0.9 * (many - 1) : 0.55) : 0) + (!rest && most > 1 && LEAN.has(bare(w.w)) ? 1.4 : 0) + comma * 0.45 - (softEnd(w.w) ? 0.4 : 0) + (shown < 0.11 ? 3 : most > 1 && shown < 0.34 ? 0.7 : 0) + (many === 1 && goal > 2 && !rest ? 0.5 : 0);
      if (best[i] + cost < best[j + 1] - 1e-9) { best[j + 1] = best[i] + cost; from[j + 1] = i; }
    }
    const out = []; for (let j = n; j > 0; j = from[j]) out.unshift(words.slice(from[j], j)); return out;
  }

  /** Timeline words [{w, s, e, clip?}] → cues [{start, end, text, words:[{w, s, e}]}], in time order.
   *  opts: {chars, lines, words (max per cue), maxDur, gap (a pause that starts a new cue),
   *  minDur, linger (seconds a cue stays after its last word), fps}. */
  function cues(words, opts = {}) {
    const chars = opts.chars || 42, lines = opts.lines || 2, maxWords = opts.words || Infinity;
    const maxDur = opts.maxDur || 6, gap = opts.gap != null ? opts.gap : 0.6, minDur = opts.minDur != null ? opts.minDur : 0.7;
    const linger = opts.linger != null ? opts.linger : 0.25, frame = 1 / Math.max(1, +opts.fps || 30);
    const room = chars * lines;
    let groups = [];
    let cur = [];
    const flush = () => { if (cur.length) groups.push(cur); cur = []; };
    if (opts.sense) groups = thoughts(words.map((w) => ({ w: String(wordOf(w)).trim(), s: startOf(w), e: endOf(w) })).filter((w) => w.w), { chars, lines, words: opts.words, maxDur, gap });   // LUJAN
    else for (let k = 0; k < words.length; k++) {
      const w = words[k], t = String(wordOf(w)).trim();
      if (!t) continue;
      const word = { w: t, s: startOf(w), e: endOf(w) };
      if (cur.length) {
        const prev = cur[cur.length - 1], len = cur.map((x) => x.w).join(" ").length + 1 + t.length;
        if (word.s - prev.e >= gap || len > room || cur.length >= maxWords || word.e - cur[0].s > maxDur ||
          (sentenceEnd(prev.w) && cur.length >= 2) || (softEnd(prev.w) && (cur.length >= 3 || len > room * 0.5))) flush();
      }
      cur.push(word);
    }
    flush();
    const out = groups.map((g) => {
      const ls = wrap(g.map((x) => x.w), chars, lines);
      return { start: g[0].s, end: g[g.length - 1].e, text: ls.map((l) => l.join(" ")).join("\n"), words: g };
    });
    // on frames; linger after the last word and stretch short ones, never into the next cue
    for (let k = 0; k < out.length; k++) {
      const c = out[k], next = out[k + 1];
      const limit = next ? next.start : Infinity;
      let end = Math.max(c.end + linger, c.start + minDur);
      end = Math.min(end, limit);
      c.start = r4(Math.round(c.start / frame) * frame);
      c.end = r4(Math.max(c.start + frame, Math.round(end / frame) * frame));
      if (next && c.end > Math.round(next.start / frame) * frame) c.end = r4(Math.round(next.start / frame) * frame);
    }
    return out.filter((c) => c.end > c.start);
  }

  /** Re-break cues' text (an imported file's own line breaks) to `chars` a line: `lines` lines when it
   *  fits, else as many as it needs. */
  function fit(list, chars, lines) {
    return list.map((c) => {
      const ws = String(c.text).split(/\s+/).filter(Boolean), len = ws.join(" ").length;
      let out;
      if (len <= chars || lines <= 1 && len <= chars) out = [ws];
      else if (len <= chars * 2) out = wrap(ws, chars, 2);
      else {
        out = [[]];
        for (const w of ws) {
          const line = out[out.length - 1];
          if (line.length && (line.join(" ") + " " + w).length > chars) out.push([w]); else line.push(w);
        }
      }
      return { ...c, text: out.map((l) => l.join(" ")).join("\n") };
    });
  }

  /** Each word's [start, end], seconds from the cue's start: from the words when they are
   *  there (a transcript), else spread over the cue by length (a subtitle file). */
  function wordTimes(cue) {
    const dur = cue.end - cue.start;
    const ws = String(cue.text).split(/\s+/).filter(Boolean);
    if (cue.words && cue.words.length === ws.length)
      return cue.words.map((w) => [r4(Math.max(0, w.s - cue.start)), r4(Math.min(dur, Math.max(0, w.e - cue.start)))]);
    const weight = ws.map((w) => w.length + 2), total = weight.reduce((a, b) => a + b, 0) || 1;
    let t = 0;
    return ws.map((w, i) => { const a = t; t += dur * weight[i] / total; return [r4(a), r4(t)]; });
  }

  /** A caption clip (for addClip) for a cue: the style on this canvas, `y` placed by the style. */
  function clip(cue, { style: st, width, height, track, id, scale } = {}) {
    const S = look(st), k = S.key || (st && typeof st === "object" ? "own" : style(st)), W = width || 1920, H = height || 1080, m = metrics(S, W, H, { scale });
    const props = Object.assign({}, S.props, {
      text: S.lower ? cue.text.toLowerCase() : cue.text, fontSize: m.fontSize, x: Math.round(W * (S.x || 0)), y: Math.round(H * (S.free ? S.y : drop(S.y, W, H))),
      wordTimes: wordTimes(cue), caption: true, captionStyle: k,
    });
    const u = side(W, H) / 1080;
    for (const n of ["strokeWidth", "bgRadius", "letterSpacing"]) if (props[n]) props[n] = Math.round(props[n] * u * 10) / 10;
    if (S.spread) Object.assign(props, { align: "justify", boxW: Math.round(W * 0.84), boxH: 0 });
    if (props.textAnim === "typewriter") props.wordRate = Math.min(0.6, Math.max(0.03, r4(Math.max(0.2, cue.words && cue.words.length ? cue.words[cue.words.length - 1].e - cue.start - 0.1 : (cue.end - cue.start) * 0.8) * 4 / Math.max(1, cue.text.length))));
    return { ...(id ? { id } : {}), kind: "text", mediaId: null, track: track || "V2", start: r4(cue.start), duration: r4(cue.end - cue.start), name: "Caption", props };
  }

  /** Cues of the caption clips in a clip list (props.caption), in time order — the ones that show:
   *  not disabled, and not on a track in `disabledTracks`. */
  function fromClips(clips, disabledTracks = []) {
    const off = new Set(disabledTracks || []);
    return (clips || []).filter((c) => c && c.kind === "text" && c.props && c.props.caption === true && c.disabled !== true && !off.has(c.track))
      .map((c) => ({ start: +c.start || 0, end: (+c.start || 0) + (+c.duration || 0), text: String(c.props.text || "") }))
      .filter((c) => c.text.trim() && c.end > c.start).sort((a, b) => a.start - b.start);
  }

  function stamp(t, sep) {
    const ms = Math.max(0, Math.round(t * 1000));
    const h = Math.floor(ms / 3600000), m = Math.floor(ms / 60000) % 60, s = Math.floor(ms / 1000) % 60, f = ms % 1000;
    const p = (n, w = 2) => String(n).padStart(w, "0");
    return `${p(h)}:${p(m)}:${p(s)}${sep}${p(f, 3)}`;
  }
  /** SubRip text. */
  function toSRT(list) {
    return list.map((c, i) => `${i + 1}\n${stamp(c.start, ",")} --> ${stamp(c.end, ",")}\n${c.text}\n`).join("\n");
  }
  /** WebVTT text. */
  function toVTT(list) {
    return "WEBVTT\n\n" + list.map((c) => `${stamp(c.start, ".")} --> ${stamp(c.end, ".")}\n${c.text}\n`).join("\n");
  }
  /** "01:02:03,456", "02:03.456" or "3.5" → seconds, or null. */
  function readStamp(s) {
    const m = /^\s*(?:(\d+):)?(\d{1,2}):(\d{1,2})[.,](\d{1,3})\s*$/.exec(s);
    if (m) return (+(m[1] || 0)) * 3600 + (+m[2]) * 60 + (+m[3]) + (+m[4].padEnd(3, "0")) / 1000;
    return null;
  }
  /** An SRT or WebVTT file → cues [{start, end, text}] (formatting tags dropped). Throws when nothing reads. */
  function parse(text) {
    const src = String(text || "").replace(/^﻿/, "").replace(/\r\n?/g, "\n");
    const out = [];
    for (const block of src.split(/\n{2,}/)) {
      const lines = block.split("\n").filter((l) => l.trim() !== "");
      const at = lines.findIndex((l) => l.includes("-->"));
      if (at < 0) continue;
      const [a, b] = lines[at].split("-->");
      const start = readStamp(a), end = readStamp(String(b).trim().split(/\s+/)[0]);
      if (start == null || end == null || !(end > start)) continue;
      const body = lines.slice(at + 1).map((l) => l.replace(/<[^>]*>/g, "").replace(/\{\\[^}]*\}/g, "").trim()).filter(Boolean).join("\n");
      if (body) out.push({ start: r4(start), end: r4(end), text: body.slice(0, 500) });
    }
    if (!out.length) throw new Error("no subtitles found — expected an SRT or WebVTT file (00:00:01,000 --> 00:00:03,000 lines)");
    return out.sort((x, y) => x.start - y.start);
  }

  const isCaption = (c) => !!(c && c.kind === "text" && c.props && c.props.caption === true);
  const DEFAULT_TRACKS = ["V3", "V2", "V1", "A1", "A2", "A3", "A4"].map((id) => ({ id, kind: id[0] === "V" ? "video" : "audio" }));
  /** The lane captions from `from` to `to` go on: where captions already are; else the top video
   *  lane when it is free then; else a new one above it ({track, add:true}). */
  function trackFor(doc, from, to) {
    const clips = Array.isArray(doc.clips) ? doc.clips : [];
    const caps = clips.filter(isCaption);
    if (caps.length) return { track: caps[0].track, add: false };
    const lanes = (Array.isArray(doc.tracks) && doc.tracks.length ? doc.tracks : DEFAULT_TRACKS).filter((t) => t && t.kind === "video").map((t) => t.id);
    for (const c of clips) if (/^V\d+$/.test(c.track) && !lanes.includes(c.track)) lanes.push(c.track);
    lanes.sort((a, b) => +b.slice(1) - +a.slice(1));
    const top = lanes[0] || "V1";
    const busy = clips.some((c) => c.track === top && c.start < to && c.start + c.duration > from);
    const n = +top.slice(1) + 1;
    if (!busy || n > 16) return { track: top, add: false };
    return { track: "V" + n, add: true };
  }

  return { side, drop, look, STYLES, DEFAULT_STYLE, DEFAULT_TRACKS, style, metrics, wrap, fit, cues, wordTimes, clip, fromClips, toSRT, toVTT, parse, readStamp, isCaption, trackFor };
});
