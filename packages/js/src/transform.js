/**
 * Transformation builder: typed options -> imagepp's URL text ("w_200,h_200,c_fill,f_auto").
 * Same parameters as the server (see imagepp's README "Transformations").
 * @typedef {"scale" | "fill" | "fit" | "thumb" | "pad" | "crop" | "limit" | "mfit" | "lfill"} Crop
 */
/**
 * @typedef {| "center" | "auto" | "face" | "faces" | "north" | "north_east" | "east" | "south_east" | "south" | "south_west" | "west" | "north_west"} Gravity
 */
/**
 * @typedef {"jpg" | "png" | "webp" | "avif" | "gif" | "auto" | "mp4" | "webm" | "mp3" | "m4a" | "ogg" | "opus" | "wav" | "flac"} Format
 *   Videos (imagepp 0.19): "mp4" / "webm"; their sound: "mp3" "m4a" "ogg" "opus" "wav" "flac"; a poster: "jpg" "png" "webp" "avif".
 */

/**
 * @typedef {Object} TransformOptions
 * @property {number | "auto" | { auto: number }} [width] pixels, or "auto" (client hint) / { auto: fallbackWidth }
 * @property {number} [height]
 * @property {Crop} [crop]
 * @property {Gravity} [gravity]
 * @property {Format} [format]
 * @property {number | "auto"} [quality]
 * @property {number | "max"} [radius] pixels, or "max" for a circle
 * @property {{ width: number, color: string }} [border]
 * @property {string | { blurred: number }} [background] colour for c_pad, a_ corners and transparent areas in JPEG:
 *   "fff", "ff0000", "transparent", ... - or "blurred" / { blurred: 1..2000 } (with crop "pad": a blurred copy of the picture)
 * @property {string} [color] letter colour for initials avatars
 * @property {Effect} [effect] one effect (kept for compatibility; same as effects: [effect])
 * @property {Effect[]} [effects] up to 5 effects, applied in this order
 * @property {number} [angle] rotate the picture -360..360 degrees clockwise (a_)
 * @property {number | "auto"} [dpr] device pixel ratio 1..4, or "auto" (client hint)
 * @property {string} [defaultImage] default image id when the requested one doesn't exist
 * @property {string} [named] a named transformation (t_<name>); other options override it
 * @property {boolean} [noWatermark] fl_no_watermark: skip the automatic watermark (only works in a URL
 *   signed by an app with the admin permission)
 * @property {number} [page] pg_: one frame of an animated GIF / WebP or one page of a PDF, 1-based (1..10000)
 * @property {number} [density] dn_: PDF render density in dpi, 36..600 (server default 150)
 * @property {boolean} [animated] fl_animated: insist on an animated result (not with page, or a still format)
 * @property {Overlay | Overlay[]} [overlay] layers drawn on the picture (watermarks, logos, text), in order
 * @property {number} [startOffset] so_ (video / sound, imagepp 0.19): start at this second (1.5 = 1.5 s); with a still
 *   format (jpg, png ...) the poster frame
 * @property {number} [endOffset] eo_: stop at this second
 * @property {number} [duration] du_: this many seconds (from startOffset)
 * @property {"h264" | "h265" | "vp9" | "av1"} [videoCodec] vc_ (h265 / av1 only if the server's ffmpeg has them)
 * @property {number | string} [bitRate] br_: bits per second (96000) or "96k" / "2m"
 * @property {number} [fps] fps_: 1..60 frames per second
 * @property {boolean} [mute] ac_none: no sound
 * @property {number} [volume] e_volume: percent change -100..400 (50 = half as loud again, -50 = half)
 * @property {boolean} [waveform] fl_waveform: a picture of the sound (use width, height, color, background)
 * @property {"hls" | "dash"} [streaming] sp_: an adaptive stream (HLS .m3u8 / DASH .mpd) of a video
 * @property {string} [raw] extra raw parameters appended as-is, e.g. "q_70"
 */

