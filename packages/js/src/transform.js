/**
 * Transformation builder: typed options -> imagepp's URL text ("w_200,h_200,c_fill,f_auto").
 * Same parameters as the server (see imagepp's README "Transformations").
 * @typedef {"scale" | "fill" | "fit" | "thumb" | "pad" | "crop"} Crop
 */
/**
 * @typedef {| "center" | "auto" | "face" | "faces" | "north" | "north_east" | "east" | "south_east" | "south" | "south_west" | "west" | "north_west"} Gravity
 */
/**
 * @typedef {"jpg" | "png" | "webp" | "avif" | "auto"} Format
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
 * @property {string} [background] colour for c_pad and transparent areas in JPEG: "fff", "ff0000", "transparent", ...
 * @property {string} [color] letter colour for initials avatars
 * @property {"grayscale" | { blur: number }} [effect]
 * @property {number | "auto"} [dpr] device pixel ratio 1..4, or "auto" (client hint)
 * @property {string} [defaultImage] default image id when the requested one doesn't exist
 * @property {string} [named] a named transformation (t_<name>); other options override it
 * @property {boolean} [noWatermark] fl_no_watermark: skip the automatic watermark (only works in a URL
 *   signed by an app with the admin permission)
 * @property {Overlay | Overlay[]} [overlay] layers drawn on the picture (watermarks, logos, text), in order
 * @property {string} [raw] extra raw parameters appended as-is, e.g. "q_70"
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
 * @property {string} [color] text colour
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

/**
 * "w_200,h_200,c_fill" from options (empty string when nothing is set).
 * @param {TransformOptions} [o={}]
 * @returns {string}
 */
export function transformation(o = {}) {
  const parts = [];
  if (o.noWatermark) parts.push("fl_no_watermark");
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
  if (o.background) parts.push(`b_${color("background", o.background)}`);
  if (o.color) parts.push(`co_${color("color", o.color)}`);
  if (o.effect) {
    if (o.effect === "grayscale") parts.push("e_grayscale");
    else parts.push(`e_blur:${int("effect.blur", o.effect.blur, 1, 2000)}`);
  }
  if (o.dpr !== undefined) {
    if (o.dpr === "auto") parts.push("dpr_auto");
    else {
      if (!(o.dpr >= 1 && o.dpr <= 4)) throw new RangeError("dpr must be 1..4");
      const t = Math.round(o.dpr * 100) / 100;
      parts.push(`dpr_${Number.isInteger(t) ? t.toFixed(1) : String(t)}`);
    }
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
    if (l.color !== undefined || l.shadow || l.outline) throw new RangeError("overlay: color, shadow and outline are for text");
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
