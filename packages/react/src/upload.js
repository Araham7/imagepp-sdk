/**
 * The upload widget's engine, without React: checks files before they are sent, crops / shrinks them
 * in the browser, and uploads them to imagepp in a queue (a few at a time, with progress, cancel and
 * retry). Usable from any framework:
 *
 *   import { UploadQueue, validateFile } from "@imagepp/react/upload";
 *   const queue = new UploadQueue({ signUrl: "/api/imagepp/sign", onUpload: (img) => console.log(img.id) });
 *   queue.subscribe(() => render(queue.getSnapshot()));
 *   queue.add([{ file }]);
 *
 * Uploads go straight from the browser to imagepp with fields your server signed (signUpload() of
 * @imagepp/node), so the secret never reaches the browser - or with an unsigned preset.
 */
import { drawCrop, initialCrop, outputSize, roundCrop, rotatedSize } from "./crop.js";
import { defaultLabels } from "./labels.js";
import { editedCanvas, hasTransparency, makeCanvas } from "./edit.js";

/** Formats the imagepp server accepts. */
export const DEFAULT_ACCEPT = ["image/jpeg", "image/png", "image/webp"];

const TYPE_NAMES = {
  "image/jpeg": "JPEG",
  "image/png": "PNG",
  "image/webp": "WebP",
  "image/gif": "GIF",
  "image/avif": "AVIF",
  "application/pdf": "PDF",
  "video/mp4": "MP4",
  "video/quicktime": "MOV",
  "video/webm": "WebM",
  "video/x-matroska": "MKV",
  "audio/mpeg": "MP3",
  "audio/mp4": "M4A",
  "audio/wav": "WAV",
  "audio/ogg": "Ogg",
  "audio/flac": "FLAC",
};
const EXT_TYPES = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  avif: "image/avif",
  pdf: "application/pdf",
  mp4: "video/mp4",
  m4v: "video/mp4",
  mov: "video/quicktime",
  webm: "video/webm",
  mkv: "video/x-matroska",
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  wav: "audio/wav",
  ogg: "audio/ogg",
  oga: "audio/ogg",
  opus: "audio/ogg",
  flac: "audio/flac",
};

/**
 * "1.5 MB"
 * @param {number} n bytes
 * @returns {string}
 */
