# @imagepp/node

The [imagepp](https://github.com/Araham7/imagepp) API for Node.js 18.17+ (server side). Plain
JavaScript ES module, uses the built-in `fetch`; only dependency: `@imagepp/js`.

```bash
npm install @imagepp/node
export IMAGEPP_URL="imagepp://ak_x7Hq2…:<secret>@img.example.com?secure=true"   # from POST /api/v1/apps
```

```js
import { Imagepp, ImageppError } from "@imagepp/node";
const imagepp = new Imagepp();   // or new Imagepp({ url }) / new Imagepp({ baseUrl, appId, secret }) / { baseUrl, apiKey }

// upload: a path, an http(s) URL (the server downloads it), a Buffer / Uint8Array / Blob
const img = await imagepp.upload("./me.jpg", {
  folder: "users/42", tags: ["avatar"], context: { userId: "42" },
  access: "public", eager: ["t_avatar"], onDuplicate: "reuse",   // also: id, preset
});

// imagepp 0.19: big videos and sounds in pieces (resumable; a file path is read piece by piece)
let uploadUrl;
const clip = await imagepp.uploadLarge("./holiday.mp4", {
  folder: "videos", chunkSize: 8 * 1024 * 1024,
  onProgress: (sent, total) => console.log(Math.round((sent / total) * 100) + "%"),
  onSession: (u) => (uploadUrl = u),          // keep it: uploadLarge(file, { resumeUrl: uploadUrl }) goes on later
});
await imagepp.prepare(clip.id, ["h_720,f_mp4", { streaming: "hls" }]);   // queue the slow work ahead
await imagepp.mediaJobs();                                               // { backend, waiting, active, failed }
await imagepp.list({ kind: "video" });

// imagepp 0.20: CDN purges and upload mappings
await imagepp.purgeCdn([img.id], { wait: true });               // or purgeCdn("all"); cdn() for the status
await imagepp.saveMapping("old", { origin: "https://old-site.example.com/media/" });
// /img/w_400/@old/products/shoe.jpg is fetched from the old site once, then served by imagepp

// imagepp 0.21: the video jobs themselves, and a token for the Media Library inside your page
// imagepp 0.24: subtitles (WebVTT or SubRip) and chapters
await imagepp.saveSubtitles("clip", "hi", srtText, { lang: "hi", label: "Hindi" });   // the first one is the default
await imagepp.saveChapters("clip", [{ start: 0, title: "Intro" }, { start: "1:30", title: "Demo" }]);
const tracks = await imagepp.tracks("clip");          // [{ id, kind, lang, label, default, cues, url }]
const hi = await imagepp.getTrack("clip", "hi");      // + text (and chapters for a chapters track)
await imagepp.deleteTrack("clip", "hi");
const jobs = await imagepp.mediaJobsList();                     // [{ key, imageId, transformation, state, progress, error, … }]
await imagepp.retryMediaJob(jobs[0].key);                       // a failed one again; cancelMediaJob(key) takes a waiting one out
app.get("/api/imagepp/embed-token", async (req, res) =>         // (your own login check first)
  res.json(await imagepp.embedToken("https://shop.example", { ttl: 1800 })));   // origin must be in EMBED_ORIGINS

await imagepp.get(img.id);
await imagepp.list({ folder: "users", recursive: true, tags: ["avatar"], context: { userId: "42" }, sort: "bytes", order: "asc" });
for await (const i of imagepp.all({ folder: "users" })) { /* every match, paged */ }
await imagepp.update(img.id, { tags: ["avatar", "verified"], folder: "users/43" });
await imagepp.bulk({ ids: [a, b], addTags: ["old"], folder: "archive" });
await imagepp.bulk({ query: { folder: "ugc", tag: ["old"] }, delete: true, dryRun: true });   // imagepp 0.15: by filters, up to 1000

await imagepp.delete(img.id);             // trash (restorable) — { permanent: true } for good
await imagepp.restore(img.id);
await imagepp.replace(img.id, "./new.jpg"); // version 2; imagepp.versions(id), restoreVersion(id, 1)
await imagepp.replace(img.id, "./new.jpg", { ifVersion: 2 });   // imagepp 0.17: 409 if someone saved v3 meanwhile
await imagepp.rename(img.id, "user-42-avatar");
await imagepp.setAccess(img.id, "private");

// local, no request
imagepp.url(img.id, { transformation: { width: 96, height: 96, crop: "thumb", gravity: "face", radius: "max" } });
imagepp.signedUrl(img.id, { transformation: "w_800", expiresIn: 600 });   // needs an app key
const { uploadUrl, fields } = imagepp.signUpload({ folder: "users/42", id: "user-42" });  // give to a browser
```

For the upload widget of `@imagepp/react` there is a ready route, `signUploadHandler()` (Express,
Fastify-style and plain `http` servers):

```js
import { signUploadHandler } from "@imagepp/node";
app.post("/api/imagepp/sign", express.json(), signUploadHandler(imagepp, {
  authorize: (req) => Boolean(req.user),          // false -> 401. Check! Anybody can call this route
  upload: (req, file) => ({ folder: `users/${req.user.id}` }),   // signed: the browser can't change it
  maxBytes: 5 * 1024 * 1024,                       // refuse to sign bigger files
  ttlSeconds: 600,
}));
```

A browser then posts `fields` + `file` to `uploadUrl` (no key in the browser; it can't change any
signed field). Errors are `ImageppError` with `.status` (HTTP, or 0 for network/timeouts) and `.body`.

Editing an image that is already uploaded, from a browser (imagepp 0.17, `<ImageEditor>` in
`@imagepp/react`): the browser asks your sign route with `{ replace: { id, version } }`. Say who may
edit which image; without `replace` every such request is refused (403). The app key needs `upload` +
`write`. The result is the image's next version (same id and URLs); with `version` a save over someone
else's newer version is refused (409).

```js
app.post("/api/imagepp/sign", express.json(), signUploadHandler(imagepp, {
  authorize: (req) => Boolean(req.user),
  upload: (req) => ({ folder: `users/${req.user.id}` }),
  replace: async (req, { id }) => (await db.photo(id))?.ownerId === req.user.id,
}));
imagepp.signReplace(id, { version: 3 });   // the same by hand: { uploadUrl, fields: { id, replace, version, ... } }
```

Dashboard numbers and live events (imagepp 0.15):

```js
await imagepp.system();          // version, features, limits
await imagepp.stats();           // images, bytes, formats, pending, trash, uploads per day
await imagepp.usage(30);         // per day and per key (admin)
await imagepp.renameTag("old", "new");  await imagepp.deleteTag("draft");
await imagepp.validateTransform({ width: 400, crop: "fill" });   // { ok, canonical, errors }
await imagepp.list({ folder: "users", thumb: "w_160,h_160,c_fill" });   // + img.thumbnailUrl (signed when needed)

const stop = new AbortController();
for await (const e of imagepp.events({ types: ["image.uploaded"], signal: stop.signal })) {
  console.log(e.type, e.data.id);   // the same names as webhooks; "resync" if events were missed
}
```

Watermarks (imagepp 0.9+, admin):

```js
// every delivery of an image in products/ (or a sub-folder) gets the logo - the plain URL too
await imagepp.saveWatermark("shop", { image: "brand-logo", gravity: "south_east", opacity: 60, relativeWidth: 0.2 },
                            { folders: ["products"] });       // or { tags: ["shop"] } / { all: true }
await imagepp.watermarks();  await imagepp.getWatermark("shop");  await imagepp.deleteWatermark("shop");
admin.signedUrl(id, { transformation: { noWatermark: true } });  // the clean picture: an admin app's signed URL only
imagepp.url(id, { transformation: { overlay: { text: "© Me", color: "white", shadow: true, gravity: "south" } } });
```

Webhooks (imagepp 0.13+): check that a webhook really comes from your server, then act on it.
Use the **raw** body (parsing and re-serialising JSON changes it):

```js
import express from "express";
import { Imagepp, verifyWebhook, WebhookVerificationError } from "@imagepp/node";

// once (admin): the secret is shown only now
const hook = await imagepp.saveWebhook({ url: "https://api.example.com/hooks/imagepp", events: ["image.uploaded", "moderation.rejected"] });
// hook.secret -> IMAGEPP_WEBHOOK_SECRET

app.post("/hooks/imagepp", express.raw({ type: "application/json" }), (req, res) => {
  let event;
  try {
    event = verifyWebhook(req.body, req.get("Imagepp-Signature"), process.env.IMAGEPP_WEBHOOK_SECRET);
  } catch (e) {
    if (e instanceof WebhookVerificationError) return res.sendStatus(400);
    throw e;
  }
  // event = { id: "evt_…", type: "image.uploaded", created, data: { image: { id, url, … } } }
  // event.id is the same on every retry: ignore ones you have already handled
  res.sendStatus(204);   // any 2xx = delivered; anything else is retried (1 min … 12 h, 8 attempts)
});
```

`verifyWebhook(rawBody, header, secret, { toleranceSec = 300 })` checks `Imagepp-Signature:
t=<unix>,v1=<hex HMAC-SHA256(secret, "t.body")>` in constant time and refuses timestamps further than
`toleranceSec` away (replay protection; `0` turns the time check off); `secret` may be an array while
you rotate. `webhookSignature(body, secret, t)` makes a header (for tests). Endpoints: `webhooks()`,
`getWebhook(id)`, `saveWebhook({ id?, url, events, enabled, description })`, `deleteWebhook(id)`,
`rotateWebhookSecret(id)`, `testWebhook(id)` (a `webhook.ping`), `webhookDeliveries(id)` (every attempt
with status, error, duration), `redeliver(deliveryId)`.

Moderation (imagepp 0.13+, with `MODERATION=manual` or a preset's `moderation: "manual"`): new uploads
are `pending` and not delivered until approved. A moderator app needs the `moderate` permission; its
signed URLs show waiting images:

```js
const queue = await moderator.moderationQueue({ status: "pending", folder: "ugc" });   // oldest first
for (const img of queue.images) moderator.signedUrl(img.id, { transformation: "w_400" });  // review screen
await moderator.approve(id);
await moderator.reject(id, "not a photo");          // hidden at once, resized copies deleted
await moderator.moderate([id1, id2], "approve");    // up to 100
await imagepp.list({ moderation: "rejected" });     // img.moderation = { status, by, at, reason }
```

AI on the server's CPU (imagepp 0.18; the server needs the models, `GET /api/v1/ai` says which):

```js
await imagepp.ai();                                         // { features: { tagging: { available, onUpload }, ... }, missing }
const { image, analysis } = await imagepp.analyze(id);      // tags + text + safety score now, kept with the image
// analysis.tags = [{ tag: "cat", score: 0.99 }, ...], analysis.text.text, analysis.moderation.score
await imagepp.analyze(id, { tasks: ["moderation"], apply: false });   // only report (read permission)
await imagepp.list({ ocr: "grand opening" });               // images by the text in them (AI_OCR=true)
const preview = await imagepp.removeObject(id, { boxes: [[0.4, 0.4, 0.2, 0.2]] });   // { bytes, contentType }
await imagepp.removeObject(id, { mask: "./mask.png", save: true, ifVersion: 3 });     // white = remove -> version 4
const edited = await imagepp.aiEdit(id, [{ improve: 70 }, { backgroundRemoval: true }], { maxSide: 1200 });
await imagepp.replace(id, edited.bytes, { filename: "edited.png", ifVersion: edited.version });  // keep it
imagepp.url(id, { transformation: { width: 600, effects: ["backgroundRemoval"], format: "png" } });  // e_background_removal
imagepp.url(id, { transformation: { width: 800, effects: [{ improve: 50 }] } });                     // e_improve:50
```

With `MODERATION=auto` an upload's answer already says `moderation: { status, by: "ai" }`, and
`img.analysis` holds what was found for the current version.

When the bytes are already stored (and `onDuplicate` is `allow`, the default), the answer lists the oldest
10 copies in `img.duplicateOf` and counts all of them in `img.duplicateCount` (imagepp 0.27.0+, SDK 0.15.1).
Page through the rest with `await imagepp.duplicates(img.id, { limit: 100, offset: 0 })`.

Also: `folders()`, `moveFolder()`, `tags()`, `duplicates()`, `trash()`, `emptyTrash()`, `purgeCache()`,
`cacheStats()`, `presets()` / `savePreset()`, `transforms()` / `saveTransform()`, `me()`, `createApp()`,
`apps()`, `rotateApp()`, `revokeApp()`, `audit()`, `health()`, and `request(method, path, { query, json })`
for anything else. Signatures match the server byte for byte (tested against its own vectors). MIT.
