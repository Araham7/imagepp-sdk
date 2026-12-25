# @imagepp/react

[imagepp](https://github.com/Araham7/imagepp) images **and uploads** in React 18+. Plain JavaScript,
works with Vite, Next.js (`"use client"` included) and CRA. Depends on `@imagepp/js` only.

```bash
npm install @imagepp/react
```

```jsx
import { ImageppProvider, Image, Avatar } from "@imagepp/react";

export default function App({ user, post }) {
  return (
    <ImageppProvider baseUrl="https://img.example.com">
      {/* face-centred circle; initials ("AL", colour from the name) when there's no photo or it fails */}
      <Avatar id={user.avatarId} name={user.name} size={48} border={{ width: 2, color: "ff8800" }} />

      {/* responsive: widths in the srcset, blurred placeholder until loaded */}
      <Image id={post.imageId} width={800} height={450} widths={[400, 800, 1200]}
             sizes="(max-width: 800px) 100vw, 800px" placeholder={post.placeholder} alt={post.title} />

      {/* fixed size: 1x / 2x / 3x */}
      <Image id={post.imageId} width={120} height={120} crop="thumb" gravity="face" radius="max" />
    </ImageppProvider>
  );
}
```

Every image gets `f_auto` (AVIF / WebP when the browser supports them), `loading="lazy"` and
`decoding="async"` (override with props). Other props (`alt`, `className`, `style`, `onClick`, …) go
to the `<img>`. Note: `id` is the **imagepp image id**, not an HTML id.

`<Image>` props: `id`, `width`, `height`, `crop`, `gravity`, `radius`, `transformation` (more options),
`format`, `quality`, `widths` (+ `sizes`), `dprs`, `version`, `placeholder`, `baseUrl`.
`<Avatar>` props: `id`, `name`, `size` (48), `round` (true or a radius), `gravity` ("face"),
`border`, `placeholder`, `baseUrl`. Hook: `useImageppUrl()`.

## Uploads: `<UploadWidget>`, `<AvatarUploader>`, `useImageppUpload()`

Drag & drop, "Choose photos", paste (Ctrl+V), the phone camera, crop **and edit** before upload (mark,
blur, pixelate, remove parts), a queue (3 at a time) with progress, cancel and retry. Files are checked **before** anything is sent (type, real
format, size in bytes and pixels, how many). Uploads go straight from the browser to imagepp with
fields **your server signed** - the app secret never reaches the browser.

```jsx
import { ImageppProvider, UploadWidget, AvatarUploader } from "@imagepp/react";

<ImageppProvider baseUrl="https://img.example.com">
  <UploadWidget
    signUrl="/api/imagepp/sign"              // your route (see below)
    crop                                     // crop each photo: Free, 1:1, 4:3, 16:9
    maxBytes="5mb" minWidth={200} minHeight={200} maxFiles={10}
    downscale={{ maxWidth: 2400, maxHeight: 2400, quality: 0.9 }}   // shrink big phone photos first
    onUpload={(img) => saveToMyDb(img.id)}   // img = what imagepp answers: id, url, width, placeholder ...
    onError={(err, item) => console.warn(item.name, err.message)}
    onComplete={(items) => console.log("all done", items)}
  />

  <AvatarUploader id={user.avatarId} name={user.name} size={96} signUrl="/api/imagepp/sign?avatar=1"
                  onUpload={(img) => saveAvatar(img.id)} />
</ImageppProvider>
```

Your server signs each upload (`@imagepp/node`):

```js
import { Imagepp, signUploadHandler } from "@imagepp/node";
const imagepp = new Imagepp(); // IMAGEPP_URL with an app key

app.post("/api/imagepp/sign", express.json(), signUploadHandler(imagepp, {
  authorize: (req) => Boolean(req.user),                          // only signed-in users
  upload: (req) => ({ folder: `users/${req.user.id}`, tags: ["web"] }),   // the browser can't change these
}));
```

Instead of `signUrl` you can pass `getSignature={(file) => fetchMySignature(file)}` (returns
`{ uploadUrl, fields }`, e.g. from `imagepp.signUpload()`), or `preset="public"` for an unsigned upload
preset on the server.

**`<UploadWidget>` props**

| prop | what it does |
|------|--------------|
| `signUrl` / `getSignature` / `preset` | how uploads get permission (one of them) |
| `signRequest` | extra `fetch` options for `signUrl` (headers, credentials) |
| `accept` | default `["image/jpeg", "image/png", "image/webp"]` (what imagepp stores); `"image/*"` and `".png"` work too |
| `maxBytes` | `5242880` or `"5mb"`. Use the server's `MAX_UPLOAD_SIZE`: bigger uploads are cut off by the server and the browser only sees a network error |
| `minWidth`, `minHeight`, `maxWidth`, `maxHeight` | pixel limits (refuse) |
| `maxFiles` | at most this many in the list |
| `crop` | `true`, or `{ aspects: ["free", "1:1", "4:3", "16:9", "3:4", "9:16", "circle"], aspect: 1, circle: true, required: true }` |
| `editor` | on by default when `crop` is on; `false` to hide it, or `{ tools: ["pen", "blur", "pixelate", "erase", "text", "arrow", "rect"], colors: ["#ef4444", "#fff"] }`. With `crop` off, `editor` alone opens the dialog for editing only |
| `downscale` | `{ maxWidth, maxHeight, quality, type }`: shrink in the browser (never enlarges); untouched files are sent as they are |
| `multiple` | default `true` |
| `camera` | `true` (back camera), `"user"` (front) or `false`: the "Take a photo" button on phones |
| `paste` | default `true`: Ctrl+V anywhere on the page adds the image (not while typing in a text field). Turn off on extra widgets |
| `concurrency` | uploads at once, default 3 |
| `timeoutMs` | give up on one upload after this long |
| `onUpload`, `onError`, `onComplete`, `onReject` | callbacks (`onReject` gets the refused files with messages) |
| `labels` | change any text (see below) |
| `unstyled`, `className` | no built-in CSS / your own class |

The crop dialog: drag to move, corners and edges to resize, mouse wheel / pinch / slider / `+` `−` to
zoom, arrow keys to move (Shift = faster), `R` or the button to turn 90°, Enter to confirm, Escape to
cancel. Photos come out upright (EXIF orientation is applied), and only pixels are uploaded after a
crop, so the camera's EXIF and GPS data are gone too.

### Animated GIFs and PDFs

Allow them with `accept` (the default is JPEG, PNG, WebP). They are uploaded **exactly as they are**:
no crop, no edits and no downscale, because those work on one picture and would lose the other
frames or pages. The list says so ("animation: uploaded as it is", "PDF, 2 pages").

```jsx
<UploadWidget signUrl="/api/imagepp/sign" accept={["image/*", "application/pdf"]} crop />
```

- An **animated GIF / WebP** is found from its bytes (frames counted in the browser) and plays in the
  list's preview. A GIF with one frame is a normal photo and can be cropped and edited.
- A **PDF** shows a "PDF" card while it uploads, then the server's page-1 thumbnail
  (`/img/pg_1,w_120/<id>`; the card stays if the server needs signed URLs). The imagepp server must
  allow PDFs (`ALLOW_PDF=true`), and it removes the PDF's metadata, scripts and attachments on upload.
- Labels: `animationAsIs`, `pdfAsIs`, `pdfPages(n)`, `pdfBadge`.
- Engine (no React): `fileKind(blob, type)`, `gifFrames(bytes)`, `webpAnimated(bytes)`; `sniffType`
  knows `application/pdf`; `validateFile` returns `{ ok, image, kind: "image" | "animation" | "pdf" }`
  (`image` is null for a PDF).

### Edit before upload

The dialog has a **Crop** and an **Edit** tab. Edit tools:

| tool | what it does |
|------|--------------|
| Pen, Highlighter | draw by hand (highlighter is see-through) |
| Arrow, Rectangle, Ellipse | point at or frame something |
| Text | click where it goes, type, Enter |
| Blur, Pixelate | hide faces, number plates, phone numbers: paint with a brush, or drag a box; strength 1-10 |
| Remove | cut a part out: transparent (the photo is then saved as PNG, and the dialog says so), or filled with a colour |

Colours, size, Undo / Redo (buttons, Ctrl+Z / Ctrl+Shift+Z), Clear and Turn 90° are in the toolbar. Mouse,
finger and pen all work. Edits are kept as a list and only applied when the photo is made, at full
resolution, to the upright photo, so turning or re-cropping before or after an edit never moves it.

```jsx
<UploadWidget signUrl="/api/imagepp/sign" crop editor={{ tools: ["blur", "pixelate", "erase"] }} />  // privacy only
<UploadWidget signUrl="/api/imagepp/sign" editor />                                                // edit, no crop
<UploadWidget signUrl="/api/imagepp/sign" crop editor={false} />                                   // crop only
```

Without React: `applyEdits(canvas, ops)`, `editedCanvas(source, w, h, ops)` and
`renderImage(image, { crop, rotation, edits })` from `@imagepp/react/upload`.

`<AvatarUploader>` props: `id` (the current avatar, or none: initials), `name`, `size` (96), the same
permission / limit / label props, `downscale` (default 1024 × 1024). The crop is always a circle; pass
`editor` to offer the edit tools too (off by default).

### Edit an image that is already uploaded: `<ImageEditor>` (imagepp 0.17)

Opens an image from imagepp in the same crop / edit dialog and saves the result as its **next
version**: same id, same URLs, folder, tags and access; the old version stays in its history.

```jsx
{editing && (
  <ImageEditor id={photo.id} version={photo.version} signUrl="/api/imagepp/sign"
               onSave={(img) => { setPhoto(img); setEditing(false); }}
               onError={(e) => e.status === 409 && alert("Someone saved a newer version")}
               onCancel={() => setEditing(false)} />
)}
```

- Your sign route must allow it: `signUploadHandler(imagepp, { replace: (req, { id }) => mayEdit(req.user, id) })`
  (`@imagepp/node` 0.9); the app needs `upload` + `write`.
- With `version`, a save over a newer version is refused (409) and the dialog says so; nothing is lost.
- The browser downloads the image: your site must be in the server's `CLIENT_URL`, or pass `src` (for
  a private image, a signed URL from your server).
