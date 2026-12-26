# Changelog

All notable changes to the imagepp SDKs. Versions follow [SemVer](https://semver.org); every package
starts at 0.1.0 and works with imagepp server 0.8.0+.

## [Unreleased]

## [0.16.0] - 2026-12-26

For imagepp server 0.24.0+. A Next.js image loader, like Cloudinary's.

### Added
- `@imagepp/js/next` (also exported from `@imagepp/js`): `imageppLoader({ baseUrl, crop, format, quality,
  transformation, others })` for `next/image`'s `loaderFile` or `loader` prop, and `nextImageUrl()`.
  Next's width becomes `w_`; `c_limit,f_auto,q_auto` by default; `src` can be an id, `v<n>/<id>`, your own
  transformation and layers before the id, `t_<name>`, `@mapping/<path>`, `initials:<name>` or a full imagepp
  URL; other `src` come back unchanged. Signed URLs throw (the loader can't sign in the browser).
- `examples/nextjs`: a Next.js 16 App Router page served through the loader.
- Tests: the loader's URLs (`packages/js/test/next.test.js`) and, against a real server, that imagepp
  answers them with 200 and AVIF / WebP.

### Changed
- Every package is 0.16.0 and depends on `^0.16.0` of the others.

## [0.15.1] - 2026-12-26

For imagepp server 0.27.0+. Uploads of bytes that are already stored now say how many copies there are.

### Added
- `@imagepp/js` types: `duplicateCount` on upload answers. Since imagepp 0.27.0, `duplicateOf` lists the
  oldest 10 copies and `duplicateCount` counts all of them (older servers send no `duplicateCount`).
- `@imagepp/node`: `duplicates(id, { limit, offset })` pages the copies (imagepp: 100 by default, 500 at most).
- `@imagepp/cli`: `imagepp upload` prints `(same as a, b and 13 more (15 copies))` when there are more
  copies than the 10 listed.
- C++ client 0.8.1: `Image::duplicateCount` (falls back to `duplicateOf.size()` on servers before 0.27.0).

### Changed
- Every package is 0.15.1 and depends on `^0.15.1` of the others.

## [0.15.0] - 2026-12-25

For imagepp server 0.24.0. The waveform as data, subtitles and chapters.

### Added
- `@imagepp/js`: `waveformDataUrl(base, id, { points }, version)` (`fl_waveform,f_json`, 16..4000 points),
  `subtitlesUrl(base, id, track?)` (`fl_subtitles[:<track>]`), `chaptersUrl(base, id, { format })`
  (`fl_chapters`, `f_json`); `createImagepp()` gets `waveformData()`, `subtitles()`, `chapters()`. Readers
  for browsers and Node: `readWaveform(json)` (audiowaveform JSON to 0..1 per point), `waveformBars(peaks, n)`,
  `parseVtt(text)`, `activeCues(cues, t)`, `plainCueText(text)`, `readChapters(json)`, `chapterAt(chapters, t)`.
- `@imagepp/node`: `tracks(id)`, `getTrack(id, track)`, `saveSubtitles(id, track, text, { lang, label, kind,
  default })` (WebVTT or SubRip), `saveChapters(id, chapters | vttText, { track })`, `deleteTrack(id, track)`.
- `@imagepp/react`: `<Video subtitles={[{ track, lang, label, kind, default, src }]} chapters>` renders
  `<track>` elements (and `crossOrigin="anonymous"`); `<Audio scrubber>` draws the waveform data on a canvas
  above the player that follows it and jumps on click / drag / arrow keys; `trackElements()`, `<WaveScrubber>`.
- C++ client 0.8.0: `waveformDataUrl`, `subtitlesUrl`, `chaptersUrl`, `tracks`, `getTrack`, `saveSubtitles`,
  `saveChapters`, `deleteTrack`.

### Changed
- Every package is 0.15.0 and depends on `^0.15.0` of the others.

## [0.14.0] - 2026-12-24

For imagepp server 0.22.0. Timeline pictures (one sprite sheet + its WebVTT).

### Added
- `@imagepp/js`: `spriteUrl(base, id, { width, quality, format }, version)` (`fl_sprite`: a video's timeline
  pictures in one sheet) and `spriteVttUrl(base, id, { width, quality }, version)` (its WebVTT, one cue per
  picture with `#xywh=`); `createImagepp()` gets `sprite()` / `spriteVtt()`. `parseSpriteVtt(text, base)`,
  `spriteCueAt(sprite, seconds)` and `spriteCueStyle(sprite, cue, boxWidth)` turn the VTT into the picture
  for a time and the CSS that shows it (a hover preview over a player's timeline).
- `@imagepp/node`: the same through `@imagepp/js`; a test against a real server.
- C++ client 0.7.0: `spriteUrl(id, width, version)` and `spriteVttUrl(id, width, version)`.

### Changed
- Every package is 0.14.0 and depends on `^0.14.0` of the others.

## [0.13.1] - 2026-12-24

For imagepp server 0.21.1. Bug fixes.

### Fixed
- `@imagepp/react` `UploadQueue`: with only an unsigned `preset`, files over `resumableAbove` (8 MB) went to
  the resumable endpoint, which needs a signature, and failed with 401. Such files now go up in one request
  again (as before 0.11); signed uploads still go up in pieces.
- `@imagepp/react` `<Video streaming>` / `videoSources()`: the stream URL carried every option of
  `transformation` (mute, quality, effects ...), which imagepp refuses on `sp_` (400). It now carries only
  the trim (`startOffset`, `endOffset`, `duration`), `overlay` and `noWatermark`.
- `@imagepp/js` `streamUrl()`: the doc now says which options a stream takes (a trim and an overlay; imagepp
  0.21.1 or newer serves them).
- `@imagepp/node` `mediaJobsList()` / C++ `mediaJobsList()`: the documented states are the server's
  (`waiting | active | done | failed`; there was `running` and `cancelled`), and `prepare()` says `ready`
  (it said `done`).

### Changed
- Every package is 0.13.1 and depends on `^0.13.1` of the others.

## [0.13.0] - 2026-12-24

For imagepp server 0.21.

### Added
- `@imagepp/react`: `<MediaLibraryButton>` (the Media Library in a popup), `<MediaLibrary>` (inside your
  page with a token from your server), `useMediaLibrary()`, `mediaLibraryUrl()`, `readLibraryMessage()`.
- `@imagepp/node`: `mediaJobsList()`, `retryMediaJob(key)`, `cancelMediaJob(key)`, `embedToken(origin, { ttl })`.
- C++ client 0.6.0: `mediaJobsList()`, `retryMediaJob()`, `cancelMediaJob()`, `embedToken()`, and the
  imagepp 0.20 calls it did not have yet: `cdn()`, `purgeCdn()`, `purgeCdnAll()`, `mappings()`,
  `saveMapping()`, `deleteMapping()`, `mappedUrl()`.

### Changed
- Every package is 0.13.0 and depends on `^0.13.0` of the others.

## [0.12.0] - 2026-12-24

For imagepp server 0.20 (scale out).

### Added
- `@imagepp/js`: `mappedUrl(base, mapping, path, transformation)` and `img.mapped(...)`: a picture through
  an upload mapping (`/img/[tx/]@<mapping>/<path>`, fetched from the origin the first time).
- `@imagepp/node`: `cdn()`, `purgeCdn(ids | "all", { wait })`, `mappings()`, `saveMapping(name, m)`,
  `deleteMapping(name)`; `packages/node/test/scale.test.js` against a real server.

### Changed
- Every package is 0.12.0 and depends on `^0.12.0` of the others.

## [0.11.0] - 2026-12-24

For imagepp server 0.19 (videos and sounds). Older servers keep working with everything that was there
before (the new calls answer 404 there).

### Added
- `@imagepp/js`: video / sound options in `transformation()`: `startOffset`, `endOffset`, `duration`,
  `videoCodec`, `bitRate`, `fps`, `mute`, `volume`, `waveform`, `streaming: "hls" | "dash"`, and the formats
  `mp4`, `webm`, `mp3`, `m4a`, `ogg`, `opus`, `wav`, `flac`. New `posterUrl()`, `waveformUrl()`, `streamUrl()`
  (and `poster()`, `waveform()`, `stream()` on `createImagepp`). Types: `ImageRecord.kind`, `.media`.
- `@imagepp/node`: `uploadLarge(file, { chunkSize, onProgress, onSession, resumeUrl, retries, signal })`
  (resumable tus upload, read piece by piece from disk), `upload(file, { resumable: true })`,
  `cancelUpload(url)`, `prepare(id, transformations)`, `mediaJobs()`, `list({ kind })`.
- `@imagepp/react`: `<Video>` (a `<source>` per format, poster, trim, HLS with or without hls.js) and
  `<Audio>` (formats, optional waveform picture), `videoSources()`. The upload engine knows videos and
  sounds (`sniffType`, `mediaKind`, `accept: ["video/*", "audio/*"]`) and sends files over
  `resumableAbove` (default 8 MB) in pieces (`chunkSize`); the widget shows a poster / waveform when done.
- `@imagepp/cli`: big files (over 8 MB, or `--resumable`) go up in pieces; `upload --media` takes videos
  and sounds from folders; `list --kind video`; `imagepp prepare <id> <transformation>...`; `imagepp jobs`.
- C++ client 0.5.0: `uploadLarge()` (blocking, resumable), `cancelUpload()`, `prepare()`, `mediaJobs()`,
  `posterUrl()`, `streamUrl()`, `Image::kind` / `durationMs`, `SearchQuery::kind`.
- Tests: `packages/node/test/media.test.js`, `packages/react/test/video.test.js`, CLI and C++ video checks
  against a real server.

### Changed
- Every package is 0.11.0 and depends on `^0.11.0` of the others.

## [0.10.0] - 2026-12-24

For imagepp server 0.18 (AI on the CPU). Older servers keep working with everything that was there
before (the new calls answer 404 there).

### Added
- `@imagepp/node`: `ai()`, `analyze(id, { tasks, apply })`, `removeObject(id, { boxes | mask, save, ifVersion })`
  (a preview `{ bytes, contentType }` or the new version), `aiEdit(id, steps, { maxSide })` (the editor's
  steps in order; masks may be bytes or a file), `list({ ocr })`, `request(..., { raw: true })` for pictures.
- `@imagepp/js`: effects `{ improve: 1..100 }` / `"improve"` and `"backgroundRemoval"`; the `Analysis` type
  and `ImageRecord.analysis`.
- `@imagepp/cli`: `imagepp ai`, `analyze`, `remove-object` (`--box`, `--mask`, `--out` or `--save`),
  `ai-edit` (`--improve`, `--remove-background`, `--box`, `--mask`, in the order given), `list --ocr`,
  `bulk --ocr`.
- C++ client 0.4.0: `ai()`, `analyze()`, `removeObjectPreview()`, `removeObject()`, `aiEdit()`,
  `SearchQuery::ocr`; 68 checks against a real server (with and without the models).
- Tests: `packages/node/test/ai.test.js` (with `IMAGEPP_MODELS`), CLI AI checks; CI downloads the models.

### Changed
- Every package is 0.10.0 and depends on `^0.10.0` of the others.

### Earlier (unreleased until now)
- C++ client 0.3.0: `system()`, `stats()`, `usage(days)`, `validateTransform()`, `renameTag()`, `deleteTag()`,
  `pollEvents(after, wait)` (live events), `replace(id, file, ifVersion)`, `signReplace(id, version)`, and
  `SearchQuery::thumb` / `moderation`. Tested against a real imagepp 0.17 server (60 checks).

### Changed
- Publishing to npm uses **Trusted Publishing** (GitHub OIDC, no token to keep or renew). Set it up once
  per package on npmjs.com (see the top of `.github/workflows/publish.yml`). The `NPM_TOKEN` secret is only
  used when the new `use_token` box is ticked.

## [0.9.0] - 2026-12-22

For imagepp server 0.15 (dashboard API) and 0.17 (editing uploaded images). Older servers keep working
with everything that was there before.

### Added
- `@imagepp/node`:
  - `system()`, `stats()`, `usage(days)`, `validateTransform(t)`, `renameTag(from, to)`, `deleteTag(tag)`.
  - `bulk({ query, dryRun, delete })`: change (or trash) every image matching filters, up to 1000.
  - `list({ thumb })` / `search`: each image gets `thumbnailUrl` (signed when the image needs it).
  - Live events: `events({ types, after, signal })` (async generator, long polling, reconnects with
    back-off) and `pollEvents({ after, wait })`.
  - `replace(id, input, { ifVersion })`: 409 instead of overwriting a newer version.
  - `signReplace(id, { version })`: fields for a browser to save an edit as the image's next version;
    `signUploadHandler(..., { replace: (req, { id, version }) => boolean })` (every replace is refused
    unless you allow it).
  - `request()` takes `signal` and `timeoutMs`.
- `@imagepp/react`:
  - `<ImageEditor>`: open an uploaded image in the crop / edit dialog and save it as a new version
    (with a 409 message when someone else saved first).
  - `<PdfPreview>`: a PDF (or animation) page by page as server-rendered images, with page
    thumbnails, buttons and arrow keys; `pdfPageTransformation()` for signed URLs.
  - The upload queue passes `replace: { id, version }` to your sign route for editor saves.
- `@imagepp/cli`: `system`, `stats`, `usage`, `events`, `validate`, `tags rename|delete`, `bulk` with
  filters (`--move-to`, `--add`, `--remove`, `--set-access`, `--delete`, `--dry-run`).
- Example page: every uploaded photo has an Edit button, PDFs show in `<PdfPreview>`; the browser test
  edits a photo and turns PDF pages on a laptop and a phone (110 checks).

## [0.8.0] - 2026-12-15

### Added
- `@imagepp/node` for imagepp 0.13 (Stage 10c):
  - `verifyWebhook(rawBody, header, secret, { toleranceSec })`: checks `Imagepp-Signature`
    (`t=<unix>,v1=<hex HMAC-SHA256(secret, "t.body")>`) in constant time, refuses replays outside the
    tolerance (300 s; `0` = off), accepts several secrets while rotating, returns the parsed event;
    `WebhookVerificationError`; `webhookSignature()` for tests. Tested against
    `test-vectors/webhooks.json`, made by the server's own code (`tools/gen-webhook-vectors.cc`).
  - Webhook admin: `webhooks()`, `getWebhook()`, `saveWebhook()`, `deleteWebhook()`,
    `rotateWebhookSecret()`, `testWebhook()`, `webhookDeliveries()`, `redeliver()`.
  - Moderation: `moderationQueue()`, `approve()`, `reject(id, reason)`, `moderate(ids, action, reason)`;
    `list({ moderation })`; `"moderate"` app permission; preset `moderation: "manual" | "none"`.
  - Docs with an Express receiver.
- `@imagepp/js`: `ImageRecord.moderation` docs.
- `@imagepp/cli`: `imagepp moderation list|approve|reject` and
  `imagepp webhooks list|add|remove|test|deliveries|redeliver`; `list` marks pending / rejected images;
  `backup` signs URLs of images that are not approved.
- Server test (node) for webhooks (signature check, a retry in the delivery log) and moderation
  (hidden until approved, moderator signed URL, 403 without `moderate`) against imagepp 0.13.

### Changed
- All packages 0.8.0 (siblings need ^0.8.0). `imagepp --version` reads the package version.

## [0.7.0] - 2026-12-15

### Added
- `@imagepp/react` upload widget handles **animated GIF / WebP and PDF** (allow them with `accept`, e.g.
  `["image/*", "application/pdf"]`):
  - they go up exactly as they are: no crop dialog, no edits, no downscale (those would keep only one
    frame or page); the list says "animation: uploaded as it is" / "PDF, 2 pages"
  - animated previews play in the list; PDFs show a "PDF" card, then the server's page-1 thumbnail
    (`/img/pg_1,w_120/<id>`) once uploaded (the card stays if the thumbnail can't load)
  - animations are recognised from the bytes (GIF frames counted by walking its blocks, the WebP
    VP8X animation flag); a one-frame GIF is a normal photo (cropping / editing allowed)
  - engine: `fileKind()`, `gifFrames()`, `webpAnimated()`; `sniffType()` knows `application/pdf`;
    `validateFile()` returns `kind` (`"image" | "animation" | "pdf"`) and `image: null` for PDFs
  - labels `animationAsIs`, `pdfAsIs`, `pdfPages(n)`, `pdfBadge` (Hindi in the example)
- Example: a "GIFs and PDFs" widget; the Playwright e2e uploads an animated GIF and a 2-page PDF and
  checks the previews and what arrived (6 frames, 2 pages, page-1 thumbnail). CI runs it against
  imagepp 0.12 with `ALLOW_PDF=true` (imagepp now needs `libqpdf-dev`).

## [0.6.0] - 2026-12-15

### Added
- `@imagepp/js` `transformation()` speaks imagepp 0.11 (Stage 10b: animated images and PDF):
  - `page` → `pg_<n>`: one frame of an animated GIF / WebP or one page of a PDF (1-based, 1..10000)
  - `density` → `dn_<dpi>`: PDF page density 36..600
  - `animated: true` → `fl_animated` (joined with `noWatermark` as `fl_animated.no_watermark`);
    refused together with `page` or a still format
  - `format: "gif"`
- `ImageRecord` docs: `format` `"gif"` / `"pdf"`, `pages`, `animated`, `duration`, `loop`.
- Server tests (node) for animated GIF / WebP and PDF pages against imagepp 0.11 with `ALLOW_PDF=true`.

### Changed
- All packages 0.6.0 (siblings need ^0.6.0). `page` / `density` / `animated` need imagepp 0.11+.

## [0.5.0] - 2026-12-15

### Added
- `@imagepp/js` `transformation()` speaks imagepp 0.10 (Stage 10a):
  - `effects: [...]`, up to 5, applied in order: `"sepia"`, `"negate"`, `"grayscale"`, `"autoContrast"`,
    `{ blur }`, `{ sharpen }`, `{ brightness }`, `{ contrast }`, `{ saturation }`, `{ hue }`, `{ gamma }`,
    `{ tint: { amount, color } }`, `{ vignette }`, `{ pixelate }`, `{ median }`, `{ trim }`,
    and face privacy `"pixelateFaces"` / `{ blurFaces }`. A name alone uses the server default.
    Ranges, duplicates and the limit of 5 are checked before a URL is built.
  - `angle` (`a_`, -360..360), crops `"limit"`, `"mfit"`, `"lfill"`,
    `background: "blurred"` / `{ blurred: n }` for a blurred copy behind `crop: "pad"`.
  - `color` on an image overlay recolours a one-colour logo (`l_logo,co_white`).
  - `effect(spec)` exported: one effect as URL text.
- Live server test renders every new option on a real imagepp 0.10 server.

### Changed
- All packages 0.5.0 (siblings need ^0.5.0). `effect` (one effect) still works and is the same as `effects: [effect]`.
  `color` on an image overlay no longer throws; `shadow` / `outline` still do. Needs imagepp server 0.10.0 for the new options.

## [0.4.0] - 2026-12-13

### Added
- `@imagepp/react`: photo editor in the upload dialog (Crop / Edit tabs), own canvas code, no dependencies.
  - Mark by hand: pen, highlighter, arrow, rectangle, ellipse, text (typed on the photo); colours, size.
  - Blur and pixelate with a brush or a box, strength 1-10, applied at full resolution.
  - Remove parts: transparent (a JPEG is then saved as PNG, and the dialog says so) or filled with a colour.
  - Undo / redo (buttons, Ctrl+Z, Ctrl+Shift+Z / Ctrl+Y), clear, turn 90° while editing; mouse, touch and pen.
  - Edits are an operation list in upright-photo pixels, applied before turning and cropping, so they
    always land where they were drawn. See-through parts show a chequerboard.
  - `editor` prop (`true` / `false` / `{ tools, colors }`), on by default when `crop` is on; editor-only
    dialog with `editor` and no `crop`; `<AvatarUploader editor>`; every label translatable.
  - Engine: `applyEdits`, `editedCanvas`, `editorSettings`, `toSource` / `fromSource`, `pushEdit` /
    `undoEdit` / `redoEdit`, `outputType`; `renderImage({ edits })`, `needsRender(..., edits)`.
- `examples/upload-widget`: e2e drives the editor in Chromium (desktop and touch) against a real imagepp
  server and checks the delivered pixels (pen colour, blur and pixelate detail, transparent holes, untouched
  areas, edits after turning).

### Changed
- All packages 0.4.0 (siblings need ^0.4.0). The rectangle tool is labelled "Rectangle", the ellipse "Ellipse".

### Not included
- Editing an image that is already on the server: replacing a version needs the write permission
  (`PUT /api/v1/images/:id` with an app key), and there is no signed browser request for it yet.

## [0.3.0] - 2026-12-13

### Added
- `@imagepp/react`: upload widget (Stage 7b).
  - `<UploadWidget>`: drag & drop, choose, paste (Ctrl+V), phone camera; files checked before upload
    (type, real format from the bytes, size, pixel size, how many) with clear, translatable messages.
  - Crop before upload (own canvas cropper, no dependencies): move, resize by corners / edges, zoom by
    wheel / pinch / slider / keys, Free / 1:1 / 4:3 / 16:9 / circle, turn 90°, EXIF orientation applied.
  - Optional shrinking in the browser (`downscale`); untouched files go up byte for byte.
  - Upload queue: 3 at a time, progress, cancel, retry, `onUpload` / `onError` / `onComplete` / `onReject`.
  - Signed uploads through your server (`signUrl` or `getSignature`), or an unsigned `preset`.
  - `<AvatarUploader>` (circle crop, progress ring, shows the new avatar), `useImageppUpload()` hook,
    `<Cropper>`, CSS variables for theming, `labels` for every text, keyboard / screen-reader support.
  - `@imagepp/react/upload`: the engine without React (`UploadQueue`, `validateFile`, `renderImage`, crop maths).
- `@imagepp/node`: `signUploadHandler()` — a ready "sign this upload" route (Express or plain http),
  with `authorize`, per-request `upload` options, `maxBytes` and `ttlSeconds`.
- `examples/upload-widget`: Vite page + Node signing server, and `e2e.mjs`, a Playwright run of the
  whole flow against a real imagepp server (also in CI).

### Changed
- All packages 0.3.0 (`@imagepp/node`, `react`, `cli` need ^0.3.0 of their siblings).

## [0.2.0] - 2026-12-13

Works with imagepp 0.9.0+ (overlays need it; everything else still works with 0.8).

### Added
- `@imagepp/js`: `overlay` option (one layer or a list): image or text layers with gravity, x/y
  (pixels or fractions), width / relativeWidth, opacity, angle, tiled, blend, text font / size /
  bold / italic / color / shadow / outline; `layer()` for one layer component; `noWatermark`
  (`fl_no_watermark`); `encodePath()`.
- `@imagepp/node`: `watermarks()`, `getWatermark()`, `saveWatermark(name, layer, rules)`,
  `deleteWatermark()`.
- C++ client: `imagepp::encodePath()`; transformations may have several components.

### Changed
- URLs (and signed URLs) carry the path percent-encoded for the wire; signatures still cover the
  path as the server reads it. Ordinary transformations look exactly as before.
- Transformations may contain `/` (several components); `dprSrcSet` adds `dpr_` to the base
  component, never to a layer.
- All packages 0.2.0 (`@imagepp/node`, `react`, `cli` need `@imagepp/js` / `node` ^0.2.0).

## [0.1.0] - 2026-12-09

### Added
- `@imagepp/js`: transformation builder, image / versioned / initials URLs, width and DPR srcsets.
- `@imagepp/node`: the whole API (upload from path / URL / bytes, search, bulk, trash, versions,
  rename, access, folders, tags, duplicates, presets, named transforms, cache, apps, audit),
  `IMAGEPP_URL` connection strings, local signed URLs and signed browser uploads.
- `@imagepp/react`: `<ImageppProvider>`, `<Image>` (f_auto, srcset, lazy, blurred placeholder),
  `<Avatar>` (face crop, initials fallback), `useImageppUrl()`.
- `@imagepp/cli`: `imagepp` command: upload (files, folders, URLs), list/search, info, update, tag,
  move, delete, restore, trash, rename, versions, url (signed), initials, folders, move-folder,
  tags, purge, whoami, health, backup.
- `imagepp-client` (C++, axiospp): the API with `co_await` / `.get()`, signatures, connection strings.
- `test-vectors/signing.json` generated by the server's code; every SDK is tested against it.
- CI: JS tests on Node 18/20/22; all packages against a freshly built imagepp server.
