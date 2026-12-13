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

await imagepp.get(img.id);
await imagepp.list({ folder: "users", recursive: true, tags: ["avatar"], context: { userId: "42" }, sort: "bytes", order: "asc" });
for await (const i of imagepp.all({ folder: "users" })) { /* every match, paged */ }
await imagepp.update(img.id, { tags: ["avatar", "verified"], folder: "users/43" });
await imagepp.bulk({ ids: [a, b], addTags: ["old"], folder: "archive" });

await imagepp.delete(img.id);             // trash (restorable) — { permanent: true } for good
await imagepp.restore(img.id);
await imagepp.replace(img.id, "./new.jpg"); // version 2; imagepp.versions(id), restoreVersion(id, 1)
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

Watermarks (imagepp 0.9+, admin):

```js
// every delivery of an image in products/ (or a sub-folder) gets the logo - the plain URL too
await imagepp.saveWatermark("shop", { image: "brand-logo", gravity: "south_east", opacity: 60, relativeWidth: 0.2 },
                            { folders: ["products"] });       // or { tags: ["shop"] } / { all: true }
await imagepp.watermarks();  await imagepp.getWatermark("shop");  await imagepp.deleteWatermark("shop");
admin.signedUrl(id, { transformation: { noWatermark: true } });  // the clean picture: an admin app's signed URL only
imagepp.url(id, { transformation: { overlay: { text: "© Me", color: "white", shadow: true, gravity: "south" } } });
```

Also: `folders()`, `moveFolder()`, `tags()`, `duplicates()`, `trash()`, `emptyTrash()`, `purgeCache()`,
`cacheStats()`, `presets()` / `savePreset()`, `transforms()` / `saveTransform()`, `me()`, `createApp()`,
`apps()`, `rotateApp()`, `revokeApp()`, `audit()`, `health()`, and `request(method, path, { query, json })`
for anything else. Signatures match the server byte for byte (tested against its own vectors). MIT.
