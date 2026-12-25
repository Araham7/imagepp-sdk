import { open, readFile } from "node:fs/promises";
import { basename } from "node:path";

import {
  deliveryPath,
  encodePath,
  imageUrl,
  initialsUrl,
  isImageId,
  layer,
  transformation as transformationText,
} from "@imagepp/js";

import { resolveConfig } from "./config.js";
import { uploadSignature, urlToken } from "./sign.js";

/** @typedef {import("@imagepp/js").ImageRecord} ImageRecord */
/** @typedef {import("@imagepp/js").ImageList} ImageList */
/** @typedef {import("@imagepp/js").TransformOptions} TransformOptions */
/** @typedef {import("@imagepp/js").UrlOptions} UrlOptions */
/** @typedef {import("./config.js").ImageppConfig} ImageppConfig */
/** @typedef {import("./config.js").ResolvedConfig} ResolvedConfig */

/** An error answer from imagepp (or a network failure: status 0). */
export class ImageppError extends Error {
  status;
  body;
  /**
   * @param {string} message
   * @param {number} status
   * @param {unknown} [body]
   */
  constructor(message, status, body) {
    super(message);
    this.name = "ImageppError";
    this.status = status;
    this.body = body;
  }
}

/**
 * A file path, an http(s) URL (the server downloads it), or the bytes.
 * @typedef {string | Buffer | Uint8Array | ArrayBuffer | Blob} UploadInput
 */

/**
 * @typedef {Object} UploadOptions
 * @property {string} [id] choose the id (1-64 letters, digits, - _)
 * @property {string} [folder]
 * @property {string[]} [tags]
 * @property {Record<string, string>} [context]
 * @property {"public" | "private"} [access]
 * @property {string} [preset] an upload preset's name
 * @property {(string | TransformOptions)[]} [eager] transformations to render right after upload ("t_avatar", { width: 64 } ...)
 * @property {"allow" | "reject" | "reuse"} [onDuplicate]
 * @property {string} [filename] file name shown back (bytes uploads)
 * @property {boolean} [resumable] imagepp 0.19: send it in pieces (see uploadLarge); for big videos
 */

/**
 * @typedef {UploadOptions & {
 *   chunkSize?: number,
 *   onProgress?: (sent: number, total: number) => void,
 *   onSession?: (uploadUrl: string) => void,
 *   resumeUrl?: string,
 *   retries?: number,
 *   signal?: AbortSignal,
 * }} LargeUploadOptions
 *   chunkSize: bytes per piece (default 8 MiB; the server's UPLOAD_CHUNK_SIZE is the most).
 *   onSession: the upload's URL as soon as it exists; keep it to go on later with resumeUrl (same file).
 *   retries: how often one piece is tried again after a network error (default 5, waiting longer each time).
 */

/**
 * @typedef {Object} SearchQuery
 * @property {string} [folder]
 * @property {boolean} [recursive]
 * @property {string[]} [tags] has all of these
 * @property {string[]} [anyTags] has at least one of these
 * @property {"jpeg" | "png" | "webp" | "mp4" | "mp3" | string} [format]
 * @property {"image" | "video" | "audio"} [kind] imagepp 0.19: only pictures, videos or sounds
 * @property {"public" | "private"} [access]
 * @property {"approved" | "pending" | "rejected"} [moderation] imagepp 0.13
 * @property {Record<string, string>} [context] { userId: "42" } (one key)
 * @property {string} [q] id or file name contains
 * @property {string} [ocr] imagepp 0.18: the text read from the picture contains
 * @property {string} [hash]
 * @property {number} [minWidth]
 * @property {number} [maxWidth]
 * @property {number} [minHeight]
 * @property {number} [maxHeight]
 * @property {number} [minBytes]
 * @property {number} [maxBytes]
 * @property {number} [createdAfter]
 * @property {number} [createdBefore]
 * @property {"created_at" | "updated_at" | "bytes" | "width" | "height" | "id"} [sort]
 * @property {"asc" | "desc"} [order]
 * @property {number} [limit]
 * @property {number} [offset]
 * @property {string} [thumb] imagepp 0.15: a transformation ("w_320,h_320,c_fill"); every image gets a thumbnailUrl (signed when it must be)
 */

/**
 * Filters for bulk changes (imagepp 0.15).
 * @typedef {Object} BulkQuery
 * @property {string} [folder]
 * @property {boolean} [recursive]
 * @property {string[]} [tag] has all of these
 * @property {string[]} [anyTag] has at least one of these
 * @property {string} [format]
 * @property {"public" | "private"} [access]
 * @property {"approved" | "pending" | "rejected"} [moderation]
 * @property {string} [q]
 * @property {string} [ocr] imagepp 0.18
 */

/**
 * @typedef {Object} ImagePatch
 * @property {string} [folder]
 * @property {string[]} [tags]
 * @property {Record<string, string>} [context]
 * @property {"public" | "private"} [access]
 */

/**
 * @typedef {Object} SignedUrlOptions
 *   (also every field of UrlOptions)
 * @property {number} [expiresIn] seconds from now; 0 / undefined = never expires
 */

/**
 * @typedef {Object} SignedUpload
 * @property {string} uploadUrl
 * @property {Record<string, string>} fields post these together with "file" (multipart/form-data)
 * @property {number} expiresAt
 */

/**
 * @typedef {Object} Preset
 * @property {string} [name]
 * @property {string} [folder]
 * @property {string[]} [tags]
 * @property {Record<string, string>} [context]
 * @property {"public" | "private"} [access]
 * @property {string} [transformation]
 * @property {string[]} [eager]
 * @property {"allow" | "reject" | "reuse"} [onDuplicate]
 * @property {("jpeg" | "png" | "webp")[]} [allowedFormats]
 * @property {number} [maxBytes]
 * @property {boolean} [unsigned]
 * @property {"manual" | "none"} [moderation] manual: uploads wait for approval; none: never (imagepp 0.13)
 */

/**
 * @typedef {Object} App
 * @property {string} id
 * @property {string} name
 * @property {("upload" | "read" | "write" | "admin" | "moderate")[]} permissions
 * @property {number} createdAt
 * @property {number} lastUsedAt
 * @property {boolean} active
 * @property {number} [revokedAt]
 * @property {string} [secret] only when created / rotated
 * @property {string} [connectionString]
 */

/**
 * @typedef {Object} Watermark
 * @property {string} name
 * @property {string} layer
 * @property {string[]} folders
 * @property {string[]} tags
 * @property {boolean} all
 * @property {boolean} enabled
 * @property {number} createdAt
 * @property {number} updatedAt
 */

/**
 * @typedef {Object} Webhook
 * @property {string} id wh_...
 * @property {string} url
 * @property {string[]} events ["*"] = every event
 * @property {boolean} enabled
 * @property {string} description
 * @property {number} createdAt
 * @property {number} updatedAt
 * @property {string} [secret] only when created / rotated: whsec_...
 */