- Props: `crop` (default on, `{ aspects }`), `editor` (default on, `{ tools, colors }`), `output`
  (`{ maxWidth, maxHeight, type, quality }`), `labels` (`editorLoading`, `editorSaving`, `editorSave`,
  `editorSaveWhole`, `editorConflict`, `editorLoadFailed`), `unstyled`.
- Nothing changed + Save: `onCancel({ unchanged: true })`, no new version.

## Videos and sounds: `<Video>`, `<Audio>` (imagepp 0.19)

```jsx
<Video id={clip.id} width={640} height={360} formats={["webm", "mp4"]} />        {/* a <source> each + a poster */}
<Video id={clip.id} width={640} startOffset={10} duration={15} poster={12} />    {/* a 15 s part, poster at 12 s */}
<Video id={clip.id} streaming="hls" hls={Hls} />                                 {/* import Hls from "hls.js" */}
<Audio id={song.id} formats={["opus", "mp3"]} waveform={{ width: 600, height: 80, color: "4f46e5" }} />
{/* imagepp 0.24: subtitles + chapters as <track> elements (crossOrigin="anonymous" is set for you) */}
<Video id={clip.id} subtitles={[{ track: "en", lang: "en", label: "English", default: true }, { track: "hi", lang: "hi", label: "हिन्दी" }]} chapters />
{/* imagepp 0.24: the waveform data drawn as a scrub bar above the player: click / drag / arrow keys jump */}
<Audio id={song.id} scrubber={{ points: 1200, height: 72, played: "#4f46e5" }} />
```

