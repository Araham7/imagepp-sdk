/**
 * A loader for Next.js' <Image> (next/image), like Cloudinary's: Next asks for one URL per width and
 * imagepp makes that size. No dependency on Next itself; the loader is a plain function.
 *
 *   // imagepp-loader.js (next.config.js: images: { loader: "custom", loaderFile: "./imagepp-loader.js" })
 *   "use client";
 *   import { imageppLoader } from "@imagepp/js/next";
 *   export default imageppLoader({ baseUrl: process.env.NEXT_PUBLIC_IMAGEPP_URL });
 *
 *   <Image src="6MnvYGd8DY5TxWy_" width={800} height={600} alt="" />
 *     ->  …/img/w_1920,c_limit,f_auto,q_auto/6MnvYGd8DY5TxWy_ 1920w, …
 *
 * src can be:
 *   "<id>"                               an image id
 *   "v3/<id>"                            one exact version (cached forever)
 *   "e_grayscale/<id>", "c_fill,h_600,w_800,g_face/<id>"   with your own transformation (width is Next's;
 *                                        a height is scaled with it when you give w_ and h_)
 *   "w_400/l_logo,g_south_east/<id>"     with layers
 *   "@shop/products/shoe.jpg"            an upload mapping (imagepp 0.20)
 *   "initials:Ana Roy"                   a letters avatar
 *   "https://img.example.com/img/…"      a full imagepp URL on the same baseUrl (as imageUrl() builds it)
 * Any other src ("/logo.png", another site's URL, data: / blob:) comes back unchanged.
 */
import { isImageId, transformation } from "./transform.js";
import { encodePath } from "./url.js";

/** @typedef {import("./transform.js").TransformOptions} TransformOptions */

/**
 * @typedef {Object} NextLoaderOptions
 * @property {string} baseUrl your imagepp server, e.g. process.env.NEXT_PUBLIC_IMAGEPP_URL
 * @property {"limit" | "scale" | "fit" | "mfit" | null} [crop="limit"] c_ for every picture; "limit" never enlarges
 *   a small picture. null: none. A src with its own c_ (or a t_ named transformation) keeps its own.
 * @property {"auto" | "webp" | "avif" | "jpg" | "png" | null} [format="auto"] f_ for every picture. Behind a CDN that
 *   can't split its cache by the Accept header use "webp" (see imagepp's "f_auto behind a CDN"). null: none.
 * @property {number | "auto" | null} [quality="auto"] q_ when <Image> has no quality prop. null: none.
 * @property {string | TransformOptions} [transformation] added to every picture (e.g. a watermark layer);
 *   the src's own parameters win over it
 * @property {"keep" | "error"} [others="keep"] what to do with a src that isn't imagepp's: keep it as it is
 *   (Next then serves it without resizing), or throw
 */

/**
 * @typedef {Object} NextLoaderParams what Next passes to a loader
 * @property {string} src
 * @property {number} width
 * @property {number} [quality]
 */

const CROPS = ["limit", "scale", "fit", "mfit"];
const FORMATS = ["auto", "webp", "avif", "jpg", "png"];