/**
 * @typedef {Object} WebhookDelivery
 * @property {number} id
 * @property {string} webhook
 * @property {string} eventId
 * @property {string} type
 * @property {"pending" | "delivered" | "failed"} status
 * @property {number} attempts
 * @property {number} createdAt
 * @property {number} [nextAttemptAt]
 * @property {number} [deliveredAt]
 * @property {number} [lastStatus] HTTP status of the last attempt (0 = no answer)
 * @property {string} [lastError]
 * @property {number} [lastDurationMs]
 * @property {{ at: number, status: number, durationMs: number, error?: string }[]} log
 */

function txText(t) {
  return typeof t === "string" ? t : deliveryPath("x", { transformation: t }).replace(/\/x$/, "");
}

const now = () => Math.floor(Date.now() / 1000);

/**
 * The imagepp API from Node (server side: it holds your app secret).
 *
 *   const imagepp = new Imagepp();                     // reads IMAGEPP_URL
 *   const img = await imagepp.upload("./me.jpg", { folder: "avatars", tags: ["user"] });
 *   imagepp.url(img.id, { transformation: { width: 96, height: 96, crop: "thumb", gravity: "face", radius: "max" } });
 *   imagepp.signedUrl(img.id, { transformation: "w_200", expiresIn: 600 });
 */
async function errorOf(res) {
  const text = await res.text().catch(() => "");
  let data = text;
  try {
    data = text ? JSON.parse(text) : undefined;
  } catch {
    /* not JSON */
  }
  return new ImageppError(data?.error ?? `HTTP ${res.status}`, res.status, data);
}

export class Imagepp {
  config;

  /**
   * @param {ImageppConfig} [config={}]
   */
  constructor(config = {}) {
    this.config = resolveConfig(config);
  }

  get baseUrl() {
    return this.config.baseUrl;
  }

  // ------------------------------------------------------------------ plumbing

  authHeader() {
    const { appId, secret, apiKey } = this.config;
    if (appId && secret) return { Authorization: `Bearer ${appId}:${secret}` };
    if (apiKey) return { Authorization: `Bearer ${apiKey}` };
    return {};
  }

  /**
   * Any API call: imagepp.request("GET", "/api/v1/images", { query: { limit: 5 } })
   * @param {string} method
   * @param {string} path
   * @param {{ query?: Record<string, string | number | boolean | undefined>, json?: unknown, form?: FormData, auth?: boolean,
   *   signal?: AbortSignal, timeoutMs?: number, raw?: boolean }} [o={}] raw: return { bytes, contentType, headers }
   *   (a picture) instead of parsed JSON
   * @returns {Promise<T>}
   */
  async request(method, path, o = {}) {
    const url = new URL(this.config.baseUrl + path);
    for (const [k, v] of Object.entries(o.query ?? {})) if (v !== undefined && v !== "") url.searchParams.set(k, String(v));
    const headers = { Accept: "application/json", ...(o.auth === false ? {} : this.authHeader()) };
    let body;
    if (o.json !== undefined) {
      headers["Content-Type"] = "application/json";
      body = JSON.stringify(o.json);
    } else if (o.form) {
      body = o.form;
    }
    const ctrl = new AbortController();
    const timeoutMs = o.timeoutMs ?? this.config.timeoutMs;
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    const stop = () => ctrl.abort();
    o.signal?.addEventListener("abort", stop, { once: true });
    let res;
    try {
      if (o.signal?.aborted) ctrl.abort();
      res = await this.config.fetch(url, { method, headers, body, signal: ctrl.signal });
    } catch (e) {
      const err = e;
      if (o.signal?.aborted) throw new ImageppError("imagepp: aborted", 0);
      throw new ImageppError(
        err.name === "AbortError" ? `imagepp: timed out after ${timeoutMs} ms` : `imagepp: ${err.message}`,
        0,
      );
    } finally {
      clearTimeout(timer);
      o.signal?.removeEventListener("abort", stop);
    }
    if (res.status === 204) return undefined;
    if (o.raw && res.ok) {
      return { bytes: new Uint8Array(await res.arrayBuffer()), contentType: res.headers.get("content-type") ?? "", headers: res.headers };
    }
    const text = await res.text();
    let data = text;
    try {
      data = text ? JSON.parse(text) : undefined;
    } catch {
      /* not JSON */
    }
    if (!res.ok) {
      const msg = data?.error ?? `HTTP ${res.status}`;
      throw new ImageppError(msg, res.status, data);
    }
    return data;
  }

  async toBlob(input, filename) {
    if (typeof input === "string") {
      const bytes = await readFile(input);
      return { blob: new Blob([new Uint8Array(bytes)]), name: filename ?? basename(input) };
    }
    if (input instanceof Blob) return { blob: input, name: filename ?? (input.name || "upload") };
    const view =
      input instanceof ArrayBuffer ? new Uint8Array(input) : new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
    return { blob: new Blob([new Uint8Array(view)]), name: filename ?? "upload" };
  }

  uploadFields(o) {
    const f = {};
    if (o.id) f.id = o.id;
    if (o.folder !== undefined) f.folder = o.folder;
    if (o.tags?.length) f.tags = o.tags.join(",");
    if (o.context) f.context = JSON.stringify(o.context);
    if (o.access) f.access = o.access;
    if (o.preset) f.preset = o.preset;
    if (o.eager?.length) f.eager = o.eager.map(txText).join("|");
    if (o.onDuplicate) f.onDuplicate = o.onDuplicate;
    return f;
  }

  // ------------------------------------------------------------------ images

