/**
 * A ready route for browser uploads: the upload widget (@imagepp/react) asks it for permission,
 * it answers with fields signed by your app secret (which never leaves the server).
 *
 *   import express from "express";
 *   import { Imagepp, signUploadHandler } from "@imagepp/node";
 *   const imagepp = new Imagepp();   // IMAGEPP_URL
 *
 *   app.post("/api/imagepp/sign", express.json(), signUploadHandler(imagepp, {
 *     authorize: (req) => Boolean(req.user),                       // only signed-in users
 *     upload: (req) => ({ folder: `users/${req.user.id}`, tags: ["web"] }),   // what they may upload
 *   }));
 *
 * Editing an image that is already uploaded (<ImageEditor> in @imagepp/react, imagepp 0.17): the browser
 * sends { replace: { id, version } }. It is refused (403) unless you say who may edit which image:
 *
 *   signUploadHandler(imagepp, {
 *     authorize: (req) => Boolean(req.user),
 *     replace: async (req, { id }) => (await db.photoOwner(id)) === req.user.id,
 *   })
 *
 * Works with Express, Fastify-style (res.status().json()) and plain Node http servers.
 */

/**
 * @typedef {Object} SignHandlerOptions
 * @property {(req: any) => boolean | Promise<boolean>} [authorize] false -> 401 (do this! anybody may call the route)
 * @property {import("./client.js").UploadOptions | ((req: any, file: FileInfo) => import("./client.js").UploadOptions | Promise<import("./client.js").UploadOptions>)} [upload]
 *   folder, tags, id, access ... for this upload (signed: the browser cannot change them)
 * @property {number} [ttlSeconds] how long the signature is good for, default 600
 * @property {number} [maxBytes] refuse to sign bigger files (the browser says how big)
 * @property {(req: any, target: { id: string, version?: number }) => boolean | Promise<boolean>} [replace]
 *   may this request save a new version of that image? Without it every replace is refused (403)
 */

/** @typedef {{ name?: string, size?: number, type?: string, width?: number, height?: number, replace?: { id: string, version?: number } }} FileInfo */

function send(res, status, body) {
  if (typeof res.status === "function" && typeof res.json === "function") {
    res.status(status).json(body);
    return;
  }
  const text = JSON.stringify(body);
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(text);
}

async function bodyOf(req) {
  if (req.body && typeof req.body === "object") return req.body;
  if (typeof req.body === "string") return JSON.parse(req.body || "{}");
  if (typeof req.on !== "function") return {};
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > 16 * 1024) throw Object.assign(new Error("request too large"), { status: 413 });
    chunks.push(c);
  }
  const text = Buffer.concat(chunks).toString("utf8");
  return text ? JSON.parse(text) : {};
}

/**
 * @param {import("./client.js").Imagepp} imagepp needs an app key (appId + secret)
 * @param {SignHandlerOptions} [options]
 * @returns {(req: any, res: any, next?: (err?: any) => void) => Promise<void>}
 */
export function signUploadHandler(imagepp, options = {}) {
  imagepp.needSecret(); // fail at start-up, not on the first upload
  const ttl = options.ttlSeconds ?? 600;
  return async (req, res, next) => {
    try {
      if (req.method && req.method !== "POST") return send(res, 405, { error: "Use POST" });
      if (options.authorize && !(await options.authorize(req))) return send(res, 401, { error: "Sign in to upload" });
      let file;
      try {
        file = await bodyOf(req);
      } catch (e) {
        return send(res, e.status ?? 400, { error: e.status === 413 ? "Request too large" : "Send JSON: { name, size, type }" });
      }
      if (options.maxBytes && Number(file?.size) > options.maxBytes)
        return send(res, 413, { error: `The file is too big (max ${options.maxBytes} bytes)` });
      if (file?.replace !== undefined && file?.replace !== null) {
        const t = file.replace;
        if (typeof t !== "object" || typeof t.id !== "string") return send(res, 400, { error: "replace: { id, version }" });
        const target = { id: t.id, version: t.version === undefined ? undefined : Number(t.version) };
        if (!options.replace || !(await options.replace(req, target)))
          return send(res, 403, { error: "You may not edit this image" });
        try {
          return send(res, 200, imagepp.signReplace(target.id, { version: target.version }, ttl));
        } catch (e) {
          return send(res, 400, { error: e.message });
        }
      }
      const o = typeof options.upload === "function" ? await options.upload(req, file ?? {}) : (options.upload ?? {});
      send(res, 200, imagepp.signUpload(o ?? {}, ttl));
    } catch (e) {
      if (typeof next === "function") return next(e);
      send(res, 500, { error: "Could not sign the upload" });
    }
  };
}