function trimBase(baseUrl) {
  if (typeof baseUrl !== "string" || !/^https?:\/\//.test(baseUrl))
    throw new TypeError(`imageppLoader: baseUrl must start with http:// or https:// (got "${baseUrl}")`);
  return baseUrl.replace(/\/+$/, "");
}

// encode what needs it, but keep %XX that is already there (text layers come encoded from transformation())
function encodeKeep(path) {
  return path
    .split(/(%[0-9A-Fa-f]{2})/)
    .map((s, i) => (i % 2 ? s : encodePath(s)))
    .join("");
}

const isLayer = (comp) => comp.split(",").some((p) => p.startsWith("l_"));
// the parameter's name: "w" for w_200, "e_blur" for e_blur:300 (effects may repeat with other names)
const key = (p) => (p.startsWith("e_") ? p.split(":")[0] : p.split("_")[0]);

/**
 * The imagepp URL for one width, as Next's loader. Use imageppLoader() to bind the options once.
 * @param {NextLoaderOptions} o
 * @param {NextLoaderParams} params
 * @returns {string}
 */
export function nextImageUrl(o, { src, width, quality }) {
  const base = trimBase(o.baseUrl);
  if (!Number.isInteger(width) || width < 1 || width > 16383)
    throw new RangeError(`imageppLoader: width 1..16383 (got ${width})`);
  if (typeof src !== "string" || !src) throw new TypeError("imageppLoader: src must be a string");

  let path;
  if (src.startsWith(base + "/img/")) path = src.slice(base.length + 5).replace(/[?#].*$/, "");
  else if (src.startsWith("/") || /^[a-z][a-z0-9+.-]*:\/\//i.test(src) || /^(data|blob):/i.test(src)) {
    if (o.others === "error") throw new RangeError(`imageppLoader: "${src}" is not an imagepp image`);
    return src;
  } else path = encodeKeep(src.replace(/^\/+/, ""));

  const segs = path.split("/");
  if (segs.some((s) => s === "")) throw new RangeError(`imageppLoader: empty part in "${src}"`);
  if (segs[0].startsWith("s--"))
    throw new RangeError("imageppLoader: a signed URL can't be resized here (use a named transformation, t_<name>)");

  // what the picture is: an id, initials:<name> or @mapping/<path>
  let head, tail;
  const m = segs.findIndex((s) => s.startsWith("@"));
  if (m >= 0) {
    if (!/^@[a-z0-9][a-z0-9-]{0,23}$/.test(segs[m]) || m === segs.length - 1)
      throw new RangeError(`imageppLoader: "${src}": a mapping is @<name>/<path>`);
    head = segs.slice(0, m);
    tail = segs.slice(m).join("/");
  } else {
    tail = segs[segs.length - 1];
    head = segs.slice(0, -1);
    if (!isImageId(tail) && !/^initials:./.test(tail)) throw new RangeError(`imageppLoader: "${src}" ends in no image id`);
  }
  const version = head.length && /^v[0-9]+$/.test(head[0]) ? head.shift() : undefined;

  // config transformation first, the src's own parameters override it; layers keep their order
  const extra =
    o.transformation === undefined
      ? ""
      : typeof o.transformation === "string"
        ? o.transformation
        : transformation(o.transformation);
  const params = new Map();
  const layers = [];
  for (const comp of [...(extra ? extra.split("/") : []), ...head]) {
    if (isLayer(comp)) layers.push(comp);
    else for (const p of comp.split(",")) if (p) params.set(key(p), p);
  }

  // Next's width wins; a height given with a width keeps the shape; dpr_ is already in Next's widths
  const w = Number((/^w_([0-9]+)$/.exec(params.get("w") ?? "") ?? [])[1]);
  const h = Number((/^h_([0-9]+)$/.exec(params.get("h") ?? "") ?? [])[1]);
  if (w && h) params.set("h", `h_${Math.max(1, Math.round((h * width) / w))}`);
  params.delete("w");
  params.delete("dpr");
  const out = [`w_${width}`, ...params.values()];

  const named = params.has("t");
  const crop = o.crop === undefined ? "limit" : o.crop;
  const format = o.format === undefined ? "auto" : o.format;
  const q = quality ?? (named ? null : o.quality === undefined ? "auto" : o.quality);
  if (!named && crop && !params.has("c")) out.push(`c_${crop}`);
  if (!named && format && !params.has("f")) out.push(`f_${format}`);
  if (q !== null && q !== undefined && !params.has("q")) {
    if (q !== "auto" && !(Number.isInteger(q) && q >= 1 && q <= 100))
      throw new RangeError("imageppLoader: quality 1..100 or auto");
    out.push(`q_${q}`);
  }
  return `${base}/img/${[version, out.join(","), ...layers, tail].filter(Boolean).join("/")}`;
}

/**
 * A loader for next/image: export default imageppLoader({ baseUrl }) from your loaderFile, or pass it as
 * <Image loader={...}> (in a client component).
 * @param {NextLoaderOptions} o
 * @returns {(params: NextLoaderParams) => string}
 */
export function imageppLoader(o) {
  const opts = { ...o, baseUrl: trimBase(o?.baseUrl) };
  if (opts.crop != null && !CROPS.includes(opts.crop)) throw new RangeError(`imageppLoader: crop ${CROPS.join(", ")} or null`);
  if (opts.format != null && !FORMATS.includes(opts.format))
    throw new RangeError(`imageppLoader: format ${FORMATS.join(", ")} or null`);
  if (
    opts.quality != null &&
    opts.quality !== "auto" &&
    !(Number.isInteger(opts.quality) && opts.quality >= 1 && opts.quality <= 100)
  )
    throw new RangeError("imageppLoader: quality 1..100, auto or null");
  if (opts.others !== undefined && opts.others !== "keep" && opts.others !== "error")
    throw new RangeError('imageppLoader: others "keep" or "error"');
  if (typeof opts.transformation === "object") opts.transformation = transformation(opts.transformation);
  return (params) => nextImageUrl(opts, params);
}