  /**
   * Upload a file path, an http(s) URL (the server fetches it) or bytes.
   * @param {UploadInput} input
   * @param {UploadOptions} [o={}]
   * @returns {Promise<ImageRecord>}
   */
  async upload(input, o = {}) {
    if (o.resumable && !(typeof input === "string" && /^https?:\/\//i.test(input))) return this.uploadLarge(input, o);
    const form = new FormData();
    for (const [k, v] of Object.entries(this.uploadFields(o))) form.append(k, v);
    if (typeof input === "string" && /^https?:\/\//i.test(input)) {
      form.append("url", input);
    } else {
      const { blob, name } = await this.toBlob(input, o.filename);
      form.append("file", blob, name);
    }
    return this.request("POST", "/api/v1/upload", { form });
  }

  /**
   * A big video or sound, sent in pieces (imagepp 0.19, tus 1.0 resumable upload): a dropped connection
   * re-sends only the piece that failed, and a crashed program can go on with `resumeUrl`. A file path is
   * read piece by piece (never all in memory). Up to the server's MAX_MEDIA_SIZE (pictures too, up to it).
   *   await imagepp.uploadLarge("./holiday.mp4", { folder: "videos", onProgress: (s, t) => console.log(s / t) })
   * @param {Exclude<UploadInput, string> | string} input a file path, a Blob or bytes (not a URL)
   * @param {LargeUploadOptions} [o={}]
   * @returns {Promise<ImageRecord>}
   */
  async uploadLarge(input, o = {}) {
    if (typeof input === "string" && /^https?:\/\//i.test(input)) throw new TypeError("uploadLarge: a file, not a URL (use upload)");
    let size, name, read, close = async () => {};
    if (typeof input === "string") {
      const fh = await open(input, "r");
      size = (await fh.stat()).size;
      name = o.filename ?? basename(input);
      read = async (offset, n) => {
        const buf = new Uint8Array(n);
        const { bytesRead } = await fh.read(buf, 0, n, offset);
        return buf.subarray(0, bytesRead);
      };
      close = () => fh.close();
    } else {
      const { blob, name: nm } = await this.toBlob(input, o.filename);
      size = blob.size;
      name = nm;
      read = async (offset, n) => new Uint8Array(await blob.slice(offset, offset + n).arrayBuffer());
    }
    try {
      if (size <= 0) throw new ImageppError("uploadLarge: the file is empty", 0);
      let chunk = Math.max(64 * 1024, o.chunkSize ?? 8 * 1024 * 1024);
      const tus = { "Tus-Resumable": "1.0.0" };
      const b64 = (t) => Buffer.from(String(t), "utf8").toString("base64");
      let url = o.resumeUrl;
      if (!url) {
        const res = await this.config.fetch(this.config.baseUrl + "/api/v1/uploads", {
          method: "POST",
          headers: { ...tus, ...this.authHeader(), "Upload-Length": String(size), "Upload-Metadata": "filename " + b64(name) },
          signal: o.signal,
        });
        if (res.status !== 201) throw await errorOf(res);
        url = new URL(res.headers.get("location"), this.config.baseUrl + "/").href;
        o.onSession?.(url);
      }
      const offsetNow = async () => {
        const res = await this.config.fetch(url, { method: "HEAD", headers: tus, signal: o.signal });
        if (!res.ok) throw new ImageppError(res.status === 404 ? "imagepp: the upload expired; start again" : `HTTP ${res.status}`, res.status);
        return Number(res.headers.get("upload-offset"));
      };
      let offset = o.resumeUrl ? await offsetNow() : 0;
      let tries = 0;
      o.onProgress?.(offset, size);
      while (offset < size) {
        const piece = await read(offset, Math.min(chunk, size - offset));
        let res;
        try {
          res = await this.config.fetch(url, {
            method: "PATCH",
            headers: { ...tus, "Upload-Offset": String(offset), "Content-Type": "application/offset+octet-stream" },
            body: piece,
            signal: o.signal,
          });
        } catch (e) {
          if (o.signal?.aborted) throw new ImageppError("imagepp: aborted", 0);
          if (++tries > (o.retries ?? 5)) throw new ImageppError(`imagepp: ${e.message}`, 0);
          await new Promise((r) => setTimeout(r, Math.min(30000, 500 * 2 ** tries)));
          offset = await offsetNow().catch(() => offset);
          continue;
        }
        if (res.status === 204) {
          offset = Number(res.headers.get("upload-offset"));
          tries = 0;
          o.onProgress?.(offset, size);
        } else if (res.status === 409) {
          offset = await offsetNow();  // the server has another offset (a piece arrived twice)
        } else if (res.status === 413 && chunk > 64 * 1024) {
          chunk = Math.max(64 * 1024, Math.floor(chunk / 2));  // the server takes smaller pieces
        } else throw await errorOf(res);
      }
      const form = new FormData();
      form.append("upload", url.split("/").pop());
      for (const [k, v] of Object.entries(this.uploadFields(o))) form.append(k, v);
      return await this.request("POST", "/api/v1/upload", { form, signal: o.signal, timeoutMs: Math.max(this.config.timeoutMs, 600000) });
    } finally {
      await close();
    }
  }

  /**
   * Stop an unfinished resumable upload and free its space on the server.
   * @param {string} uploadUrl what onSession gave
   * @returns {Promise<void>}
   */
  async cancelUpload(uploadUrl) {
    const res = await this.config.fetch(uploadUrl, { method: "DELETE", headers: { "Tus-Resumable": "1.0.0", ...this.authHeader() } });
    if (!res.ok && res.status !== 404) throw await errorOf(res);
  }

  /**
   * Make video results ahead of time (imagepp 0.19): transcodes and HLS / DASH packages go to the
   * server's queue; pictures (posters, waveforms) are made on their first request.
   *   await imagepp.prepare("clip", ["h_720,f_mp4", { streaming: "hls" }])
   * @param {string} id
   * @param {(string | TransformOptions)[]} transformations up to 10
   * @returns {Promise<{ id: string, results: { transformation: string, url: string, status: "queued" | "ready" | "on request" | "failed", error?: string }[] }>}
   */
  prepare(id, transformations) {
    return this.request("POST", `/api/v1/images/${encodeURIComponent(id)}/prepare`, { json: { transformations: transformations.map(txText) } });
  }

  /**
   * CDN mode (imagepp 0.20): provider, purges sent / failed, the last error (admin).
   * @returns {Promise<{ provider: string, tags: boolean, url: string, queued: number, sent: number, failed: number, lastPurgeAt: number, lastError: string }>}
   */
  cdn() {
    return this.request("GET", "/api/v1/cdn");
  }

  /**
   * Purge images at the CDN (imagepp 0.20, admin): purgeCdn(["abc"]) or purgeCdn("all"); wait: send now.
   * @param {string[] | "all"} ids
   * @param {{ wait?: boolean }} [o]
   */
  purgeCdn(ids, o = {}) {
    const body = ids === "all" ? { all: true } : { ids };
    return this.request("POST", "/api/v1/cdn/purge", { json: { ...body, wait: o.wait ?? false } });
  }

  /**
   * Upload mappings (imagepp 0.20): /img/[tx/]@<name>/<path> fetches <origin><path> the first time.
   * @returns {Promise<{ name: string, origin: string, folder: string, access: string, allowPrivate: boolean }[]>}
   */
  async mappings() {
    return (await this.request("GET", "/api/v1/mappings")).mappings;
  }

  /**
   * Create or change an upload mapping (admin).
   * @param {string} name 1-24 a-z 0-9 -
   * @param {{ origin: string, folder?: string, access?: "public" | "private", allowPrivate?: boolean }} m
   */
  saveMapping(name, m) {
    return this.request("PUT", `/api/v1/mappings/${encodeURIComponent(name)}`, { json: m });
  }

  /** Delete an upload mapping (pictures it fetched stay). @param {string} name */
  async deleteMapping(name) {
    await this.request("DELETE", `/api/v1/mappings/${encodeURIComponent(name)}`);
  }

  /**
   * The video job queue (imagepp 0.19): { available, backend: "memory" | "redis", waiting, active, failed }.
   * @returns {Promise<Record<string, unknown>>}
   */
  mediaJobs() {
    return this.request("GET", "/api/v1/media/jobs");
  }

  /**
   * The video jobs themselves (imagepp 0.21): waiting, running ("active") and the last finished ones on this server.
   * @returns {Promise<{ key: string, imageId: string, transformation: string, state: "waiting" | "active" | "done" | "failed", error: string, progress: number, queuedAt: number, startedAt: number, finishedAt: number }[]>}
   */
  async mediaJobsList() {
    return (await this.request("GET", "/api/v1/media/jobs?list=true")).jobs || [];
  }

  /** Run a failed video job again (imagepp 0.21, write). @param {string} key from mediaJobsList() */
  retryMediaJob(key) {
    return this.request("POST", "/api/v1/media/jobs/retry", { json: { key } });
  }

  /** Take a waiting video job out of the queue (imagepp 0.21, write). @param {string} key */
  cancelMediaJob(key) {
    return this.request("POST", "/api/v1/media/jobs/cancel", { json: { key } });
  }

  /**
   * The subtitles and chapters of a video / sound, without their text (imagepp 0.24, read).
   * @param {string} id
   * @returns {Promise<{ id: string, kind: "subtitles" | "captions" | "chapters", lang: string, label: string, default: boolean, cues: number, url: string }[]>}
   */
  async tracks(id) {
    return (await this.request("GET", `/api/v1/images/${encodeURIComponent(id)}/tracks`)).tracks || [];
  }

  /**
   * One track with its WebVTT ("text"); chapters also as "chapters" (imagepp 0.24, read).
   * @param {string} id
   * @param {string} track
   */
  getTrack(id, track) {
    return this.request("GET", `/api/v1/images/${encodeURIComponent(id)}/tracks/${encodeURIComponent(track)}`);
  }

  /**
   * Add or replace subtitles (WebVTT or SubRip text) on a video / sound (imagepp 0.24, write). The first
   * subtitle track becomes the default one; default: true moves the mark.
   *   await ipp.saveSubtitles("clip", "hi", srtText, { lang: "hi", label: "Hindi" })
   * @param {string} id
   * @param {string} track a-z 0-9 _ - (1-32): its name in /img/fl_subtitles:<track>/<id>
   * @param {string} text the file's text (max 512 KB)
   * @param {{ lang?: string, label?: string, kind?: "subtitles" | "captions", default?: boolean }} [o]
   */
  saveSubtitles(id, track, text, o = {}) {
    const body = { kind: o.kind || "subtitles", text };
    if (o.lang !== undefined) body.lang = o.lang;
    if (o.label !== undefined) body.label = o.label;
    if (o.default !== undefined) body.default = !!o.default;
    return this.request("PUT", `/api/v1/images/${encodeURIComponent(id)}/tracks/${encodeURIComponent(track)}`, { json: body });
  }

  /**
   * Set the chapters of a video / sound (imagepp 0.24, write): a list (start in seconds or "1:30", end
   * optional: the next start, the last one at the end of the file) or WebVTT text. One list per file.
   *   await ipp.saveChapters("clip", [{ start: 0, title: "Intro" }, { start: "1:30", title: "Demo" }])
   * @param {string} id
   * @param {{ start: number | string, end?: number | string, title: string }[] | string} chapters
   * @param {{ track?: string }} [o] the track's name (default "chapters")
   */
  saveChapters(id, chapters, o = {}) {
    const body = typeof chapters === "string" ? { kind: "chapters", text: chapters } : { kind: "chapters", chapters };
    return this.request("PUT", `/api/v1/images/${encodeURIComponent(id)}/tracks/${encodeURIComponent(o.track || "chapters")}`, { json: body });
  }

  /** Delete a track (imagepp 0.24, write). @param {string} id @param {string} track */
  async deleteTrack(id, track) {
    await this.request("DELETE", `/api/v1/images/${encodeURIComponent(id)}/tracks/${encodeURIComponent(track)}`);
  }

  /**
   * A token for the Media Library inside your page (imagepp 0.21): your server calls this with its key and
   * gives the token to <MediaLibrary getToken> (or the loader's getToken). The origin must be in the
   * server's EMBED_ORIGINS; the token is a session of ttl seconds (60 to 14400, default 1800) for this key.
   * @param {string} origin your site, e.g. "https://shop.example"
   * @param {{ ttl?: number }} [o]
   * @returns {Promise<{ token: string, expiresAt: number, url: string }>}
   */
  embedToken(origin, o = {}) {
    return this.request("POST", "/api/v1/embed/token", { json: o.ttl ? { origin, ttl: o.ttl } : { origin } });
  }

  /**
   * New version of an image (the old one stays in its history).
   * @param {string} id
   * @param {Exclude<UploadInput, string> | string} input
   * @param {string | { filename?: string, ifVersion?: number }} [filename] or options; ifVersion: only if
   *   that is still the current version (imagepp 0.17, else 409)
   * @returns {Promise<ImageRecord>}
   */
  async replace(id, input, filename) {
    const o = typeof filename === "object" && filename ? filename : { filename };
    const { blob, name } = await this.toBlob(input, o.filename);
    const form = new FormData();
    form.append("file", blob, name);
    return this.request("PUT", `/api/v1/images/${encodeURIComponent(id)}`, {
      form,
      query: { ifVersion: o.ifVersion }, // imagepp 0.17: 409 if someone saved another version in between
    });
  }

  /**
   * @param {string} id
   * @returns {Promise<ImageRecord>}
   */
  get(id) {
    return this.request("GET", `/api/v1/images/${encodeURIComponent(id)}`);
  }

  /**
   * List / search (newest first by default).
   * @param {SearchQuery} [q={}]
   * @returns {Promise<ImageList>}
   */
  list(q = {}) {
    const query = {
      folder: q.folder,
      recursive: q.recursive ? "true" : undefined,
      tag: q.tags?.join(","),
      anyTag: q.anyTags?.join(","),
      format: q.format,
      access: q.access,
      kind: q.kind,
      moderation: q.moderation,
      q: q.q,
      ocr: q.ocr,
      hash: q.hash,
      minWidth: q.minWidth,
      maxWidth: q.maxWidth,
      minHeight: q.minHeight,
      maxHeight: q.maxHeight,
      minBytes: q.minBytes,
      maxBytes: q.maxBytes,
      createdAfter: q.createdAfter,
      createdBefore: q.createdBefore,
      sort: q.sort,
      order: q.order,
      limit: q.limit,
      offset: q.offset,
      thumb: q.thumb,
    };
    const ctx = Object.entries(q.context ?? {});
    if (ctx.length > 1) throw new RangeError("search: one context key at a time");
    if (ctx[0]) query[`context.${ctx[0][0]}`] = ctx[0][1];
    return this.request("GET", "/api/v1/images", { query });
  }

  /**
   * @param {SearchQuery} [q={}]
   * @returns {Promise<ImageList>}
   */
  search(q = {}) {
    return this.list(q);
  }

  /**
   * Every match, page by page: for await (const img of imagepp.all({ folder: "avatars" })) ...
   * @param {SearchQuery} [q={}]
   * @returns {AsyncGenerator<ImageRecord>}
   */
  async *all(q = {}) {
    const limit = 100;
    for (let offset = 0; ; offset += limit) {
      const page = await this.list({ ...q, limit, offset });
      for (const img of page.images) yield img;
      if (page.images.length < limit) return;
    }
  }

  /**
   * @param {string} id
   * @param {ImagePatch} patch
   * @returns {Promise<ImageRecord>}
   */
  update(id, patch) {
    return this.request("PATCH", `/api/v1/images/${encodeURIComponent(id)}`, { json: patch });
  }

  /**
   * Change many images at once: up to 100 by `ids`, or (imagepp 0.15) up to 1000 matching a `query`.
   * `dryRun` only counts; `delete` moves them to the trash.
   * @param {{ ids?: string[], query?: BulkQuery, folder?: string, addTags?: string[], removeTags?: string[],
   *   access?: "public" | "private", delete?: boolean, dryRun?: boolean }} o
   * @returns {Promise<{ updated?: number, deleted?: number, matched?: number, missing?: string[], ids?: string[], dryRun?: boolean }>}
   */
  bulk(o) {
    if (!o || Boolean(o.ids) === Boolean(o.query)) throw new TypeError("bulk: give either ids or query");
    return this.request("POST", "/api/v1/images/bulk", { json: o });
  }

  /**
   * Into the trash (restorable), or for good with { permanent: true }.
   * @param {string} id
   * @param {{ permanent?: boolean }} [o={}]
   * @returns {Promise<void>}
   */
  async delete(id, o = {}) {
    await this.request("DELETE", `/api/v1/images/${encodeURIComponent(id)}`, {
      query: { permanent: o.permanent ? "true" : undefined },
    });
  }

  /**
   * @param {string} id
   * @returns {Promise<ImageRecord>}
   */
  restore(id) {
    return this.request("POST", `/api/v1/images/${encodeURIComponent(id)}/restore`);
  }

  /**
   * @param {{ limit?: number, offset?: number }} [o={}]
   * @returns {Promise<ImageList & { retentionDays: number }>}
   */
  trash(o = {}) {
    return this.request("GET", "/api/v1/trash", { query: o });
  }

  /**
   * @returns {Promise<{ removed: number }>}
   */
  emptyTrash() {
    return this.request("DELETE", "/api/v1/trash");
  }

  /**
   * @param {string} id
   * @returns {Promise<{ id: string, current: number, versions: { version: number, current: boolean, url: string, format: string, width: number, height: number, bytes: number, createdAt: number }[] }>}
   */
  versions(id) {
    return this.request("GET", `/api/v1/images/${encodeURIComponent(id)}/versions`);
  }

  /**
   * @param {string} id
   * @param {number} version
   * @returns {Promise<ImageRecord>}
   */
  restoreVersion(id, version) {
    return this.request("POST", `/api/v1/images/${encodeURIComponent(id)}/versions/${version}/restore`);
  }

  /**
   * @param {string} id
   * @param {number} version
   * @returns {Promise<void>}
   */
  async deleteVersion(id, version) {
    await this.request("DELETE", `/api/v1/images/${encodeURIComponent(id)}/versions/${version}`);
  }

  /**
   * @param {string} id
   * @param {string} newId
   * @returns {Promise<ImageRecord>}
   */
  rename(id, newId) {
    return this.request("POST", `/api/v1/images/${encodeURIComponent(id)}/rename`, { json: { id: newId } });
  }

  /**
   * @param {string} id
   * @param {"public" | "private"} access
   * @returns {Promise<ImageRecord>}
   */
  setAccess(id, access) {
    return this.request("POST", `/api/v1/images/${encodeURIComponent(id)}/access`, { json: { access } });
  }

  /**
   * Other images with the same bytes. imagepp pages them (limit 100 by default, 500 at most); an upload's
   * duplicateCount says how many there are in all.
   * @param {string} id
   * @param {{ limit?: number, offset?: number }} [o]
   * @returns {Promise<ImageRecord[]>}
   */
  async duplicates(id, o = {}) {
    const r = await this.request("GET", `/api/v1/images/${encodeURIComponent(id)}/duplicates`, {
      query: { limit: o.limit, offset: o.offset },
    });
    return r.duplicates;
  }

  /**
   * @param {string} [prefix]
   * @returns {Promise<{ topLevelImages: number, folders: { path: string, images: number, total: number }[] }>}
   */
  folders(prefix) {
    return this.request("GET", "/api/v1/folders", { query: { prefix } });
  }

  /**
   * @param {string} from
   * @param {string} to
   * @returns {Promise<{ from: string, to: string, moved: number }>}
   */
  moveFolder(from, to) {
    return this.request("POST", "/api/v1/folders/move", { json: { from, to } });
  }

  /**
   * @returns {Promise<{ tag: string, images: number }[]>}
   */
  async tags() {
    return (await this.request("GET", "/api/v1/tags")).tags;
  }
  /**
   * Rename a tag on every image (merges into `to` if it exists). imagepp 0.15
   * @param {string} from
   * @param {string} to
   * @returns {Promise<{ from: string, to: string, changed: number }>}
   */
  renameTag(from, to) {
    return this.request("POST", "/api/v1/tags/rename", { json: { from, to } });
  }
  /**
   * Remove a tag from every image. imagepp 0.15
   * @param {string} tag
   * @returns {Promise<{ tag: string, changed: number }>}
   */
  deleteTag(tag) {
    return this.request("DELETE", `/api/v1/tags/${encodeURIComponent(tag)}`);
  }

  // ------------------------------------------------------------------ cache

  /**
   * One image's cached transformations, or (admin) the whole cache.
   * @param {string} [id]
   * @returns {Promise<{ removed: number }>}
   */
  purgeCache(id) {
    return this.request("DELETE", id ? `/api/v1/images/${encodeURIComponent(id)}/cache` : "/api/v1/cache");
  }

  /**
   * @returns {Promise<Record<string, number | boolean>>}
   */
  cacheStats() {
    return this.request("GET", "/api/v1/cache/stats");
  }

  // ------------------------------------------------------------------ presets + named transformations (admin)

  /**
   * @returns {Promise<Preset[]>}
   */
  async presets() {
    return (await this.request("GET", "/api/v1/presets")).presets;
  }
  /**
   * @param {string} name
   * @returns {Promise<Preset>}
   */
  getPreset(name) {
    return this.request("GET", `/api/v1/presets/${encodeURIComponent(name)}`);
  }
  /**
   * @param {string} name
   * @param {Preset} p
   * @returns {Promise<Preset>}
   */
  savePreset(name, p) {
    const { name: _ignored, ...settings } = p;
    return this.request("PUT", `/api/v1/presets/${encodeURIComponent(name)}`, { json: settings });
  }
  /**
   * @param {string} name
   * @returns {Promise<void>}
   */
  async deletePreset(name) {
    await this.request("DELETE", `/api/v1/presets/${encodeURIComponent(name)}`);
  }

  /**
   * @returns {Promise<{ name: string, transformation: string, allowUnsigned: boolean }[]>}
   */
  async transforms() {
    return (await this.request("GET", "/api/v1/transforms")).transforms;
  }
  /**
   * @param {string} name
   * @param {string | TransformOptions} t
   * @param {{ allowUnsigned?: boolean }} [o={}]
   * @returns {Promise<{ name: string, transformation: string, allowUnsigned: boolean }>}
   */
  saveTransform(name, t, o = {}) {
    return this.request("PUT", `/api/v1/transforms/${encodeURIComponent(name)}`, {
      json: { transformation: txText(t), allowUnsigned: o.allowUnsigned ?? true },
    });
  }
  /**
   * @param {string} name
   * @returns {Promise<void>}
   */
  async deleteTransform(name) {
    await this.request("DELETE", `/api/v1/transforms/${encodeURIComponent(name)}`);
  }

  // ------------------------------------------------------------------ automatic watermarks (imagepp 0.9)

  /**
   * @returns {Promise<Watermark[]>}
   */
  async watermarks() {
    return (await this.request("GET", "/api/v1/watermarks")).watermarks;
  }
  /**
   * @param {string} name
   * @returns {Promise<Watermark>}
   */
  getWatermark(name) {
    return this.request("GET", `/api/v1/watermarks/${encodeURIComponent(name)}`);
  }
  /**
   * Save an automatic watermark (admin): every delivery of a matching image gets it.
   *   imagepp.saveWatermark("shop", { image: "brand-logo", gravity: "south_east", opacity: 60, relativeWidth: 0.2 },
   *                         { folders: ["products"] });
   * @param {string} name
   * @param {string | import("@imagepp/js").Overlay} layerOrText a layer component ("l_logo,g_south_east") or overlay options
   * @param {{ folders?: string[], tags?: string[], all?: boolean, enabled?: boolean }} rules
   * @returns {Promise<Watermark>}
   */
  saveWatermark(name, layerOrText, rules = {}) {
    const text = typeof layerOrText === "string" ? layerOrText : layer(layerOrText);
    return this.request("PUT", `/api/v1/watermarks/${encodeURIComponent(name)}`, { json: { layer: text, ...rules } });
  }
  /**
   * @param {string} name
   * @returns {Promise<void>}
   */
  async deleteWatermark(name) {
    await this.request("DELETE", `/api/v1/watermarks/${encodeURIComponent(name)}`);
  }

  // ------------------------------------------------------------------ webhooks (admin, imagepp 0.13)

  /**
   * @returns {Promise<Webhook[]>}
   */
  async webhooks() {
    return (await this.request("GET", "/api/v1/webhooks")).webhooks;
  }
  /**
   * @param {string} id
   * @returns {Promise<Webhook>}
   */
  getWebhook(id) {
    return this.request("GET", `/api/v1/webhooks/${encodeURIComponent(id)}`);
  }
  /**
   * Create an endpoint (no id) or change one (with id). A new endpoint comes back with its secret,
   * shown only this once.
   *   const hook = await imagepp.saveWebhook({ url: "https://example.com/hooks/imagepp", events: ["image.uploaded"] });
   *   hook.secret  // whsec_...  -> verifyWebhook(rawBody, header, hook.secret)
   * @param {{ id?: string, url?: string, events?: (import("./webhook.js").WebhookEventType | "*")[], enabled?: boolean, description?: string }} w
   * @returns {Promise<Webhook>}
   */
  saveWebhook(w) {
    const { id, ...body } = w;
    if (id) return this.request("PATCH", `/api/v1/webhooks/${encodeURIComponent(id)}`, { json: body });
    if (!body.url) throw new RangeError("saveWebhook: url is required for a new endpoint");
    return this.request("POST", "/api/v1/webhooks", { json: body });
  }
  /**
   * @param {string} id
   * @returns {Promise<void>}
   */
  async deleteWebhook(id) {
    await this.request("DELETE", `/api/v1/webhooks/${encodeURIComponent(id)}`);
  }
  /**
   * A new secret; the old one stops working at once.
   * @param {string} id
   * @returns {Promise<Webhook>}
   */
  rotateWebhookSecret(id) {
    return this.request("POST", `/api/v1/webhooks/${encodeURIComponent(id)}/rotate`);
  }
  /**
   * Send a "webhook.ping" event to this endpoint.
   * @param {string} id
   * @returns {Promise<{ webhook: string, eventId: string, type: "webhook.ping", status: "queued" }>}
   */
  testWebhook(id) {
    return this.request("POST", `/api/v1/webhooks/${encodeURIComponent(id)}/test`);
  }
  /**
   * The delivery log of one endpoint, newest first, each with its attempts.
   * @param {string} id
   * @param {{ limit?: number, offset?: number }} [o={}]
   * @returns {Promise<{ total: number, count: number, deliveries: WebhookDelivery[] }>}
   */
  webhookDeliveries(id, o = {}) {
    return this.request("GET", `/api/v1/webhooks/${encodeURIComponent(id)}/deliveries`, { query: o });
  }
  /**
   * Send a delivery again now (with a fresh set of retries).
   * @param {number} deliveryId
   * @returns {Promise<WebhookDelivery>}
   */
  redeliver(deliveryId) {
    return this.request("POST", `/api/v1/webhooks/deliveries/${encodeURIComponent(String(deliveryId))}/redeliver`);
  }

  // ------------------------------------------------------------------ moderation (imagepp 0.13)

  /**
   * Images waiting for a decision (or approved / rejected ones), oldest first.
   * @param {{ status?: "pending" | "approved" | "rejected", folder?: string, limit?: number, offset?: number }} [o={}]
   * @returns {Promise<ImageList & { status: string }>}
   */
  moderationQueue(o = {}) {
    return this.request("GET", "/api/v1/moderation", { query: o });
  }
  /**
   * @param {string} id
   * @returns {Promise<ImageRecord>}
   */
  approve(id) {
    return this.request("POST", `/api/v1/images/${encodeURIComponent(id)}/approve`);
  }
  /**
   * Hide an image (its resized copies are deleted at once).
   * @param {string} id
   * @param {string} [reason]
   * @returns {Promise<ImageRecord>}
   */
  reject(id, reason) {
    return this.request("POST", `/api/v1/images/${encodeURIComponent(id)}/reject`, { json: reason ? { reason } : {} });
  }
  /**
   * @param {string[]} ids 1-100
   * @param {"approve" | "reject"} action
   * @param {string} [reason]
   * @returns {Promise<{ status: string, updated: number, ids: string[], missing: string[] }>}
   */
  moderate(ids, action, reason) {
    return this.request("POST", "/api/v1/moderation/bulk", { json: { ids, action, ...(reason ? { reason } : {}) } });
  }

  // ------------------------------------------------------------------ apps, audit, health

  /**
   * @returns {Promise<{ id: string, name: string, root: boolean, permissions: string[] }>}
   */
  me() {
    return this.request("GET", "/api/v1/apps/me");
  }
  /**
   * @param {string} name
   * @param {App["permissions"]} permissions
   * @returns {Promise<App>}
   */
  createApp(name, permissions) {
    return this.request("POST", "/api/v1/apps", { json: { name, permissions } });
  }
  /**
   * @returns {Promise<App[]>}
   */
  async apps() {
    return (await this.request("GET", "/api/v1/apps")).apps;
  }
  /**
   * @param {string} id
   * @param {{ name?: string, permissions?: App["permissions"] }} o
   * @returns {Promise<App>}
   */
  updateApp(id, o) {
    return this.request("PATCH", `/api/v1/apps/${encodeURIComponent(id)}`, { json: o });
  }
  /**
   * @param {string} id
   * @returns {Promise<App>}
   */
  rotateApp(id) {
    return this.request("POST", `/api/v1/apps/${encodeURIComponent(id)}/rotate`);
  }
  /**
   * @param {string} id
   * @returns {Promise<App>}
   */
  revokeApp(id) {
    return this.request("DELETE", `/api/v1/apps/${encodeURIComponent(id)}`);
  }
  /**
   * @param {{ limit?: number, offset?: number, action?: string, actor?: string }} [o={}]
   * @returns {Promise<{ total: number, entries: { id: number, at: number, actor: string, action: string, target: string, ip: string, detail?: unknown }[] }>}
   */
  audit(o = {}) {
    return this.request("GET", "/api/v1/audit", { query: o });
  }

  // ------------------------------------------------------------------ server, numbers, live events (imagepp 0.15)

  /**
   * What the server can do: version, features, limits, moderation mode. No secrets.
   * @returns {Promise<Record<string, any>>}
   */
  system() {
    return this.request("GET", "/api/v1/system");
  }
  /**
   * Library numbers: images, bytes, by format, pending, trash, versions, uploads per day (30 days), cache.
   * @returns {Promise<Record<string, any>>}
   */
  stats() {
    return this.request("GET", "/api/v1/stats");
  }
  /**
   * API calls, uploads, deliveries, renders and bytes served per day and per key (admin).
   * @param {number} [days=30] 1-366
   * @returns {Promise<{ days: number, from: string, to: string, total: Record<string, number>, perDay: Record<string, any>[], perActor: Record<string, any>[] }>}
   */
  usage(days = 30) {
    return this.request("GET", "/api/v1/stats/usage", { query: { days } });
  }
  /**
   * Is a transformation valid? Nothing is rendered.
   * @param {string | TransformOptions} t
   * @returns {Promise<{ ok: boolean, transformation: string, canonical?: string, errors: { message: string }[] }>}
   */
  validateTransform(t) {
    const transformation = typeof t === "string" ? t : transformationText(t);
    return this.request("POST", "/api/v1/transforms/validate", { json: { transformation } });
  }
  /**
   * New events once: those after `after` (waits up to `wait` seconds for the first one).
   * @param {{ after?: number, wait?: number, signal?: AbortSignal }} [o={}]
   * @returns {Promise<{ events: { id: number, type: string, data: Record<string, any>, at: number }[], lastId: number, resync: boolean }>}
   */
  pollEvents(o = {}) {
    return this.request("GET", "/api/v1/events", {
      query: { format: "json", after: o.after, wait: o.wait ?? 25 },
      signal: o.signal,
      timeoutMs: ((o.wait ?? 25) + 15) * 1000,
    });
  }
  /**
   * Live events, forever (or until `signal` aborts): the same names as webhooks
   * (image.uploaded, moderation.pending, webhook.failed, ...). Starts from now unless `after` is given.
   *
   *   for await (const e of imagepp.events()) console.log(e.type, e.data.id);
   *
   * @param {{ after?: number, types?: string[], signal?: AbortSignal }} [o={}]
   * @returns {AsyncGenerator<{ id: number, type: string, data: Record<string, any>, at: number }>}
   */
  async *events(o = {}) {
    let after = o.after ?? (await this.pollEvents({ wait: 0, signal: o.signal })).lastId;
    let pause = 1000;
    while (!o.signal?.aborted) {
      let r;
      try {
        r = await this.pollEvents({ after, wait: 25, signal: o.signal });
        pause = 1000;
      } catch (e) {
        if (o.signal?.aborted) return;
        if (e instanceof ImageppError && (e.status === 401 || e.status === 403 || e.status === 400)) throw e;
        await new Promise((res) => setTimeout(res, pause)); // network or 503: back off, up to 30 s
        pause = Math.min(pause * 2, 30000);
        continue;
      }
      if (r.resync) yield { id: r.lastId, type: "resync", data: {}, at: Math.floor(Date.now() / 1000) };
      for (const e of r.events) if (!o.types || o.types.includes(e.type)) yield e;
      after = r.lastId;
    }
  }
  // ------------------------------------------------------------------ AI (imagepp 0.18, on the server's CPU)

  /**
   * Which AI features the server has (their model is there), what is switched on, what is missing.
   * @returns {Promise<{ built: boolean, modelsDir: string, missing: string[], queued: number, features: Record<string, any> }>}
   */
  ai() {
    return this.request("GET", "/api/v1/ai");
  }
  /**
   * Tags, the text in the picture and/or the moderation score, now.
   * @param {string} id
   * @param {{ tasks?: ("tags" | "ocr" | "moderation")[], apply?: boolean }} [o={}] tasks: default all the server has;
   *   apply (default true): keep the result with the image and add the tags (moderation is only reported)
   * @returns {Promise<{ image: ImageRecord, analysis: import("@imagepp/js").Analysis }>}
   */
  analyze(id, o = {}) {
    const json = {};
    if (o.tasks) json.tasks = o.tasks;
    if (o.apply === false) json.apply = false;
    return this.request("POST", `/api/v1/images/${encodeURIComponent(id)}/analyze`, { json, timeoutMs: Math.max(this.config.timeoutMs, 120000) });
  }
  /**
   * Paint out part of a still image: boxes ([left, top, width, height], fractions 0..1) or a mask image
   * (white = remove). save: true makes it the next version (ifVersion: only if that is still current);
   * otherwise you get the picture back and nothing is kept.
   * @param {string} id
   * @param {{ boxes?: [number, number, number, number][], mask?: Exclude<UploadInput, string> | string, save?: boolean, ifVersion?: number }} o
   * @returns {Promise<ImageRecord | { bytes: Uint8Array, contentType: string }>}
   */
  async removeObject(id, o) {
    if (!o || Boolean(o.boxes) === Boolean(o.mask)) throw new TypeError("removeObject: give either boxes or mask");
    const path = `/api/v1/images/${encodeURIComponent(id)}/remove-object`;
    const timeoutMs = Math.max(this.config.timeoutMs, 120000);
    const query = { save: o.save ? "true" : undefined, ifVersion: o.ifVersion };
    if (o.mask) {
      const { blob, name } = await this.toBlob(o.mask, "mask.png");
      const form = new FormData();
      form.append("mask", blob, name);
      return this.request("POST", path, { form, query, raw: !o.save, timeoutMs });
    }
    return this.request("POST", path, { json: { boxes: o.boxes }, query, raw: !o.save, timeoutMs });
  }
  /**
   * The AI steps in order on the current version (what the dashboard editor does); returns the picture,
   * nothing is kept. Save it yourself with replace(id, bytes, { ifVersion }).
   *   await imagepp.aiEdit(id, [{ improve: 70 }, { backgroundRemoval: true }, { removeObject: { boxes: [[0.4, 0.4, 0.2, 0.2]] } }])
   * A removeObject mask may be bytes / a file path / a Blob: it is sent as a data: URL.
   * @param {string} id
   * @param {({ improve: number } | { backgroundRemoval: true } | { removeObject: { boxes?: number[][], mask?: Exclude<UploadInput, string> | string } })[]} steps
   * @param {{ maxSide?: number }} [o={}] maxSide: a smaller preview (64..8000)
   * @returns {Promise<{ bytes: Uint8Array, contentType: string, version: number }>}
   */
  async aiEdit(id, steps, o = {}) {
    if (!Array.isArray(steps) || !steps.length) throw new TypeError("aiEdit: a list of steps");
    const out = [];
    for (const s of steps) {
      if (s.removeObject?.mask !== undefined && typeof s.removeObject.mask !== "string") {
        const { blob } = await this.toBlob(s.removeObject.mask);
        const b64 = Buffer.from(await blob.arrayBuffer()).toString("base64");
        out.push({ removeObject: { mask: "data:image/png;base64," + b64 } });
      } else if (typeof s.removeObject?.mask === "string" && !s.removeObject.mask.startsWith("data:")) {
        const b64 = (await readFile(s.removeObject.mask)).toString("base64");
        out.push({ removeObject: { mask: "data:image/png;base64," + b64 } });
      } else out.push(s);
    }
    const json = { steps: out };
    if (o.maxSide) json.maxSide = o.maxSide;
    const r = await this.request("POST", `/api/v1/images/${encodeURIComponent(id)}/ai-edit`, {
      json,
      raw: true,
      timeoutMs: Math.max(this.config.timeoutMs, 120000),
    });
    return { bytes: r.bytes, contentType: r.contentType, version: Number(r.headers.get("x-image-version") || 0) };
  }

  /**
   * @returns {Promise<Record<string, unknown>>}
   */
  health() {
    return this.request("GET", "/health", { auth: false });
  }

  // ------------------------------------------------------------------ URLs + signing (local, no request)

  /**
   * @param {string} id
   * @param {UrlOptions} [o={}]
   * @returns {string}
   */
  url(id, o = {}) {
    return imageUrl(this.config.baseUrl, id, o);
  }

  /**
   * @param {string} name
   * @param {string | TransformOptions} [t]
   * @returns {string}
   */
  initialsUrl(name, t) {
    return initialsUrl(this.config.baseUrl, name, t);
  }

  needSecret() {
    const { appId, secret } = this.config;
    if (!appId || !secret) throw new ImageppError("Signing needs an app key (appId + secret): create one with createApp()", 0);
    return { appId, secret };
  }

  /**
   * Signed (optionally expiring) URL, computed here with your app secret.
   * @param {string} id
   * @param {SignedUrlOptions} [o={}]
   * @returns {string}
   */
  signedUrl(id, o = {}) {
    const { appId, secret } = this.needSecret();
    const rest = deliveryPath(id, o);
    const expires = o.expiresIn ? now() + Math.floor(o.expiresIn) : 0;
    return `${this.config.baseUrl}/img/${urlToken(appId, secret, rest, expires)}/${encodePath(rest)}`;
  }

  /**
   * Fields for a browser to upload straight to imagepp (your secret stays here).
   * Everything you pass is signed: the browser can't change the id, folder, ... Send them with "file".
   * @param {Omit<UploadOptions, "filename">} [o={}]
   * @param {*} [ttlSeconds=3600]
   * @returns {SignedUpload}
   */
  signUpload(o = {}, ttlSeconds = 3600) {
    if (o.replace) throw new TypeError("signUpload: use signReplace(id, { version }) to sign a new version");
    const { appId, secret } = this.needSecret();
    const fields = { ...this.uploadFields(o), timestamp: String(now()) };
    fields.signature = uploadSignature(secret, fields);
    fields.key = appId;
    return { uploadUrl: `${this.config.baseUrl}/api/v1/upload`, fields, expiresAt: now() + ttlSeconds };
  }

  /**
   * Fields for a browser to save an edit of an image that is already uploaded, as its new version
   * (imagepp 0.17; the app needs "upload" and "write"). The id, folder, tags and access stay.
   * With `version` (the version the user opened) the save is refused (409) when someone saved another
   * version in between, instead of quietly overwriting their work.
   * Decide on your server who may edit which image: the browser can only save the image you sign.
   * @param {string} id
   * @param {{ version?: number }} [o={}]
   * @param {number} [ttlSeconds=600]
   * @returns {SignedUpload}
   */
  signReplace(id, o = {}, ttlSeconds = 600) {
    if (!isImageId(id)) throw new RangeError(`signReplace: "${id}" is not an image id`);
    if (o.version !== undefined && (!Number.isInteger(o.version) || o.version < 1))
      throw new RangeError("signReplace: version must be 1 or more");
    const { appId, secret } = this.needSecret();
    const fields = { id, replace: "true", timestamp: String(now()) };
    if (o.version !== undefined) fields.version = String(o.version);
    fields.signature = uploadSignature(secret, fields);
    fields.key = appId;
    return { uploadUrl: `${this.config.baseUrl}/api/v1/upload`, fields, expiresAt: now() + ttlSeconds };
  }
}
