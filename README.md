# imagepp-sdk

[![CI](https://github.com/Araham7/imagepp-sdk/actions/workflows/ci.yml/badge.svg)](https://github.com/Araham7/imagepp-sdk/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

Client libraries for [**imagepp**](https://github.com/Araham7/imagepp), the self-hosted image service
(uploads, on-the-fly transformations, avatars, signed URLs). Plain JavaScript (ES modules, no build
step) plus a C++ client for [Express++](https://github.com/Araham7/expresspp) servers.

| Package | Where it runs | What it does |
|---------|---------------|--------------|
| [`@imagepp/js`](packages/js) | browser + Node | build image URLs: transformations, srcset, initials avatars (no secrets), and a [Next.js `next/image` loader](packages/js#nextjs-nextimage-sdk-016) |
| [`@imagepp/node`](packages/node) | your backend | the whole API: upload, search, organize, trash, versions, signed URLs, signed browser uploads |
| [`@imagepp/react`](packages/react) | your frontend | `<Image>` (srcset, AVIF/WebP, lazy, blurred placeholder), `<Avatar>` (face crop, initials fallback), and `<UploadWidget>` / `<AvatarUploader>` (drag-drop, paste, camera, crop, edit: mark / blur / pixelate / remove, progress, cancel, retry) |
| [`@imagepp/cli`](packages/cli) | your terminal | `imagepp upload ./photos --folder avatars`, search, move, `imagepp backup ./dir` |
| [`imagepp-client`](cpp) | Express++ / Drogon / C++ | the API from C++, `co_await` or blocking, on [axiospp](https://github.com/Araham7/axiospp) |

**Versions:** every package is 0.16.0 (C++ client 0.8.1) and works with imagepp server 0.24.0 or newer
(`duplicateCount` needs 0.27.0+); 0.16.0 adds the Next.js loader; 0.15.0 matches imagepp 0.24.0 and 0.14.0 matches imagepp 0.22.0 (timeline pictures). The per-release list is in [CHANGELOG.md](CHANGELOG.md).

## How the pieces fit

```mermaid
sequenceDiagram
    participant B as Browser<br/>(@imagepp/react)
    participant A as Your backend<br/>(@imagepp/node, secret stays here)
    participant S as imagepp server

    Note over B,S: Show an image (no key needed)
    B->>S: GET /img/w_96,c_thumb,g_face,r_max/{id}
    S-->>B: transformed image (cached)

    Note over B,S: Upload straight from the browser
    B->>A: "may I upload?"
    A->>A: imagepp.signUpload({ folder })
    A-->>B: uploadUrl + signed fields
    B->>S: POST /api/v1/upload (file + signed fields)
    S-->>B: { id, url, placeholder, ... }

    Note over A,S: Manage images from the backend
    A->>S: imagepp.list() / delete() / update() → /api/v1/...
    S-->>A: JSON
    A->>A: imagepp.signedUrl(id) (private images, local)
```

## Connect

One environment variable, like `CLOUDINARY_URL`. Create an app on your server (admin key):

```bash
curl -H "Authorization: Bearer $API_KEY" -H 'Content-Type: application/json' \
     -d '{"name":"website","permissions":["upload","read","write"]}' https://img.example.com/api/v1/apps
# → { "connectionString": "imagepp://ak_x7Hq2…:<secret>@img.example.com?secure=true", … }
export IMAGEPP_URL="imagepp://ak_x7Hq2…:<secret>@img.example.com?secure=true"
```

(`imagepp://root:<API_KEY>@host` also works, but only app keys can sign URLs and uploads.)

## 30-second tour

```js
import { Imagepp } from "@imagepp/node";
const imagepp = new Imagepp();                                   // reads IMAGEPP_URL

const img = await imagepp.upload("./me.jpg", { folder: "users/42", tags: ["avatar"] });
imagepp.url(img.id, { transformation: { width: 96, height: 96, crop: "thumb", gravity: "face", radius: "max", format: "auto" } });
imagepp.signedUrl(img.id, { transformation: "w_800", expiresIn: 600 });   // private images
imagepp.url(img.id, { transformation: { width: 800, overlay: { image: "brand-logo", gravity: "south_east", opacity: 60 } } });  // watermark
imagepp.url(gif.id, { transformation: { width: 240, format: "auto" } });  // animated GIF stays animated (WebP / GIF)
imagepp.url(pdf.id, { transformation: { page: 2, density: 150, format: "jpg" } });  // a PDF page (ALLOW_PDF=true)
await imagepp.saveWatermark("shop", { text: "© My Shop", color: "white", shadow: true, gravity: "south_east" }, { folders: ["products"] });
const forBrowser = imagepp.signUpload({ folder: "users/42" });             // send to the browser
// imagepp 0.18, AI on the server's CPU: tags + text + safety score, search by text, cut-outs, object removal
const { analysis } = await imagepp.analyze(img.id);                       // analysis.tags, .text, .moderation
await imagepp.list({ ocr: "grand opening" });
imagepp.url(img.id, { transformation: { width: 600, effects: ["backgroundRemoval"], format: "png" } });
await imagepp.removeObject(img.id, { boxes: [[0.4, 0.4, 0.2, 0.2]], save: true });
// imagepp 0.19, videos and sounds: big files in pieces (resumable), transcodes, posters, HLS
const clip = await imagepp.uploadLarge("./holiday.mp4", { folder: "videos", onProgress: (s, t) => console.log(s / t) });
imagepp.url(clip.id, { transformation: { height: 720, duration: 30, format: "mp4" } });
imagepp.url(clip.id, { transformation: { width: 640, startOffset: 2, format: "jpg" } });   // a poster
imagepp.url(clip.id, { transformation: { streaming: "hls" } });                            // adaptive stream
await imagepp.prepare(clip.id, ["h_720,f_mp4", { streaming: "hls" }]);                      // make them ahead
```

```jsx
import { ImageppProvider, Avatar, Image, UploadWidget } from "@imagepp/react";

<ImageppProvider baseUrl="https://img.example.com">
  <Avatar id={user.avatarId} name={user.name} size={48} />
  <Image id={post.imageId} width={800} height={450} widths={[400, 800, 1200]} sizes="100vw" placeholder={post.placeholder} />
  <UploadWidget signUrl="/api/imagepp/sign" crop maxBytes="5mb" onUpload={(img) => save(img.id)} />
  <Video id={clip.id} width={640} height={360} formats={["webm", "mp4"]} />
  <Audio id={song.id} waveform />
</ImageppProvider>
```

```cpp
auto ip = imagepp::Client::fromEnv();
auto img = co_await ip.upload("/tmp/avatar.jpg", {.folder = "avatars"});
```

## Signatures

Signed URLs and uploads are HMAC-SHA256 with the app secret. Every SDK must produce exactly the
server's bytes, so [`test-vectors/signing.json`](test-vectors/signing.json) is generated by the
server's own code ([`tools/gen-vectors.cc`](tools/gen-vectors.cc)) and every package tests against it.
Webhook signatures (imagepp 0.13+) the same way: [`test-vectors/webhooks.json`](test-vectors/webhooks.json)
from [`tools/gen-webhook-vectors.cc`](tools/gen-webhook-vectors.cc), checked by `verifyWebhook`'s tests.

## Develop

```bash
npm install
npm test                                  # all JS packages (unit tests)
IMAGEPP_BIN=../imagepp/build/imagepp IMAGEPP_FIXTURES=../imagepp/tests/fixtures npm test   # + a real server
IMAGEPP_MODELS=../imagepp/models ...      # + the AI tests (models: imagepp's tools/fetch-models.sh)
cmake -S cpp -B cpp/build && cmake --build cpp/build && ./cpp/build/imagepp_client_tests
```

CI runs the JS tests on Node 18, 20 and 22, and then everything against a freshly built imagepp
server. See [CONTRIBUTING.md](CONTRIBUTING.md). Releases: [CHANGELOG.md](CHANGELOG.md).

MIT © 2026 Araham Abeddin