/**
 * An effect: a name, or { name: value }. Names (camelCase or snake_case):
 *   "grayscale" "sepia" "negate" "autoContrast" (no value)
 *   { blur: 1..2000 } { sharpen: 1..2000 } { brightness: -100..100 } { contrast: -100..100 }
 *   { saturation: -100..100 } { hue: 0..360 } { gamma: -50..150 } { tint: { amount: 0..100, color } }
 *   { vignette: 1..100 } { pixelate: 2..200 } { median: 3..15 odd } { trim: 0..255 }
 *   { pixelateFaces: 2..200 } { blurFaces: 1..2000 }
 *   imagepp 0.18 (AI, the server needs its model): { improve: 1..100 } or "improve" (default 70),
 *   "backgroundRemoval" (transparent background; use f_png / f_webp / f_auto to keep it)
 *   "blur" "sharpen" "vignette" "pixelate" "median" "trim" "pixelateFaces" "blurFaces" alone use the server default.
 * @typedef {string | Object<string, number | { amount: number, color: string }>} Effect
 */

/**
 * @typedef {"center" | "north" | "north_east" | "east" | "south_east" | "south" | "south_west" | "west" | "north_west"} LayerGravity
 */
/**
 * A layer: another image of the server (`image`) or a line of text (`text`).
 * @typedef {Object} Overlay
 * @property {string} [image] image id of the layer (e.g. a transparent PNG logo)
 * @property {string} [text] text (any characters; encoded for you), at most 200 bytes
 * @property {"arial" | "helvetica" | "verdana" | "sans" | "times" | "georgia" | "serif" | "courier" | "mono" | "monospace"} [font] text font (default "arial")
 * @property {number} [size] text size in pixels 4..500 (default 32)
 * @property {boolean} [bold]
 * @property {boolean} [italic]
 * @property {LayerGravity} [gravity] where it goes (default "center")
 * @property {number} [x] distance from the gravity edge: whole pixels (20, -20) or a fraction of the picture (0.03)
 * @property {number} [y]
 * @property {number} [width] layer width in pixels
 * @property {number} [relativeWidth] layer width as a fraction of the picture width, 0 < f <= 1 (0.2 = a fifth)
 * @property {number} [opacity] 0..100 (default 100)
 * @property {number} [angle] -360..360, clockwise
 * @property {boolean} [tiled] repeat over the whole picture
 * @property {"multiply" | "screen"} [blend]
 * @property {string} [color] text colour; on an image layer: recolour the logo (every visible pixel, transparency kept)
 * @property {boolean} [shadow] text drop shadow
 * @property {{ width: number, color: string }} [outline] text outline, width 1..20
 */

const COLOR =
  /^(rgb:)?#?([0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$|^(white|black|transparent|red|green|blue|yellow|orange|purple|pink|gray|grey)$/;

function int(name, v, min, max) {
  if (!Number.isInteger(v) || v < min || v > max) throw new RangeError(`${name} must be a whole number ${min}..${max}`);
  return v;
}

