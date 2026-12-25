/**
 * URL building for imagepp delivery URLs. Safe in browsers: no secrets here.
 *
 *   /img/<id>                          the original (latest version)
 *   /img/v3/<id>                       one exact version (cached forever)
 *   /img/<transformation>/<id>         resized / converted
 *   /img/s--<token>--/...              signed (built by @imagepp/node, which has the secret)
 *   /img/<transformation>/initials:<name>   letters avatar
 */
import { isImageId, transformation } from "./transform.js";

/** @typedef {import("./transform.js").TransformOptions} TransformOptions */

/**
 * @typedef {Object} UrlOptions
 * @property {string | TransformOptions} [transformation] text ("w_200,c_fill") or options
 * @property {number} [version] pin one version: /img/v3/...
 */

function trimBase(baseUrl) {
  if (!/^https?:\/\//.test(baseUrl)) throw new TypeError(`baseUrl must start with http:// or https:// (got "${baseUrl}")`);
  return baseUrl.replace(/\/+$/, "");
}

function txText(t) {
  if (t === undefined) return "";
  const s = typeof t === "string" ? t : transformation(t);
  if (s.startsWith("/") || s.endsWith("/") || s.includes("//"))
    throw new RangeError("transformation: empty component (stray '/')");
  if (s.split("/").length > 8) throw new RangeError("transformation: at most 8 components");
  return s;
}

const SAFE = /[A-Za-z0-9\-_.~,:!$&'()*=@/]/;

/**
 * Percent-encode a delivery path for the wire: '%', spaces, '+' and non-ASCII become %XX, everything
 * imagepp's syntax uses stays readable. The server decodes it once, back to what was signed.
 * @param {string} path
 * @returns {string}
 */
export function encodePath(path) {
  let out = "";
  for (const byte of new TextEncoder().encode(path)) {
    const ch = String.fromCharCode(byte);
    out += byte < 128 && SAFE.test(ch) ? ch : "%" + byte.toString(16).toUpperCase().padStart(2, "0");
  }
  return out;
}

/**
 * The part after /img/ (and after a signature), as the server reads it: "v3/w_200/<id>".
 * Signed URLs sign exactly this; URLs carry it through encodePath().
 * @param {string} id
 * @param {UrlOptions} [o={}]
 * @returns {string}
 */
export function deliveryPath(id, o = {}) {
  if (!isImageId(id)) throw new RangeError(`"${id}" is not an image id`);
  const parts = [];
  if (o.version !== undefined) {
    if (!Number.isInteger(o.version) || o.version < 1) throw new RangeError("version must be 1 or more");
    parts.push(`v${o.version}`);
  }
  const t = txText(o.transformation);
  if (t) parts.push(t);
  parts.push(id);
  return parts.join("/");
}

/**
 * @param {string} baseUrl
 * @param {string} id
 * @param {UrlOptions} [o={}]
 * @returns {string}
 */
export function imageUrl(baseUrl, id, o = {}) {
  return `${trimBase(baseUrl)}/img/${encodePath(deliveryPath(id, o))}`;
}

/**
 * Letters avatar for people without a photo: colour comes from the name.
 * @param {string} name
 * @param {string | TransformOptions} [t]
 * @returns {string}
 */
export function initialsPath(name, t) {
  const n = name.trim();
  if (!n || n.length > 100) throw new RangeError("name: 1-100 characters");
  const tx = txText(t);
  return `${tx ? encodePath(tx) + "/" : ""}initials:${encodeURIComponent(n)}`;
}

/**
 * @param {string} baseUrl
 * @param {string} name
 * @param {string | TransformOptions} [t]
 * @returns {string}
 */
export function initialsUrl(baseUrl, name, t) {
  return `${trimBase(baseUrl)}/img/${initialsPath(name, t)}`;
}

// add options to the base (non-layer) component of a transformation text
function withOptions(t, extra) {
  if (t === undefined) return transformation(extra);
  if (typeof t === "string") {
    const add = transformation(extra);
    if (!add) return t;
    const comps = t ? t.split("/") : [];
    const i = comps.findIndex((c) => !c.split(",").some((p) => p.startsWith("l_")));
    if (i < 0) comps.unshift(add);
    else comps[i] = comps[i] ? `${comps[i]},${add}` : add;
    return comps.join("/");
  }
  return transformation({ ...t, ...extra });
}

/**
 * Responsive widths: "…/w_320,…/id 320w, …/w_640,…/id 640w". Use with sizes="(max-width: 600px) 100vw, 600px".
 * The height is scaled with each width when you pass both width and height in `base`.
 * @param {string} baseUrl
 * @param {string} id
 * @param {number[]} widths
 * @param {Omit<TransformOptions, "width" | "dpr"> & { width?: number }} [base={}]
 * @param {number} [version]
 * @returns {string}
 */
export function srcSet(baseUrl, id, widths, base = {}, version) {
  return widths
    .map((w) => {
      const h = base.height && base.width ? Math.max(1, Math.round((base.height * w) / base.width)) : base.height;
      const t = transformation({ ...base, width: w, height: h });
      return `${imageUrl(baseUrl, id, { transformation: t, version })} ${w}w`;
    })
    .join(", ");
}

/**
 * Fixed-size images (avatars): "… 1x, … 2x, … 3x" using dpr_.
 * @param {string} baseUrl
 * @param {string} id
 * @param {string | TransformOptions} t
 * @param {number[]} [dprs=[1, 2, 3]]
 * @param {number} [version]
 * @returns {string}
 */
export function dprSrcSet(baseUrl, id, t, dprs = [1, 2, 3], version) {
  return dprs
    .map((d) => `${imageUrl(baseUrl, id, { transformation: d === 1 ? txText(t) : withOptions(t, { dpr: d }), version })} ${d}x`)
    .join(", ");
}

// options for a still: the given ones with a picture format (default jpg)
function still(t, format) {
  const o = typeof t === "string" ? null : { ...(t || {}) };
  if (o) {
    if (o.format && !["jpg", "png", "webp", "avif", "auto"].includes(o.format)) throw new RangeError("poster: format jpg, png, webp or avif");
    return transformation({ ...o, format: o.format && o.format !== "auto" ? o.format : format });
  }
  if (/(^|,)f_/.test(t)) return t;
  return t ? `${t},f_${format}` : `f_${format}`;
}

/**
 * A poster (one frame as a picture) of a video (imagepp 0.19). startOffset picks the frame (default: a
 * moment near the start); size, crop, radius, effects and overlays work as on pictures.
 *   posterUrl(base, "clip", { width: 640, startOffset: 2 })  ->  …/img/w_640,so_2,f_jpg/clip
 * @param {string} baseUrl
 * @param {string} id
 * @param {string | TransformOptions} [t]
 * @param {number} [version]
 * @returns {string}
 */
export function posterUrl(baseUrl, id, t = {}, version) {
  return imageUrl(baseUrl, id, { transformation: still(t, "jpg"), version });
}

/**
 * A waveform picture of a sound (or of a video's sound): fl_waveform, PNG by default.
 * @param {string} baseUrl
 * @param {string} id
 * @param {{ width?: number, height?: number, color?: string, background?: string, format?: "png" | "jpg" | "webp" }} [o]
 * @param {number} [version]
 * @returns {string}
 */
export function waveformUrl(baseUrl, id, o = {}, version) {
  return imageUrl(baseUrl, id, { transformation: transformation({ ...o, waveform: true, format: o.format || "png" }), version });
}

/**
 * An adaptive stream of a video: the HLS playlist (.m3u8, default) or the DASH manifest (.mpd).
 * Play HLS with <video src> on Safari / iOS, or hls.js elsewhere; DASH with dash.js.
 * @param {string} baseUrl
 * @param {string} id
 * @param {"hls" | "dash"} [kind="hls"]
 * @param {Pick<TransformOptions, "startOffset" | "endOffset" | "duration" | "overlay" | "noWatermark">} [t] a trim and / or an
 *   overlay (imagepp 0.21.1 or newer); the server picks the sizes, so other options are refused (400)
 * @param {number} [version]
 * @returns {string}
 */
export function streamUrl(baseUrl, id, kind = "hls", t = {}, version) {
  return imageUrl(baseUrl, id, { transformation: transformation({ ...t, streaming: kind }), version });
}

function spriteText(o = {}, vtt = false) {
  const parts = ["fl_sprite"];
  if (o.width !== undefined) {
    if (!Number.isInteger(o.width) || o.width < 40 || o.width > 480) throw new RangeError("sprite width: 40..480 (one picture)");
    parts.push(`w_${o.width}`);
  }
  if (o.quality !== undefined) {
    if (!Number.isInteger(o.quality) || o.quality < 1 || o.quality > 100) throw new RangeError("sprite quality: 1..100");
    parts.push(`q_${o.quality}`);
  }
  if (vtt) parts.push("f_vtt");
  else if (o.format && o.format !== "jpg") {
    if (!["webp", "png"].includes(o.format)) throw new RangeError('sprite format: "jpg", "webp" or "png"');
    parts.push(`f_${o.format}`);
  }
  return parts.join(",");
}

/**
 * The timeline pictures of a video in one sheet (imagepp 0.22): a picture every second (longer steps for
 * long videos, at most 100), 10 per row. The answer's X-Sprite header gives the layout; spriteVttUrl()
 * gives a WebVTT that names each picture's place (#xywh=) for players.
 *   spriteUrl(base, "clip", { width: 120 })  ->  …/img/fl_sprite,w_120/clip
 * @param {string} baseUrl
 * @param {string} id
 * @param {{ width?: number, quality?: number, format?: "jpg" | "webp" | "png" }} [o] width of one picture (40..480, default 160)
 * @param {number} [version]
 * @returns {string}
 */
export function spriteUrl(baseUrl, id, o = {}, version) {
  return imageUrl(baseUrl, id, { transformation: spriteText(o), version });
}

/**
 * The WebVTT of spriteUrl(): one cue per picture, "…/img/v3/fl_sprite/<id>#xywh=x,y,w,h" (imagepp 0.22).
 * For a private video sign this URL on your server: the server then signs the sheet's URL inside it.
 * @param {string} baseUrl
 * @param {string} id
 * @param {{ width?: number, quality?: number }} [o]
 * @param {number} [version]
 * @returns {string}
 */
export function spriteVttUrl(baseUrl, id, o = {}, version) {
  return imageUrl(baseUrl, id, { transformation: spriteText(o, true), version });
}

/**
 * The waveform of a sound (or a video's sound) as data, for a player's scrub bar (imagepp 0.24): BBC
 * audiowaveform JSON (version 2, 8 bits, min / max per point). Read it with readWaveform().
 *   waveformDataUrl(base, "song", { points: 1200 })  ->  …/img/fl_waveform,f_json,w_1200/song
 * @param {string} baseUrl
 * @param {string} id
 * @param {{ points?: number }} [o] 16..4000 (default 800 on the server)
 * @param {number} [version]
 * @returns {string}
 */
export function waveformDataUrl(baseUrl, id, o = {}, version) {
  let t = "fl_waveform,f_json";
  if (o.points !== undefined) {
    if (!Number.isInteger(o.points) || o.points < 16 || o.points > 4000) throw new RangeError("points: 16..4000");
    t += `,w_${o.points}`;
  }
  return imageUrl(baseUrl, id, { transformation: t, version });
}

/**
 * A subtitle track of a video / sound as WebVTT (imagepp 0.24): the named one, or the file's default
 * track without a name. Use it as <track kind="subtitles" src=...> (with crossorigin when the server is
 * another origin: it answers CORS *) or read it with parseVtt().
 *   subtitlesUrl(base, "clip", "hi")  ->  …/img/fl_subtitles:hi/clip
 * @param {string} baseUrl
 * @param {string} id
 * @param {string} [track] a-z 0-9 _ - (1-32)
 * @returns {string}
 */
export function subtitlesUrl(baseUrl, id, track) {
  if (track !== undefined && track !== "" && !/^[a-z0-9][a-z0-9_-]{0,31}$/.test(track)) throw new RangeError("track: a-z, 0-9, _ and - (1-32)");
  return imageUrl(baseUrl, id, { transformation: track ? `fl_subtitles:${track}` : "fl_subtitles" });
}

/**
 * The chapters of a video / sound (imagepp 0.24): WebVTT (for <track kind="chapters">) or JSON
 * ({"chapters": [{start, end, title}]}, read it with readChapters()).
 * @param {string} baseUrl
 * @param {string} id
 * @param {{ format?: "vtt" | "json" }} [o]
 * @returns {string}
 */
export function chaptersUrl(baseUrl, id, o = {}) {
  if (o.format && o.format !== "vtt" && o.format !== "json") throw new RangeError('chapters format: "vtt" or "json"');
  return imageUrl(baseUrl, id, { transformation: o.format === "json" ? "fl_chapters,f_json" : "fl_chapters" });
}

/**
 * A picture through an upload mapping (imagepp 0.20): fetched from the mapping's origin the first time.
 *   mappedUrl(base, "shop", "products/shoe.jpg", { width: 400 })  ->  …/img/w_400/@shop/products/shoe.jpg
 * @param {string} baseUrl
 * @param {string} mapping the mapping's name
 * @param {string} path the file's path at the origin
 * @param {string | TransformOptions} [t]
 * @returns {string}
 */
export function mappedUrl(baseUrl, mapping, path, t) {
  if (!/^[a-z0-9][a-z0-9-]{0,23}$/.test(mapping)) throw new RangeError("mapping: 1-24 lower-case letters, digits and -");
  const p = String(path).replace(/^\/+/, "");
  if (!p || p.length > 512 || p.split("/").some((s) => s === "" || s === "." || s === ".."))
    throw new RangeError("path: a file path at the origin (no empty, . or .. parts)");
  const tx = txText(t);
  return `${trimBase(baseUrl)}/img/${tx ? encodePath(tx) + "/" : ""}@${mapping}/${p.split("/").map(encodeURIComponent).join("/")}`;
}

/**
 * @typedef {Object} ImageppUrls
 * @property {string} baseUrl
 * @property {function(id: string, o?: UrlOptions): string} url
 * @property {function(name: string, t?: string | TransformOptions): string} initials
 * @property {function(id: string, widths: number[], base?: Omit<TransformOptions, "width" | "dpr"> & { width?: number }, version?: number): string} srcSet
 * @property {function(id: string, t: string | TransformOptions, dprs?: number[], version?: number): string} dprSrcSet
 * @property {function(id: string, t?: string | TransformOptions, version?: number): string} poster a video's poster
 * @property {function(id: string, o?: Object, version?: number): string} waveform a sound's waveform picture
 * @property {function(id: string, kind?: "hls" | "dash", t?: TransformOptions, version?: number): string} stream
 * @property {function(id: string, o?: Object, version?: number): string} sprite a video's timeline pictures (one sheet)
 * @property {function(id: string, o?: Object, version?: number): string} spriteVtt their WebVTT
 * @property {function(mapping: string, path: string, t?: string | TransformOptions): string} mapped an upload mapping
 * @property {function(id: string, o?: { points?: number }, version?: number): string} waveformData the waveform as data (0.24)
 * @property {function(id: string, track?: string): string} subtitles a subtitle track as WebVTT (0.24)
 * @property {function(id: string, o?: { format?: "vtt" | "json" }): string} chapters the chapters (0.24)
 */

/**
 * Bind a base URL once: const img = createImagepp({ baseUrl: "https://img.example.com" }); img.url(id, ...)
 * @param {{ baseUrl: string }} config
 * @returns {ImageppUrls}
 */
export function createImagepp(config) {
  const baseUrl = trimBase(config.baseUrl);
  return {
    baseUrl,
    url: (id, o) => imageUrl(baseUrl, id, o),
    initials: (name, t) => initialsUrl(baseUrl, name, t),
    srcSet: (id, widths, base, version) => srcSet(baseUrl, id, widths, base, version),
    dprSrcSet: (id, t, dprs, version) => dprSrcSet(baseUrl, id, t, dprs, version),
    poster: (id, t, version) => posterUrl(baseUrl, id, t, version),
    waveform: (id, o, version) => waveformUrl(baseUrl, id, o, version),
    stream: (id, kind, t, version) => streamUrl(baseUrl, id, kind, t, version),
    sprite: (id, o, version) => spriteUrl(baseUrl, id, o, version),
    spriteVtt: (id, o, version) => spriteVttUrl(baseUrl, id, o, version),
    mapped: (mapping, path, t) => mappedUrl(baseUrl, mapping, path, t),
    waveformData: (id, o, version) => waveformDataUrl(baseUrl, id, o, version),
    subtitles: (id, track) => subtitlesUrl(baseUrl, id, track),
    chapters: (id, o) => chaptersUrl(baseUrl, id, o),
  };
}