For your own player (0.15.0): `trackElements(baseUrl, id, subtitles, chapters)` returns the `<track>`
elements, and `<WaveScrubber>` is the scrub bar on its own (the one `<Audio scrubber>` uses).

`<Video>` builds the transcode URLs (`/img/w_640,h_360,c_fill,f_webm/<id>`) and a poster at the same size;
`transformation` adds anything else (an `overlay` goes on the video and the poster). With `streaming="hls"`
Safari / iOS play the playlist natively; pass the hls.js class as `hls` for other browsers (no dependency
here). For a private file, sign the URL on your server and pass `src` (and `poster`). Other props
(`autoPlay`, `muted`, `loop`, `className` ...) go to the element. `videoSources(baseUrl, props)` gives the
URLs without React.

Uploading videos and sounds: allow them with `accept={["image/*", "video/*", "audio/*"]}` and a `maxBytes`
up to the server's `MAX_MEDIA_SIZE`. Files over `resumableAbove` (default 8 MB) go up in pieces of
`chunkSize` (default 8 MB, at most the server's `UPLOAD_CHUNK_SIZE`): a dropped connection re-sends only
the piece that failed. This needs a signed upload (`signUrl` / `getSignature`). They are uploaded as
they are (no crop or editor); the list shows a poster or waveform when they are done.

## Pick from the Media Library: `<MediaLibraryButton>`, `<MediaLibrary>` (imagepp 0.21)

Files that are already on your imagepp server, picked (or uploaded) in its Media Library. Your site's
origin must be in the server's `EMBED_ORIGINS`.

```jsx
// a popup: the user logs in to the imagepp dashboard there
<MediaLibraryButton multiple kind="video" videoTransformation="h_720,f_mp4" onSelect={(assets) => save(assets)}>
  Choose videos
</MediaLibraryButton>

// inside your page, no login: your server gets a token with its key (Node: imagepp.embedToken(origin))
<MediaLibrary
  getToken={() => fetch("/api/imagepp/embed-token").then((r) => r.json()).then((d) => d.token)}
  height={600} folder="products" onSelect={(assets) => save(assets)} onClose={() => setOpen(false)}
/>

const library = useMediaLibrary({ kind: "image", onSelect });   // your own button: library.open()
```

Each asset: `{ id, kind, format, width, height, duration, bytes, folder, tags, context, url, versionUrl,
secureUrl, derivedUrl?, thumbnailUrl }` (`secureUrl` is signed for private files). Options: `multiple`,
`kind` (`image` | `video` | `audio`), `folder`, `transformation`, `videoTransformation`,
`audioTransformation`, `maxFiles`, `server` (else the provider's `baseUrl`). Messages are only taken from
the imagepp server's origin and from this popup / iframe.

## PDFs and animations page by page: `<PdfPreview>`

```jsx
<PdfPreview id={doc.id} pages={doc.pages} width={720} title={doc.originalName} />
```

Each page is a small image rendered by the server (`/img/w_720,c_scale,pg_3,f_auto/<id>`, 2x for sharp
screens), so the browser loads no PDF viewer. A strip of page thumbnails, Previous / Next, `←` `→`
`Home` `End` keys, the next page is fetched ahead. Works for animated GIF / WebP frames too.
Props: `page` + `onPageChange` (controlled) or `initialPage`, `thumbnails` (default: with 2+ pages),
`thumbWidth` (72), `format`, `labels` (`previous`, `next`, `page`, `of`, `pages`), and `url(id,
transformation)` to build the URLs yourself: for a private file, sign them on your server
(`pdfPageTransformation(page, width, { dpr })` gives the transformation).

**Accessibility**: the drop zone is a button (Enter / Space opens the file chooser), the cropper is a
modal dialog that keeps focus inside and gives it back, every control has a label, progress bars are
`role="progressbar"`, and finished / failed uploads are announced in a live region.

**Look**: CSS variables on any parent - `--ipp-accent`, `--ipp-accent-text`, `--ipp-bg`, `--ipp-surface`,
`--ipp-border`, `--ipp-text`, `--ipp-muted`, `--ipp-danger`, `--ipp-success`, `--ipp-radius`, `--ipp-font`.
`unstyled` skips the built-in stylesheet (it is exported as `widgetCss` to copy from).

**Labels** (English by default). Hindi, for example:

```jsx
const hindi = {
  drop: "फ़ोटो यहाँ छोड़ें", or: "या", browse: "फ़ोटो चुनें", camera: "फ़ोटो खींचें",
  pasteHint: "आप Ctrl+V से फ़ोटो पेस्ट भी कर सकते हैं।",
  uploading: "अपलोड हो रहा है", done: "अपलोड हो गया", failed: "नहीं हुआ", cancel: "रोकें", retry: "फिर से",
  cropTitle: "फ़ोटो काटें", confirm: "यही रखें", cancelCrop: "रद्द करें", useWhole: "पूरी फ़ोटो", rotate: "घुमाएँ",
  tooBig: (name, max) => `${name}: फ़ाइल बहुत बड़ी है (अधिकतम ${max})`,
  changePhoto: "फ़ोटो बदलें", uploadPhoto: "फ़ोटो लगाएँ",
  // editor
  cropTab: "काटें", editTab: "बदलाव", pen: "पेन", arrow: "तीर", text: "लिखें", blur: "धुंधला",
  pixelate: "पिक्सेल", erase: "हटाएँ", undo: "वापस", redo: "दोबारा", color: "रंग", size: "आकार",
};
<UploadWidget signUrl="/api/imagepp/sign" labels={hindi} />
```

All keys: `defaultLabels` (exported). Texts with numbers or names are functions.

**Your own UI**: `useImageppUpload(options)` gives `items` (`{ id, name, size, status, progress, error,
result }`), `rejections`, `pending` (photos waiting for the cropper), `addFiles(files)`, `cancel(id)`,
`retry(id)`, `remove(id)`, `clear()`, `confirmCrop({ crop, rotation, edits })`, `skipCrop({ edits })`, `cancelCrop()`,
`summary` (`{ active, percent }`). `<Cropper>` is exported on its own too.

**Without React**: `import { UploadQueue, validateFile, renderImage } from "@imagepp/react/upload"`
(checks, crop maths, browser-side crop / shrink and the upload queue).

A full example with a signing server: [`examples/upload-widget`](../../examples/upload-widget).

MIT.