function color(name, v) {
  const c = v.trim();
  if (!COLOR.test(c)) throw new RangeError(`${name}: "${v}" is not a colour (hex like "ff8800" or a name)`);
  return c.replace(/^#/, "");
}

// name -> [min, max, needsValue] (null range: takes no value)
const EFFECTS = {
  blur: [1, 2000, false],
  grayscale: null,
  sepia: null,
  negate: null,
  auto_contrast: null,
  sharpen: [1, 2000, false],
  brightness: [-100, 100, true],
  contrast: [-100, 100, true],
  saturation: [-100, 100, true],
  hue: [0, 360, true],
  gamma: [-50, 150, true],
  tint: [0, 100, true],
  vignette: [1, 100, false],
  pixelate: [2, 200, false],
  median: [3, 15, false],
  trim: [0, 255, false],
  pixelate_faces: [2, 200, false],
  blur_faces: [1, 2000, false],
  improve: [1, 100, false],
  background_removal: null,
};

const snake = (n) => n.replace(/[A-Z]/g, (c) => "_" + c.toLowerCase());

/**
 * One effect -> "e_sepia", "e_blur:300", "e_tint:40:ff8800".
 * @param {Effect} e
 * @returns {string}
 */
export function effect(e) {
  let name, value;
  if (typeof e === "string") name = snake(e);
  else if (e && typeof e === "object") {
    const keys = Object.keys(e);
    if (keys.length !== 1) throw new RangeError("effect: one name per object, e.g. { blur: 300 }");
    name = snake(keys[0]);
    value = e[keys[0]];
  } else throw new TypeError('effect: a name like "sepia" or an object like { blur: 300 }');
  if (name === "greyscale") name = "grayscale";
  if (!(name in EFFECTS)) throw new RangeError(`effect: unknown "${name}" (use ${Object.keys(EFFECTS).join(", ")})`);
  const spec = EFFECTS[name];
  if (spec === null) {
    if (value !== undefined && value !== true) throw new RangeError(`effect ${name} takes no value`);
    return `e_${name}`;
  }
  if (name === "tint") {
    if (!value || typeof value !== "object") throw new RangeError("effect tint: { tint: { amount: 0..100, color } }");
    return `e_tint:${int("tint.amount", value.amount, 0, 100)}:${color("tint.color", value.color)}`;
  }
  if (value === undefined || value === true) {
    if (spec[2]) throw new RangeError(`effect ${name} needs a value ${spec[0]}..${spec[1]}`);
    return `e_${name}`;
  }
  int(`effect ${name}`, value, spec[0], spec[1]);
  if (name === "median" && value % 2 === 0) throw new RangeError("effect median: an odd size 3..15");
  return `e_${name}:${value}`;
}

/**
 * "w_200,h_200,c_fill" from options (empty string when nothing is set).
 * @param {TransformOptions} [o={}]
 * @returns {string}
 */
export function transformation(o = {}) {
  const parts = [];
  if (o.animated) {
    if (o.page !== undefined) throw new RangeError("animated: not together with page (one frame is a still)");
    if (o.format && !["gif", "webp", "auto"].includes(o.format))
      throw new RangeError(`animated: format must be gif, webp or auto (not ${o.format})`);
  }
  const flags = [...(o.animated ? ["animated"] : []), ...(o.waveform ? ["waveform"] : []), ...(o.noWatermark ? ["no_watermark"] : [])];
  if (flags.length) parts.push(`fl_${flags.join(".")}`);
  if (o.named !== undefined) {
    if (!/^[a-z0-9_-]{1,64}$/.test(o.named)) throw new RangeError("named: lower-case letters, digits, - and _");
    parts.push(`t_${o.named}`);
  }
  if (o.width !== undefined) {
    if (o.width === "auto") parts.push("w_auto");
    else if (typeof o.width === "object") parts.push(`w_auto:${int("width.auto", o.width.auto, 1, 16383)}`);
    else parts.push(`w_${int("width", o.width, 1, 16383)}`);
  }
  if (o.height !== undefined) parts.push(`h_${int("height", o.height, 1, 16383)}`);
  if (o.crop) parts.push(`c_${o.crop}`);
  if (o.gravity) parts.push(`g_${o.gravity}`);
  if (o.radius !== undefined) parts.push(o.radius === "max" ? "r_max" : `r_${int("radius", o.radius, 1, 5000)}`);
  if (o.border) parts.push(`bo_${int("border.width", o.border.width, 1, 100)}_${color("border.color", o.border.color)}`);
  if (o.angle) parts.push(`a_${int("angle", o.angle, -360, 360)}`);
  if (o.background) {
    if (o.background === "blurred") parts.push("b_blurred");
    else if (typeof o.background === "object")
      parts.push(`b_blurred:${int("background.blurred", o.background.blurred, 1, 2000)}`);
    else parts.push(`b_${color("background", o.background)}`);
  }
  if (o.color) parts.push(`co_${color("color", o.color)}`);
  const effects = [...(o.effect !== undefined ? [o.effect] : []), ...(o.effects ?? [])];
  if (effects.length > 5) throw new RangeError("effects: at most 5");
  const done = new Set();
  for (const e of effects) {
    const text = effect(e);
    const n = text.split(":")[0];
    if (done.has(n)) throw new RangeError(`effects: ${n.slice(2)} given twice`);
    done.add(n);
    parts.push(text);
  }
  if (o.dpr !== undefined) {
    if (o.dpr === "auto") parts.push("dpr_auto");
    else {
      if (!(o.dpr >= 1 && o.dpr <= 4)) throw new RangeError("dpr must be 1..4");
      const t = Math.round(o.dpr * 100) / 100;
      parts.push(`dpr_${Number.isInteger(t) ? t.toFixed(1) : String(t)}`);
    }
  }
  if (o.density !== undefined) parts.push(`dn_${int("density", o.density, 36, 600)}`);
  if (o.page !== undefined) parts.push(`pg_${int("page", o.page, 1, 10000)}`);
  if (o.startOffset !== undefined) parts.push(`so_${seconds("startOffset", o.startOffset)}`);
  if (o.endOffset !== undefined) parts.push(`eo_${seconds("endOffset", o.endOffset)}`);
  if (o.duration !== undefined) {
    if (!(o.duration > 0)) throw new RangeError("duration must be more than 0 seconds");
    parts.push(`du_${seconds("duration", o.duration)}`);
  }
  if (o.videoCodec !== undefined) {
    if (!["h264", "h265", "vp9", "av1"].includes(o.videoCodec)) throw new RangeError("videoCodec: h264, h265, vp9 or av1");
    parts.push(`vc_${o.videoCodec}`);
  }
  if (o.bitRate !== undefined) parts.push(`br_${bitRate(o.bitRate)}`);
  if (o.fps !== undefined) {
    if (typeof o.fps !== "number" || !(o.fps >= 1 && o.fps <= 60)) throw new RangeError("fps must be 1..60");
    parts.push(`fps_${Math.round(o.fps * 1000) / 1000}`);
  }
  if (o.mute) parts.push("ac_none");
  if (o.volume !== undefined) parts.push(`e_volume:${int("volume", o.volume, -100, 400)}`);
  if (o.streaming !== undefined) {
    if (o.streaming !== "hls" && o.streaming !== "dash") throw new RangeError('streaming: "hls" or "dash"');
    if (o.format) throw new RangeError("streaming: no format (the stream has its own)");
    parts.push(`sp_${o.streaming}`);
  }
  if (o.format) parts.push(`f_${o.format}`);
  if (o.quality !== undefined) parts.push(o.quality === "auto" ? "q_auto" : `q_${int("quality", o.quality, 1, 100)}`);
  if (o.defaultImage) {
    if (!isImageId(o.defaultImage)) throw new RangeError("defaultImage: not an image id");
    parts.push(`d_${o.defaultImage}`);
  }
  if (o.raw) {
    if (/[/\s]/.test(o.raw)) throw new RangeError("raw: no slashes or spaces");
    parts.push(o.raw);
  }
  const layers = o.overlay === undefined ? [] : Array.isArray(o.overlay) ? o.overlay : [o.overlay];
  if (layers.length > 5) throw new RangeError("overlay: at most 5 layers");
  return [parts.join(","), ...layers.map(layer)].filter(Boolean).join("/");
}

// 1.5 -> "1.5" (seconds, at most 3 decimals, as the server reads them)
function seconds(name, v) {
  if (typeof v !== "number" || !(v >= 0 && v < 1e6)) throw new RangeError(`${name}: seconds 0..999999`);
  const t = Math.round(v * 1000) / 1000;
  return String(t);
}

// 96000 -> "96k", "2m" -> "2m"
function bitRate(v) {
  if (typeof v === "string") {
    const m = /^([0-9]{1,5})(k|m)?$/.exec(v);
    if (!m) throw new RangeError('bitRate: bits per second, or like "800k" / "2m"');
    const n = Number(m[1]) * (m[2] === "k" ? 1e3 : m[2] === "m" ? 1e6 : 1);
    if (n < 16000 || n > 1e8) throw new RangeError("bitRate: 16k..100m");
    return v;
  }
  if (!Number.isInteger(v) || v < 16000 || v > 1e8) throw new RangeError("bitRate: 16000..100000000 bits per second");
  if (v % 1e6 === 0) return `${v / 1e6}m`;
  if (v % 1e3 === 0) return `${v / 1e3}k`;
  return String(v);
}

const LAYER_GRAVITY = ["center", "north", "north_east", "east", "south_east", "south", "south_west", "west", "north_west"];
const FONTS = ["arial", "helvetica", "verdana", "sans", "times", "georgia", "serif", "courier", "mono", "monospace"];

// 0.03 -> "0.03", -0.5 -> "-0.5" (at most 3 decimals, as the server reads them)
function fraction(name, v, min, max) {
  if (typeof v !== "number" || !(v >= min && v <= max)) throw new RangeError(`${name} must be ${min}..${max}`);
  const t = Math.round(v * 1000) / 1000;
  const s = Math.abs(t).toFixed(3).replace(/0+$/, "").replace(/\.$/, ".0");
  return (t < 0 ? "-" : "") + s;
}

function offset(name, v) {
  if (Number.isInteger(v)) return String(int(name, v, -16383, 16383));
  return fraction(name, v, -1, 1);
}

/**
 * One layer component: "l_logo,g_south_east,o_60,w_0.2" or "l_text:arial_40_bold:Hello%20World,co_white".
 * The text is percent-encoded here (the form the server reads and signatures cover).
 * @param {Overlay} l
 * @returns {string}
 */
export function layer(l) {
  if (!l || typeof l !== "object") throw new TypeError('overlay: an object like { image: "logo" } or { text: "Hi" }');
  const hasImage = l.image !== undefined,
    hasText = l.text !== undefined;
  if (hasImage === hasText) throw new RangeError("overlay: give either image or text");
  const parts = [];
  if (hasImage) {
    if (!isImageId(l.image)) throw new RangeError(`overlay.image: "${l.image}" is not an image id`);
    parts.push(`l_${l.image}`);
    // color on an image layer recolours it: every visible pixel becomes the colour (one-colour logos)
    if (l.color !== undefined) parts.push(`co_${color("overlay.color", l.color)}`);
    if (l.shadow || l.outline) throw new RangeError("overlay: shadow and outline are for text");
  } else {
    const text = String(l.text);
    if (!text || new TextEncoder().encode(text).length > 200) throw new RangeError("overlay.text: 1..200 bytes");
    if (/[\u0000-\u001f\u007f]/.test(text)) throw new RangeError("overlay.text: no control characters or new lines");
    const font = (l.font ?? "arial").toLowerCase();
    if (!FONTS.includes(font)) throw new RangeError(`overlay.font must be one of ${FONTS.join(", ")}`);
    const style = `${font}_${int("overlay.size", l.size ?? 32, 4, 500)}${l.bold ? "_bold" : ""}${l.italic ? "_italic" : ""}`;
    parts.push(`l_text:${style}:${encodeURIComponent(text)}`);
    if (l.color !== undefined) parts.push(`co_${color("overlay.color", l.color)}`);
    if (l.shadow) parts.push("e_shadow");
    if (l.outline)
      parts.push(`bo_${int("overlay.outline.width", l.outline.width, 1, 20)}_${color("overlay.outline.color", l.outline.color)}`);
  }
  if (l.gravity !== undefined) {
    if (!LAYER_GRAVITY.includes(l.gravity)) throw new RangeError(`overlay.gravity must be one of ${LAYER_GRAVITY.join(", ")}`);
    if (l.gravity !== "center") parts.push(`g_${l.gravity}`);
  }
  if (l.x) parts.push(`x_${offset("overlay.x", l.x)}`);
  if (l.y) parts.push(`y_${offset("overlay.y", l.y)}`);
  if (l.width !== undefined && l.relativeWidth !== undefined) throw new RangeError("overlay: width or relativeWidth, not both");
  if (l.width !== undefined) parts.push(`w_${int("overlay.width", l.width, 1, 16383)}`);
  if (l.relativeWidth !== undefined) {
    if (!(l.relativeWidth > 0)) throw new RangeError("overlay.relativeWidth must be 0 < f <= 1");
    parts.push(`w_${fraction("overlay.relativeWidth", l.relativeWidth, 0.001, 1)}`);
  }
  if (l.opacity !== undefined && l.opacity !== 100) parts.push(`o_${int("overlay.opacity", l.opacity, 0, 100)}`);
  if (l.angle) parts.push(`a_${int("overlay.angle", l.angle, -360, 360)}`);
  if (l.tiled) parts.push("fl_tiled");
  if (l.blend !== undefined) {
    if (l.blend !== "multiply" && l.blend !== "screen") throw new RangeError('overlay.blend: "multiply" or "screen"');
    parts.push(`e_${l.blend}`);
  }
  return parts.join(",");
}

/**
 * imagepp ids: 1-64 letters, digits, '-' and '_' (and not "v" + digits).
 * @param {string} id
 * @returns {boolean}
 */
export function isImageId(id) {
  return /^[A-Za-z0-9_-]{1,64}$/.test(id) && !/^v[0-9]+$/.test(id);
}
