// Subtitles, chapters and the waveform as data (imagepp 0.24). The server keeps subtitles / chapters as
// clean WebVTT and makes the waveform as BBC audiowaveform JSON:
//
//   /img/fl_subtitles:<track>/<id>       WebVTT (fl_subtitles alone: the file's default track)
//   /img/fl_chapters/<id>                WebVTT (for <track kind="chapters">)
//   /img/fl_chapters,f_json/<id>         {"chapters": [{"start": 0, "end": 12.5, "title": "Intro"}]}
//   /img/fl_waveform,f_json,w_800/<id>   {"version": 2, "bits": 8, "length": 800, "data": [min, max, ...]}
//
// These readers work in browsers and in Node (no DOM needed).

function seconds(stamp) {
  const parts = String(stamp).trim().split(":").map(Number);
  if (parts.length < 2 || parts.some((n) => !Number.isFinite(n))) return NaN;
  let s = 0;
  for (const p of parts) s = s * 60 + p;
  return s;
}

const ENTITIES = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&nbsp;": "\u00a0",
  "&lrm;": "\u200e",
  "&rlm;": "\u200f",
  "&quot;": '"',
  "&#39;": "'",
};

/**
 * A cue's text without tags (<b>, <i>, <v Name>, <00:01.000>) and with entities read.
 * @param {string} text
 * @returns {string}
 */
export function plainCueText(text) {
  return String(text)
    .replace(/<[^>]*>/g, "")
    .replace(/&(amp|lt|gt|nbsp|lrm|rlm|quot|#39);/g, (m) => ENTITIES[m] || m);
}

/**
 * The cues of a WebVTT file (subtitles or chapters), sorted by start.
 * @param {string} text
 * @param {{ plain?: boolean }} [o] plain (default true): text without tags
 * @returns {{ start: number, end: number, id: string, text: string }[]} seconds; [] when it isn't WebVTT
 */
export function parseVtt(text, o = {}) {
  if (typeof text !== "string") return [];
  const lines = text.replace(/^\uFEFF/, "").split(/\r\n|\r|\n/);
  if (!/^WEBVTT(\s|$)/.test(lines[0] || "")) return [];
  const plain = o.plain !== false;
  const cues = [];
  for (let i = 1; i < lines.length; i++) {
    const m = /^\s*([0-9:.]+)\s+-->\s+([0-9:.]+)/.exec(lines[i]);
    if (!m) continue;
    const id = i > 1 && lines[i - 1].trim() && !lines[i - 1].includes("-->") ? lines[i - 1].trim() : "";
    const body = [];
    let k = i + 1;
    for (; k < lines.length && lines[k].trim() !== ""; k++) body.push(lines[k]);
    i = k;
    const start = seconds(m[1]);
    const end = seconds(m[2]);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) continue;
    const t = body.join("\n");
    cues.push({ start, end, id, text: plain ? plainCueText(t) : t });
  }
  return cues.sort((a, b) => a.start - b.start);
}

/**
 * The cues showing at time t (subtitles may overlap).
 * @param {{ start: number, end: number }[]} cues sorted
 * @param {number} t seconds
 */
export function activeCues(cues, t) {
  const out = [];
  for (const c of cues || []) {
    if (c.start > t) break;
    if (t < c.end) out.push(c);
  }
  return out;
}

/**
 * The chapters from fl_chapters,f_json (or a list), sorted.
 * @param {unknown} json
 * @returns {{ start: number, end: number, title: string }[]}
 */
export function readChapters(json) {
  const list = json && Array.isArray(json.chapters) ? json.chapters : Array.isArray(json) ? json : [];
  return list
    .filter((c) => c && Number.isFinite(Number(c.start)) && typeof c.title === "string")
    .map((c) => ({ start: Number(c.start), end: Number(c.end) || Number(c.start), title: c.title }))
    .sort((a, b) => a.start - b.start);
}

/**
 * The chapter playing at time t (the last one that started), null before the first.
 * @param {{ start: number }[]} chapters sorted
 * @param {number} t seconds
 */
export function chapterAt(chapters, t) {
  let found = null;
  for (const c of chapters || []) {
    if (c.start <= t) found = c;
    else break;
  }
  return found;
}

/**
 * fl_waveform,f_json (audiowaveform JSON, version 1 or 2, 8 or 16 bits) -> one value 0..1 per point
 * (the louder of min and max). With normalize (default true) the loudest point is 0.9.
 * @param {unknown} json
 * @param {{ normalize?: boolean }} [o]
 * @returns {Float32Array | null}
 */
export function readWaveform(json, o = {}) {
  if (!json || !Array.isArray(json.data)) return null;
  const full = json.bits === 16 ? 32768 : 128;
  const step = 2 * Math.max(1, Number(json.channels) || 1);
  const n = Math.floor(json.data.length / step);
  if (!n) return null;
  const out = new Float32Array(n);
  let top = 0;
  for (let i = 0; i < n; i++) {
    let v = 0;
    for (let k = 0; k < step; k++) v = Math.max(v, Math.abs(Number(json.data[i * step + k]) || 0));
    out[i] = Math.min(1, v / full);
    top = Math.max(top, out[i]);
  }
  if (o.normalize !== false && top > 0 && top < 0.9) for (let i = 0; i < n; i++) out[i] = (out[i] / top) * 0.9;
  return out;
}

/**
 * n bars from waveform points (the loudest point of each group): what a scrub bar draws.
 * @param {ArrayLike<number> | null} peaks
 * @param {number} n
 * @returns {Float32Array}
 */
export function waveformBars(peaks, n) {
  const out = new Float32Array(Math.max(1, Math.floor(n)));
  if (!peaks || !peaks.length) return out;
  for (let b = 0; b < out.length; b++) {
    const a = Math.floor((b * peaks.length) / out.length);
    const z = Math.max(a + 1, Math.floor(((b + 1) * peaks.length) / out.length));
    let v = 0;
    for (let i = a; i < z && i < peaks.length; i++) v = Math.max(v, peaks[i]);
    out[b] = v;
  }
  return out;
}
