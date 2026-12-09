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
  if (s.includes("/")) throw new RangeError("transformation can't contain '/'");
  return s;
}

/**
 * The part after /img/ (and after a signature): "v3/w_200/<id>". Signed URLs sign exactly this.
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
  return `${trimBase(baseUrl)}/img/${deliveryPath(id, o)}`;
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
  return `${tx ? tx + "/" : ""}initials:${encodeURIComponent(n)}`;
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

function withOptions(t, extra) {
  if (t === undefined) return transformation(extra);
  if (typeof t === "string") {
    const add = transformation(extra);
    return [t, add].filter(Boolean).join(",");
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

/**
 * @typedef {Object} ImageppUrls
 * @property {string} baseUrl
 * @property {function(id: string, o?: UrlOptions): string} url
 * @property {function(name: string, t?: string | TransformOptions): string} initials
 * @property {function(id: string, widths: number[], base?: Omit<TransformOptions, "width" | "dpr"> & { width?: number }, version?: number): string} srcSet
 * @property {function(id: string, t: string | TransformOptions, dprs?: number[], version?: number): string} dprSrcSet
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
  };
}