export function formatBytes(n) {
  if (!(n >= 0)) return "";
  if (n < 1024) return `${n} B`;
  const units = ["KB", "MB", "GB"];
  let v = n / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v >= 10 || Number.isInteger(v) ? Math.round(v) : v.toFixed(1)} ${units[i]}`;
}

/**
 * 5242880, "5mb", "500 KB" -> bytes. undefined / null / 0 -> 0 (no limit).
 * @param {number | string | undefined | null} v
 * @returns {number}
 */
export function parseBytes(v) {
  if (v == null || v === "") return 0;
  if (typeof v === "number") {
    if (!(v >= 0)) throw new RangeError("maxBytes must be >= 0");
    return Math.floor(v);
  }
  const m = /^\s*(\d+(?:\.\d+)?)\s*(b|kb|mb|gb)?\s*$/i.exec(String(v));
  if (!m) throw new RangeError(`maxBytes: cannot read '${v}' (use 5242880 or "5mb")`);
  const mult = { b: 1, kb: 1024, mb: 1024 ** 2, gb: 1024 ** 3 }[(m[2] ?? "b").toLowerCase()];
  return Math.floor(Number(m[1]) * mult);
}

/**
 * The accept list as people read it: "JPEG, PNG, WebP".
 * @param {string[]} accept
 * @returns {string}
 */
export function describeAccept(accept) {
  return accept
    .map(
      (a) =>
        TYPE_NAMES[a] ??
        (a === "image/*" ? "images" : a === "video/*" ? "videos" : a === "audio/*" ? "sounds" : a.startsWith(".") ? a.slice(1).toUpperCase() : a),
    )
    .join(", ");
}

/**
 * The MIME type of a file: its own `type`, else from the name's extension.
 * @param {{ type?: string, name?: string }} file
 * @returns {string}
 */
export function typeOf(file) {
  if (file.type) return file.type.toLowerCase();
  const ext = /\.([a-z0-9]+)$/i.exec(file.name ?? "")?.[1]?.toLowerCase();
  return (ext && EXT_TYPES[ext]) || "";
}

/**
 * Does the file match one of "image/png", "image/*", ".png"?
 * @param {{ type?: string, name?: string }} file
 * @param {string[]} accept
 * @returns {boolean}
 */
export function matchesAccept(file, accept) {
  if (!accept?.length) return true;
  const type = typeOf(file);
  const name = (file.name ?? "").toLowerCase();
  return accept.some((a) => {
    a = a.trim().toLowerCase();
    if (a.startsWith(".")) return name.endsWith(a) || (EXT_TYPES[a.slice(1)] && EXT_TYPES[a.slice(1)] === type);
    if (a.endsWith("/*")) return type.startsWith(a.slice(0, -1));
    return a === type;
  });
}

/**
 * The real format, from the first bytes (a renamed text file is not an image).
 * @param {Blob} blob
 * @returns {Promise<string | null>} "image/jpeg" | "image/png" | "image/webp" | "image/gif" | "image/avif" |
 *   "application/pdf" | "video/mp4" | "video/quicktime" | "video/webm" | "video/x-matroska" | "audio/mpeg" |
 *   "audio/mp4" | "audio/wav" | "audio/ogg" | "audio/flac" | null
 */
export async function sniffType(blob) {
  const b = new Uint8Array(await blob.slice(0, 16).arrayBuffer());
  const s = (i, str) => [...str].every((ch, k) => b[i + k] === ch.charCodeAt(0));
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b[0] === 0x89 && s(1, "PNG")) return "image/png";
  if (s(0, "RIFF") && s(8, "WEBP")) return "image/webp";
  if (s(0, "GIF8")) return "image/gif";
  if (s(4, "ftyp") && (s(8, "avif") || s(8, "avis"))) return "image/avif";
  if (s(0, "%PDF-")) return "application/pdf";
  // imagepp 0.19: videos and sounds (the server checks codecs, length and size again)
  if (s(4, "ftyp")) {
    if (s(8, "M4A ") || s(8, "M4B ") || s(8, "M4P ")) return "audio/mp4";
    if (s(8, "qt  ")) return "video/quicktime";
    if (s(8, "heic") || s(8, "heix") || s(8, "mif1") || s(8, "msf1")) return null;
    return "video/mp4";
  }
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) {
    // EBML: WebM or Matroska (the doctype is a few bytes in)
    const head = new TextDecoder("latin1").decode(new Uint8Array(await blob.slice(0, 64).arrayBuffer()));
    return head.includes("webm") ? "video/webm" : "video/x-matroska";
  }
  if (s(0, "ID3") || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0 && (b[1] & 0x06) !== 0)) return "audio/mpeg";
  if (s(0, "RIFF") && s(8, "WAVE")) return "audio/wav";
  if (s(0, "OggS")) return "audio/ogg";
  if (s(0, "fLaC")) return "audio/flac";
  return null;
}

/**
 * Is this a video or sound type (imagepp 0.19)?
 * @param {string | null | undefined} type
 * @returns {"video" | "audio" | null}
 */
export function mediaKind(type) {
  if (!type) return null;
  if (type.startsWith("video/")) return "video";
  if (type.startsWith("audio/")) return "audio";
  return null;
}

/**
 * Frames in a GIF (its image descriptors), 0 when the data is not a readable GIF. Reads the block
 * structure, so a 0x2C byte inside image data is not miscounted.
 * @param {Uint8Array} b
 * @returns {number}
 */
export function gifFrames(b) {
  if (b.length < 13 || b[0] !== 0x47 || b[1] !== 0x49 || b[2] !== 0x46) return 0;
  let p = 13;
  if (b[10] & 0x80) p += 3 * (1 << ((b[10] & 7) + 1)); // global colour table
  const skipSubBlocks = () => {
    while (p < b.length) {
      const n = b[p++];
      if (n === 0) return true;
      p += n;
    }
    return false;
  };
  let frames = 0;
  while (p < b.length) {
    const t = b[p++];
    if (t === 0x3b) break; // trailer
    if (t === 0x21) {
      p++; // extension label
      if (!skipSubBlocks()) break;
    } else if (t === 0x2c) {
      if (p + 9 > b.length) break;
      const flags = b[p + 8];
      p += 9;
      if (flags & 0x80) p += 3 * (1 << ((flags & 7) + 1)); // local colour table
      p++; // LZW minimum code size
      if (!skipSubBlocks()) {
        frames++;
        break;
      }
      frames++;
    } else break;
  }
  return frames;
}

/**
 * Is this an animated WebP? (an extended "VP8X" header with the animation flag, or an ANIM chunk)
 * @param {Uint8Array} b the first 64 bytes or more
 * @returns {boolean}
 */
export function webpAnimated(b) {
  const s = (i, str) => [...str].every((ch, k) => b[i + k] === ch.charCodeAt(0));
  if (b.length < 21 || !s(0, "RIFF") || !s(8, "WEBP")) return false;
  return s(12, "VP8X") && (b[20] & 0x02) !== 0;
}

/**
 * What kind of upload this is: "image" (can be cropped / edited), "animation" (an animated GIF / WebP,
 * uploaded as it is so every frame survives) or "pdf" (uploaded as it is).
 * @param {Blob} blob
 * @param {string | null} type from sniffType()
 * @returns {Promise<{ kind: "image" | "animation" | "pdf" | "video" | "audio", frames?: number }>}
 */
export async function fileKind(blob, type) {
  if (type === "application/pdf") return { kind: "pdf" };
  const media = mediaKind(type);
  if (media) return { kind: media };
  if (type === "image/gif") {
    const frames = gifFrames(new Uint8Array(await blob.arrayBuffer()));
    return frames > 1 ? { kind: "animation", frames } : { kind: "image" };
  }
  if (type === "image/webp") return webpAnimated(new Uint8Array(await blob.slice(0, 64).arrayBuffer())) ? { kind: "animation" } : { kind: "image" };
  return { kind: "image" };
}

/**
 * @typedef {Object} Rules
 * @property {string[]} [accept] MIME types, "image/*" or extensions; default JPEG, PNG, WebP
 * @property {number | string} [maxBytes] e.g. 5242880 or "5mb"; 0 = no limit
 * @property {number} [minWidth]
 * @property {number} [minHeight]
 * @property {number} [maxWidth] reject bigger pictures (see also `downscale`, which shrinks them instead)
 * @property {number} [maxHeight]
 * @property {number} [maxFiles] at most this many files in the list
 */

/**
 * @typedef {Object} Rejection
 * @property {"type" | "notImage" | "tooBig" | "tooSmall" | "tooLarge" | "tooMany"} code
 * @property {string} message for people (from the labels)
 * @property {string} [name] the file's name
 */

/**
 * Checks that need no reading: type and size. null = fine.
 * @param {{ type?: string, name?: string, size: number }} file
 * @param {Rules} [rules]
 * @param {import("./labels.js").Labels} [labels]
 * @returns {Rejection | null}
 */
export function checkFile(file, rules = {}, labels = defaultLabels) {
  const accept = rules.accept ?? DEFAULT_ACCEPT;
  const name = file.name || "file";
  if (!matchesAccept(file, accept)) return { code: "type", name, message: labels.badType(name, describeAccept(accept)) };
  const max = parseBytes(rules.maxBytes);
  if (max && file.size > max) return { code: "tooBig", name, message: labels.tooBig(name, formatBytes(max)) };
  return null;
}

/**
 * Checks on the picture's size in pixels. null = fine.
 * @param {{ width: number, height: number }} size
 * @param {Rules} [rules]
 * @param {import("./labels.js").Labels} [labels]
 * @param {string} [name]
 * @returns {Rejection | null}
 */
export function checkDimensions(size, rules = {}, labels = defaultLabels, name = "file") {
  const { width, height } = size;
  if ((rules.minWidth && width < rules.minWidth) || (rules.minHeight && height < rules.minHeight))
    return { code: "tooSmall", name, message: labels.tooSmall(name, rules.minWidth ?? 1, rules.minHeight ?? 1) };
  if ((rules.maxWidth && width > rules.maxWidth) || (rules.maxHeight && height > rules.maxHeight))
    return { code: "tooLarge", name, message: labels.tooLarge(name, rules.maxWidth ?? width, rules.maxHeight ?? height) };
  return null;
}

/**
 * How many of `adding` still fit.
 * @param {number} current files already in the list
 * @param {number} adding
 * @param {Rules} [rules]
 * @returns {number}
 */
export function roomFor(current, adding, rules = {}) {
  if (!rules.maxFiles) return adding;
  return Math.max(0, Math.min(adding, rules.maxFiles - current));
}

/**
 * @typedef {Object} DecodedImage
 * @property {CanvasImageSource} source upright (EXIF orientation applied)
 * @property {number} width
 * @property {number} height
 * @property {() => void} close free the memory
 */

/**
 * Decode an image in the browser, EXIF orientation applied (phone photos come out the right way up).
 * @param {Blob} blob
 * @returns {Promise<DecodedImage>}
 */
export async function decodeImage(blob) {
  if (typeof createImageBitmap === "function") {
    try {
      const bmp = await createImageBitmap(blob, { imageOrientation: "from-image" });
      return { source: bmp, width: bmp.width, height: bmp.height, close: () => bmp.close?.() };
    } catch {
      // some browsers reject the option or the format: fall back to <img>, which also applies EXIF
    }
  }
  if (typeof Image === "undefined" || typeof URL === "undefined") throw new Error("cannot decode images here");
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    await img.decode();
    return { source: img, width: img.naturalWidth, height: img.naturalHeight, close: () => {} };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Every check for one file: type, size, real format, pixel size. Returns the decoded image to reuse
 * (crop, shrink) - close() it when done - or the reason it was refused.
 * @param {Blob & { name?: string }} file
 * @param {Rules} [rules]
 * @param {import("./labels.js").Labels} [labels]
 * @param {{ decode?: (blob: Blob) => Promise<DecodedImage> }} [o] decoder (tests)
 * @returns {Promise<{ ok: true, image: DecodedImage | null, kind: "image" | "animation" | "pdf" | "video" | "audio", frames?: number } |
 *   { ok: false, rejection: Rejection }>} image is null for a PDF, a video or a sound (no pixels in the browser)
 */
export async function validateFile(file, rules = {}, labels = defaultLabels, o = {}) {
  const name = file.name || "file";
  const quick = checkFile(file, rules, labels);
  if (quick) return { ok: false, rejection: quick };
  const real = await sniffType(file);
  const accept = rules.accept ?? DEFAULT_ACCEPT;
  if (!real) return { ok: false, rejection: { code: "notImage", name, message: labels.notImage(name) } };
  // the bytes must be an accepted format too (a .jpg name on a PNG is fine if PNG is allowed)
  const realOk = accept.some((a) => {
    a = a.trim().toLowerCase();
    if (a.startsWith(".")) return EXT_TYPES[a.slice(1)] === real;
    if (a.endsWith("/*")) return real.startsWith(a.slice(0, -1));
    return a === real;
  });
  if (!realOk) return { ok: false, rejection: { code: "type", name, message: labels.badType(name, describeAccept(accept)) } };
  const kind = await fileKind(file, real);
  if (kind.kind === "pdf") return { ok: true, image: null, kind: "pdf" }; // the server checks pages and sizes
  if (kind.kind === "video" || kind.kind === "audio") return { ok: true, image: null, kind: kind.kind }; // the server probes them
  let image;
  try {
    image = await (o.decode ?? decodeImage)(file);
  } catch {
    return { ok: false, rejection: { code: "notImage", name, message: labels.notImage(name) } };
  }
  const dims = checkDimensions(image, rules, labels, name);
  if (dims) {
    image.close();
    return { ok: false, rejection: dims };
  }
  return { ok: true, image, ...kind };
}

/**
 * @typedef {Object} OutputOptions
 * @property {number} [maxWidth] shrink bigger results to this (never enlarges)
 * @property {number} [maxHeight]
 * @property {number} [quality] 0..1 for JPEG / WebP, default 0.9
 * @property {string} [type] "image/jpeg" | "image/png" | "image/webp"; default: the input's type (else JPEG)
 */

/**
 * Should this file be re-encoded at all? Not when it is neither cropped nor too big: then the original
 * bytes go up untouched (no quality lost).
 * @param {{ width: number, height: number }} image
 * @param {import("./crop.js").Crop | null} crop
 * @param {number} rotation
 * @param {OutputOptions} [out]
 * @param {import("./edit.js").EditOp[]} [edits] marks, blur, erase ...
 * @returns {boolean}
 */
export function needsRender(image, crop, rotation, out = {}, edits = []) {
  if (edits && edits.length) return true;
  if (rotation % 360 !== 0) return true;
  if (crop && (crop.x > 0.5 || crop.y > 0.5 || crop.w < image.width - 0.5 || crop.h < image.height - 0.5)) return true;
  if (out.maxWidth && image.width > out.maxWidth) return true;
  if (out.maxHeight && image.height > out.maxHeight) return true;
  return Boolean(out.type);
}

function toBlob(canvas, type, quality) {
  if (typeof canvas.convertToBlob === "function") return canvas.convertToBlob({ type, quality });
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("could not encode the image"))), type, quality),
  );
}

/**
 * The output type: the input's (else JPEG), but never JPEG when an edit cut a transparent hole (PNG,
 * or WebP when the input was WebP), so the hole is not silently filled with white.
 * @param {string | undefined} wanted OutputOptions.type
 * @param {string | undefined} inputType
 * @param {boolean} transparent
 * @returns {{ type: string, switched: boolean }}
 */
export function outputType(wanted, inputType, transparent) {
  const keep = ["image/jpeg", "image/png", "image/webp"];
  const type = wanted ?? (keep.includes(inputType ?? "") ? inputType : "image/jpeg");
  if (transparent && type === "image/jpeg")
    return { type: inputType === "image/webp" ? "image/webp" : "image/png", switched: true };
  return { type, switched: false };
}

/**
 * Edit, crop, turn and shrink in the browser; returns the new file (EXIF and GPS are gone too, since only
 * pixels are kept).
 * @param {DecodedImage} image
 * @param {{ crop?: import("./crop.js").Crop | null, rotation?: number, edits?: import("./edit.js").EditOp[], inputType?: string, name?: string } & OutputOptions} [o]
 * @returns {Promise<{ blob: Blob, width: number, height: number, name: string, type: string, switchedType: boolean }>}
 */
export async function renderImage(image, o = {}) {
  const rotation = o.rotation ?? 0;
  const r = rotatedSize(image.width, image.height, rotation);
  const crop = roundCrop(o.crop ?? initialCrop(r.width, r.height), r.width, r.height);
  const size = outputSize(crop, o.maxWidth, o.maxHeight);
  const edits = o.edits ?? [];
  const { type, switched } = outputType(o.type, o.inputType, hasTransparency(edits));
  // edits go on the full-size upright photo first; then turn + crop + shrink as usual
  const source = edits.length ? editedCanvas(image.source, image.width, image.height, edits) : image.source;
  const canvas = makeCanvas(size.width, size.height);
  const ctx = canvas.getContext("2d");
  if (type === "image/jpeg") {
    ctx.fillStyle = "#fff"; // JPEG has no transparency
    ctx.fillRect(0, 0, size.width, size.height);
  }
  drawCrop(ctx, source, image.width, image.height, rotation, crop, size.width, size.height);
  const blob = await toBlob(canvas, type, o.quality ?? 0.9);
  const ext = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" }[type];
  const base = (o.name ?? "image").replace(/\.[a-z0-9]+$/i, "");
  return { blob, width: size.width, height: size.height, name: `${base}.${ext}`, type, switchedType: switched };
}

// ------------------------------------------------------------------------------------ the queue

/**
 * @typedef {Object} Signature what imagepp needs to accept one upload
 * @property {string} uploadUrl e.g. https://img.example.com/api/v1/upload
 * @property {Record<string, string>} fields posted with the file (signed by your server)
 */

/**
 * @typedef {Object} FileInfo
 * @property {string} name
 * @property {number} size
 * @property {string} type
 * @property {number} [width]
 * @property {number} [height]
 */

/**
 * @typedef {Object} QueueOptions
 * @property {(info: FileInfo) => Signature | Promise<Signature>} [getSignature] ask your server (it calls
 *   signUpload() of @imagepp/node, after checking who the user is)
 * @property {string} [signUrl] or: POST {name, size, type, width, height} as JSON here, get a Signature back
 * @property {RequestInit} [signRequest] extra fetch options for signUrl (headers, credentials ...)
 * @property {string} [preset] or: an unsigned upload preset of the server (no signature at all)
 * @property {string} [baseUrl] the imagepp server, needed with `preset`
 * @property {number} [concurrency] uploads at the same time, default 3
 * @property {number} [timeoutMs] give up on one upload after this long; 0 = never
 * @property {(result: any, item: UploadItem) => void} [onUpload] one file is up: result = the image (id, url ...)
 * @property {(error: Error, item: UploadItem) => void} [onError]
 * @property {(items: UploadItem[]) => void} [onComplete] the queue went idle (everything up, failed or canceled)
 * @property {number} [resumableAbove] imagepp 0.19: files bigger than this go up in pieces (resumable; default
 *   8 MB, 0 = never). Needs a signed upload (getSignature / signUrl); the server's MAX_MEDIA_SIZE is the limit.
 *   With only `preset` every file goes up in one request (up to the server's MAX_UPLOAD_SIZE)
 * @property {number} [chunkSize] bytes per piece (default 8 MB; at most the server's UPLOAD_CHUNK_SIZE)
 * @property {() => XMLHttpRequest} [createXhr] (tests)
 * @property {typeof fetch} [fetch] (tests)
 * @property {import("./labels.js").Labels} [labels]
 */

/**
 * @typedef {Object} UploadItem
 * @property {string} id
 * @property {string} name
 * @property {number} size bytes that will be sent
 * @property {string} type
 * @property {number} [width]
 * @property {number} [height]
 * @property {"queued" | "signing" | "uploading" | "done" | "error" | "canceled"} status
 * @property {number} loaded bytes sent so far
 * @property {number} progress 0..1
 * @property {string} [error] why it failed (for people)
 * @property {any} [result] the server's answer: the image
 * @property {Blob} file what is uploaded
 * @property {any} [meta] anything you attached in add()
 */

let seq = 0;
const newId = () => `u${Date.now().toString(36)}${(seq++).toString(36)}`;

export class UploadError extends Error {
  /**
   * @param {string} message
   * @param {number} [status] HTTP status, 0 for network problems
   * @param {any} [body]
   */
  constructor(message, status = 0, body) {
    super(message);
    this.name = "UploadError";
    this.status = status;
    this.body = body;
  }
}

export class UploadQueue {
  /** @param {QueueOptions} [options] */
  constructor(options = {}) {
    if (!options.getSignature && !options.signUrl && !options.preset)
      throw new Error("UploadQueue: pass getSignature, signUrl or preset (+ baseUrl)");
    if (options.preset && !options.getSignature && !options.signUrl && !options.baseUrl)
      throw new Error("UploadQueue: an unsigned preset needs baseUrl");
    this.options = { concurrency: 3, timeoutMs: 0, ...options };
    if (!(this.options.concurrency >= 1)) throw new RangeError("concurrency must be at least 1");
    /** @type {UploadItem[]} */
    this.items = [];
    this.listeners = new Set();
    /** @type {Map<string, XMLHttpRequest>} */
    this.running = new Map();
    this.hadWork = false;
  }

  /** @param {Partial<QueueOptions>} o change callbacks / settings later (React re-renders) */
  update(o) {
    Object.assign(this.options, o);
  }

  /**
   * @param {() => void} fn called after every change
   * @returns {() => void} unsubscribe
   */
  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** @returns {UploadItem[]} the same array until something changes */
  getSnapshot() {
    return this.items;
  }

  emit() {
    for (const fn of [...this.listeners]) fn();
  }

  /** @param {string} id @param {Partial<UploadItem>} patch */
  patch(id, patch) {
    this.items = this.items.map((it) => (it.id === id ? { ...it, ...patch } : it));
    this.emit();
  }

  /** @param {string} id */
  get(id) {
    return this.items.find((it) => it.id === id);
  }

  /**
   * Add files (already checked / cropped). They start uploading at once.
   * @param {{ file: Blob, name?: string, width?: number, height?: number, meta?: any }[]} entries
   * @returns {string[]} the new items' ids
   */
  add(entries) {
    const added = entries.map((e) => ({
      id: newId(),
      name: e.name ?? /** @type {any} */ (e.file).name ?? "image",
      size: e.file.size,
      type: e.file.type,
      width: e.width,
      height: e.height,
      status: /** @type {const} */ ("queued"),
      loaded: 0,
      progress: 0,
      file: e.file,
      meta: e.meta,
    }));
    this.items = [...this.items, ...added];
    this.hadWork = true;
    this.emit();
    this.pump();
    return added.map((a) => a.id);
  }

  /** @param {string} id stop it (or keep it from starting) */
  cancel(id) {
    const it = this.get(id);
    if (!it || !["queued", "signing", "uploading"].includes(it.status)) return;
    const xhr = this.running.get(id);
    this.running.delete(id);
    this.patch(id, { status: "canceled", error: undefined });
    xhr?.abort();
    this.pump();
  }

  cancelAll() {
    for (const it of this.items) this.cancel(it.id);
  }

  /** @param {string} id try a failed or canceled upload again */
  retry(id) {
    const it = this.get(id);
    if (!it || (it.status !== "error" && it.status !== "canceled")) return;
    this.hadWork = true;
    this.patch(id, { status: "queued", error: undefined, loaded: 0, progress: 0 });
    this.pump();
  }

  /** @param {string} id take it off the list (cancels it first) */
  remove(id) {
    this.cancel(id);
    this.items = this.items.filter((it) => it.id !== id);
    this.emit();
  }

  /** remove finished, failed and canceled items */
  clear() {
    this.items = this.items.filter((it) => ["queued", "signing", "uploading"].includes(it.status));
    this.emit();
  }

  /** @returns {{ active: number, loaded: number, total: number, percent: number }} over the unfinished uploads */
  summary() {
    const active = this.items.filter((it) => ["queued", "signing", "uploading"].includes(it.status));
    const total = active.reduce((s, it) => s + it.size, 0);
    const loaded = active.reduce((s, it) => s + it.loaded, 0);
    return { active: active.length, loaded, total, percent: total ? Math.floor((loaded / total) * 100) : 0 };
  }

  pump() {
    const busy = this.items.filter((it) => it.status === "signing" || it.status === "uploading").length;
    let free = this.options.concurrency - busy;
    for (const it of this.items) {
      if (free <= 0) break;
      if (it.status !== "queued") continue;
      free--;
      this.start(it.id);
    }
    this.checkIdle();
  }

  checkIdle() {
    if (!this.hadWork) return;
    if (this.items.some((it) => ["queued", "signing", "uploading"].includes(it.status))) return;
    this.hadWork = false;
    this.options.onComplete?.(this.items);
  }

  /** @param {UploadItem} it @returns {Promise<Signature>} */
  async signature(it) {
    const o = this.options;
    const info = { name: it.name, size: it.size, type: it.type, width: it.width, height: it.height };
    if (it.meta?.replace) info.replace = it.meta.replace; // <ImageEditor>: a new version of that image (imagepp 0.17)
    let sig;
    if (o.getSignature) sig = await o.getSignature(info);
    else if (o.signUrl) {
      const f = o.fetch ?? globalThis.fetch;
      const req = o.signRequest ?? {};
      const res = await f(o.signUrl, {
        method: "POST",
        credentials: "same-origin",
        ...req,
        headers: { "Content-Type": "application/json", ...(req.headers ?? {}) },
        body: JSON.stringify(info),
      });
      const text = await res.text();
      let body;
      try {
        body = JSON.parse(text);
      } catch {
        body = undefined;
      }
      if (!res.ok)
        throw new UploadError(
          body?.error ?? `${o.labels?.signature ?? defaultLabels.signature} (${res.status})`,
          res.status,
          body,
        );
      sig = body;
    } else {
      sig = { uploadUrl: `${String(o.baseUrl).replace(/\/+$/, "")}/api/v1/upload`, fields: { preset: o.preset } };
    }
    if (!sig || typeof sig.uploadUrl !== "string" || typeof sig.fields !== "object")
      throw new UploadError("getSignature / signUrl must give { uploadUrl, fields }");
    return sig;
  }

  /** @param {string} id */
  async start(id) {
    const labels = this.options.labels ?? defaultLabels;
    this.patch(id, { status: "signing", loaded: 0, progress: 0 });
    let sig;
    try {
      sig = await this.signature(/** @type {UploadItem} */ (this.get(id)));
    } catch (e) {
      if (this.get(id)?.status !== "signing") return; // canceled meanwhile
      const msg = e instanceof UploadError && e.status ? e.message : `${labels.signature}: ${e?.message ?? e}`;
      return this.fail(id, new UploadError(msg, e?.status ?? 0, e?.body));
    }
    const it = this.get(id);
    if (!it || it.status !== "signing") return;
    this.send(it, sig, labels);
  }

  /**
   * Big files go up in pieces (imagepp 0.19 resumable uploads): from `resumableAbove` bytes (default
   * 8 MB; 0 = never). A dropped connection re-sends only the piece that failed. Only signed uploads: an
   * unsigned preset has no signature for the resumable endpoint, so its files go up in one request.
   * @param {UploadItem} it
   * @param {Signature} [sig]
   * @returns {boolean}
   */
  wantsResumable(it, sig) {
    const above = this.options.resumableAbove ?? 8 * 1024 * 1024;
    // resumable uploads need a key or signed fields: an unsigned preset goes up in one request
    if (sig && !(sig.fields && sig.fields.signature)) return false;
    return above > 0 && it.size > above;
  }

  /** @param {UploadItem} it @param {Signature} sig */
  async sendResumable(it, sig, labels) {
    const o = this.options;
    const f = o.fetch ?? globalThis.fetch;
    let stopped = false;
    let xhr = null;
    const handle = { abort: () => ((stopped = true), xhr?.abort()) };
    this.running.set(it.id, handle);
    const mine = () => this.running.get(it.id) === handle && !stopped;
    this.patch(it.id, { status: "uploading" });
    const base = sig.uploadUrl.replace(/\/upload(\?.*)?$/, "/uploads");
    const b64 = (t) => btoa(unescape(encodeURIComponent(String(t))));
    const meta = [`filename ${b64(it.name)}`];
    for (const [k, v] of Object.entries(sig.fields)) if (v != null) meta.push(`${k} ${b64(v)}`);
    const chunk = Math.max(64 * 1024, o.chunkSize ?? 8 * 1024 * 1024);
    const piece = (url, offset) =>
      new Promise((resolve, reject) => {
        xhr = (o.createXhr ?? (() => new XMLHttpRequest()))();
        xhr.open("PATCH", url);
        xhr.setRequestHeader("Tus-Resumable", "1.0.0");
        xhr.setRequestHeader("Upload-Offset", String(offset));
        xhr.setRequestHeader("Content-Type", "application/offset+octet-stream");
        xhr.upload.onprogress = (e) => {
          if (!mine() || !e.lengthComputable) return;
          const loaded = Math.min(it.size, offset + e.loaded);
          this.patch(it.id, { loaded, progress: Math.min(0.99, loaded / it.size) });
        };
        xhr.onload = () => (xhr.status === 204 ? resolve(Number(xhr.getResponseHeader("Upload-Offset"))) : xhr.status === 409 ? resolve(-1) : reject(new UploadError(labels.server(xhr.status), xhr.status)));
        xhr.onerror = () => reject(new UploadError(labels.network, 0));
        xhr.onabort = () => reject(new UploadError("canceled", 0));
        xhr.send(it.file.slice(offset, Math.min(it.size, offset + chunk)));
      });
    const json = async (res) => {
      const text = await res.text();
      try {
        return JSON.parse(text);
      } catch {
        return undefined;
      }
    };
    try {
      const created = await f(base, {
        method: "POST",
        headers: { "Tus-Resumable": "1.0.0", "Upload-Length": String(it.size), "Upload-Metadata": meta.join(",") },
      });
      if (created.status !== 201) {
        const body = await json(created);
        throw new UploadError(body?.error ?? labels.server(created.status), created.status, body);
      }
      const url = new URL(created.headers.get("Location"), base).href;
      let offset = 0;
      let tries = 0;
      while (offset < it.size) {
        if (!mine()) return;
        try {
          const next = await piece(url, offset);
          if (next < 0) {
            const h = await f(url, { method: "HEAD", headers: { "Tus-Resumable": "1.0.0" } });
            offset = Number(h.headers.get("Upload-Offset"));
          } else offset = next;
          tries = 0;
        } catch (e) {
          if (!mine()) return;
          if (e.status || ++tries > 5) throw e;
          await new Promise((r) => setTimeout(r, 500 * 2 ** tries));
          const h = await f(url, { method: "HEAD", headers: { "Tus-Resumable": "1.0.0" } }).catch(() => null);
          if (h && h.ok) offset = Number(h.headers.get("Upload-Offset"));
        }
      }
      if (!mine()) return;
      const form = new FormData();
      form.append("upload", url.split("/").pop());
      const res = await f(sig.uploadUrl, { method: "POST", body: form });
      const body = await json(res);
      if (!mine()) return;
      this.running.delete(it.id);
      if (!res.ok) return this.fail(it.id, new UploadError(body?.error ?? labels.server(res.status), res.status, body));
      this.patch(it.id, { status: "done", progress: 1, loaded: it.size, result: body, error: undefined });
      this.options.onUpload?.(body, /** @type {UploadItem} */ (this.get(it.id)));
      this.pump();
    } catch (e) {
      if (!mine()) return;
      this.fail(it.id, e instanceof UploadError ? e : new UploadError(labels.network, 0));
    }
  }

  /** @param {UploadItem} it @param {Signature} sig */
  send(it, sig, labels) {
    if (this.wantsResumable(it, sig)) return this.sendResumable(it, sig, labels);
    const xhr = (this.options.createXhr ?? (() => new XMLHttpRequest()))();
    this.running.set(it.id, xhr);
    const form = new FormData();
    for (const [k, v] of Object.entries(sig.fields)) if (v != null) form.append(k, String(v)); // fields first, then the file
    form.append("file", it.file, it.name);
    this.patch(it.id, { status: "uploading" });
    const mine = () => this.running.get(it.id) === xhr;
    xhr.open("POST", sig.uploadUrl);
    if (this.options.timeoutMs) xhr.timeout = this.options.timeoutMs;
    xhr.upload.onprogress = (e) => {
      if (!mine() || !e.lengthComputable) return;
      // the multipart body is a bit bigger than the file: scale to the file's size
      const progress = e.total ? Math.min(0.99, e.loaded / e.total) : 0;
      this.patch(it.id, { progress, loaded: Math.round(progress * it.size) });
    };
    xhr.onload = () => {
      if (!mine()) return;
      this.running.delete(it.id);
      let body;
      try {
        body = JSON.parse(xhr.responseText);
      } catch {
        body = undefined;
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        this.patch(it.id, { status: "done", progress: 1, loaded: it.size, result: body, error: undefined });
        this.options.onUpload?.(body, /** @type {UploadItem} */ (this.get(it.id)));
        this.pump();
      } else {
        this.fail(it.id, new UploadError(body?.error ?? labels.server(xhr.status), xhr.status, body));
      }
    };
    xhr.onerror = () => mine() && this.fail(it.id, new UploadError(labels.network, 0));
    xhr.ontimeout = () => mine() && this.fail(it.id, new UploadError(labels.network, 0));
    xhr.onabort = () => {};
    xhr.send(form);
  }

  /** @param {string} id @param {UploadError} err */
  fail(id, err) {
    this.running.delete(id);
    this.patch(id, { status: "error", error: err.message });
    this.options.onError?.(err, /** @type {UploadItem} */ (this.get(id)));
    this.pump();
  }
}
