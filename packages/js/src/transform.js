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
 * @property {string} [raw] extra raw parameters appended as-is, e.g. "q_70"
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
