# @imagepp/js

Build [imagepp](https://github.com/Araham7/imagepp) image URLs: transformations, responsive `srcset`,
initials avatars, and a [Next.js image loader](#nextjs-nextimage-sdk-016). Browser + Node, ES modules, no dependencies, **no secrets** (signing is in `@imagepp/node`).

```bash
npm install @imagepp/js
```

```js
import { createImagepp, transformation } from "@imagepp/js";

const img = createImagepp({ baseUrl: "https://img.example.com" });

img.url("q3ZtV0b-8kLx_2Pa");                                      // the original
img.url("q3ZtV0b-8kLx_2Pa", { transformation: { width: 96, height: 96, crop: "thumb", gravity: "face", radius: "max", format: "auto" } });
// → https://img.example.com/img/w_96,h_96,c_thumb,g_face,r_max,f_auto/q3ZtV0b-8kLx_2Pa
img.url("q3ZtV0b-8kLx_2Pa", { transformation: "t_avatar", version: 3 });   // named transformation, pinned version
img.initials("Ada Lovelace", { width: 64, radius: "max" });      // letters avatar, colour from the name
img.srcSet("q3ZtV0b-8kLx_2Pa", [320, 640, 960], { width: 320, height: 180, crop: "fill", format: "auto" });
img.dprSrcSet("q3ZtV0b-8kLx_2Pa", { width: 96, height: 96, crop: "fill" });  // 1x, 2x, 3x

transformation({ width: 200, border: { width: 4, color: "ff8800" }, effect: { blur: 300 } });  // "w_200,bo_4_ff8800,e_blur:300"
```

Options: `width` (number, `"auto"`, `{ auto: 400 }`), `height`, `crop` (`scale fill fit thumb pad crop`,
and with imagepp 0.10 `limit mfit lfill`), `gravity` (`face faces auto center north … south_west`),
`radius` (number or `"max"`), `border`, `background` (a colour, or `"blurred"` / `{ blurred: 1..2000 }`
with `crop: "pad"`), `angle` (-360..360), `color`, `effects` (see below; `effect` = one of them),
`dpr` (1–4 or `"auto"`), `format` (`jpg png webp avif gif auto`), `quality`, `defaultImage`, `named`, `raw`,
and with imagepp 0.11 `page`, `density`, `animated` (see below).
Bad values throw `RangeError`.

### Next.js (next/image, SDK 0.16+)

Like Cloudinary's loader: every `<Image>` in a Next.js app gets its pictures from imagepp. Next asks for
one URL per width (its `srcset`); imagepp resizes, picks AVIF / WebP and caches. Tested with Next.js 16.

```js
// next.config.mjs
export default { images: { loader: "custom", loaderFile: "./imagepp-loader.js" } };
```

```js
// imagepp-loader.js
"use client";
import { imageppLoader } from "@imagepp/js/next";
export default imageppLoader({ baseUrl: process.env.NEXT_PUBLIC_IMAGEPP_URL });
```

```jsx
<Image src="q3ZtV0b-8kLx_2Pa" alt="" width={800} height={600} />
// srcset: …/img/w_640,c_limit,f_auto,q_auto/q3ZtV0b-8kLx_2Pa 640w, …/img/w_750,… 750w, …
<Image src="c_fill,w_300,h_300,g_face,e_grayscale/q3ZtV0b-8kLx_2Pa" alt="" width={300} height={300} />
// …/img/w_384,c_fill,h_384,g_face,e_grayscale,f_auto,q_auto/… 1x (a height given with w_ keeps the shape)
```

`src` can be an id, `v3/<id>` (one version, cached forever), `<transformation>/<id>` (your own
crop, effects, layers or `t_<name>`), `@mapping/<path>`, `initials:<name>`, or a full imagepp URL on the
same `baseUrl` (as `img.url()` builds it). Next's width always wins over a `w_` in `src`, and `dpr_` is
dropped (Next's widths already count the screen density). Any other `src` (`/logo.png`, another site)
comes back unchanged; set `others: "error"` to throw instead.

| Option | Default | Meaning |
|--------|---------|---------|
| `baseUrl` | (needed) | your imagepp server |
| `crop` | `"limit"` | `c_` when `src` has none: `limit` never enlarges a small picture; also `scale fit mfit`, or `null` |
| `format` | `"auto"` | `f_` when `src` has none: `auto webp avif jpg png`, or `null` |
| `quality` | `"auto"` | `q_` when `<Image>` has no `quality` prop and `src` has no `q_`; 1–100, `"auto"`, `null` |
| `transformation` | none | text or options added to every picture (a watermark layer, `e_sharpen` …); `src` wins |
| `others` | `"keep"` | a `src` that isn't imagepp's: `"keep"` it or `"error"` |

With `t_<name>` in `src` the named transformation decides crop, format and quality; only the width (and a
`quality` prop) is added. Good to know:

- **Behind a CDN**, `f_auto` needs a cache that splits by the `Accept` header (see imagepp's "f_auto behind a
  CDN"). If yours can't, use `imageppLoader({ baseUrl, format: "webp" })`: every URL is then one picture.
- **Signed delivery**: the loader runs in the browser, so it can't sign. With `SIGNED_DELIVERY=transforms`
  use a named transformation saved with `allowUnsigned` (`src="t_card/<id>"`); with `SIGNED_DELIVERY=all`
  it can't work.
- Next.js 16 accepts only the `quality` values listed in `images.qualities` (default `[75]`), so list the
  ones you use there. `images.remotePatterns` and the other Next optimizer settings don't apply to a custom loader.
- Per image instead of the whole app: `<Image loader={imageppLoader({ baseUrl })} …>` in a client
  component. `nextImageUrl(options, { src, width, quality })` is the same function without the binding.

A whole app is in [examples/nextjs](../../examples/nextjs).

### Upload mappings (imagepp 0.20+)

```js
img.mapped("old", "products/shoe.jpg", { width: 400, format: "auto" });  // …/img/w_400,f_auto/@old/products/shoe.jpg
```

### Videos and sounds (imagepp 0.19+)

```js
img.url("clip", { transformation: { width: 640, startOffset: 5, duration: 10, format: "mp4" } }); // w_640,so_5,du_10,f_mp4
img.url("clip", { transformation: { height: 360, videoCodec: "vp9", bitRate: "800k", format: "webm" } });
img.url("clip", { transformation: { format: "mp3", bitRate: 96000 } });   // the sound of a video
img.url("clip", { transformation: { mute: true, fps: 15, format: "mp4" } });
img.poster("clip", { width: 640, startOffset: 2 });                        // w_640,so_2,f_jpg (a still)
img.waveform("song", { width: 600, height: 100, color: "4f46e5" });        // fl_waveform,...,f_png
img.stream("clip");                                                        // sp_hls (adaptive HLS playlist)
img.stream("clip", "dash");                                                // sp_dash (DASH manifest)
img.sprite("clip", { width: 120 });                                        // fl_sprite,w_120 (timeline pictures, one sheet; 0.22+)
img.spriteVtt("clip");                                                     // fl_sprite,f_vtt (their WebVTT)
```

Without `createImagepp()`: `spriteUrl(base, id, { width, quality, format }, version)` and
`spriteVttUrl(base, id, { width, quality }, version)` build the same URLs (0.14.0).

Hover previews over your own player's timeline (imagepp 0.22+): read the VTT once, then pick the picture
for a time without any further request.

```js
import { parseSpriteVtt, spriteCueAt, spriteCueStyle } from "@imagepp/js";
const res = await fetch(img.spriteVtt("clip"));
const sprite = parseSpriteVtt(await res.text(), res.url);   // { url, width, height, cues: [{ start, end, x, y, w, h }] }
Object.assign(previewBox.style, spriteCueStyle(sprite, spriteCueAt(sprite, 42.5), 120)); // 120 px wide
```

Waveform data, subtitles and chapters (imagepp 0.24+):

```js
import { readWaveform, waveformBars, parseVtt, activeCues, readChapters, chapterAt } from "@imagepp/js";
img.waveformData("song", { points: 1200 });     // fl_waveform,f_json,w_1200 (audiowaveform JSON, for a scrub bar)
img.subtitles("clip", "hi");                    // fl_subtitles:hi (WebVTT; no name: the default track)
img.chapters("clip", { format: "json" });       // fl_chapters,f_json ({"chapters": [{start, end, title}]})
const peaks = readWaveform(await (await fetch(img.waveformData("song"))).json());  // Float32Array, 0..1 per point
const bars = waveformBars(peaks, 200);          // 200 bars to draw
const cues = parseVtt(await (await fetch(img.subtitles("clip"))).text());          // [{ start, end, id, text }]
activeCues(cues, 12.3);                         // the lines showing at 12.3 s
chapterAt(readChapters(await (await fetch(img.chapters("clip", { format: "json" }))).json()), 95);  // { start, end, title }
```

The same as plain functions (0.15.0): `waveformDataUrl(base, id, { points }, version)`,
`subtitlesUrl(base, id, track?)`, `chaptersUrl(base, id, { format })`; `plainCueText(text)` strips a cue's
`<b>` / `<v Name>` tags for a plain caption.

In a page, `<video crossorigin="anonymous">` with `<track kind="subtitles" src="…fl_subtitles:en/clip">` and
`<track kind="chapters" src="…fl_chapters/clip">` works too (the server answers CORS `*`).

Image records of videos / sounds have `kind: "video" | "audio"`, `duration` (ms) and `media` (codecs,
fps, rotation ...). A first request for a long transcode may answer `202` with `Retry-After` while the
server works; ask again (or make it ahead with `prepare()` of `@imagepp/node`).

### Moderation (imagepp 0.13+)

Every `ImageRecord` has `moderation: { status: "approved" | "pending" | "rejected", by?, at?, reason? }`.
`pending` and `rejected` images are not delivered (`/img` answers 404) until a moderator approves them,
so a URL built with `url()` for a fresh upload into a moderated folder works only after approval. Show
your own placeholder while `img.moderation?.status !== "approved"`. Webhooks and the moderation API are
in `@imagepp/node`.

### Animated images and PDF pages (imagepp 0.11+)

```js
img.url(gifId, { transformation: { width: 240, format: "auto" } });       // animated WebP, or GIF
img.url(gifId, { transformation: { width: 240, format: "gif", animated: true } });
// → …/img/fl_animated,w_240,f_gif/<id>   (fl_animated: never fall back to a still)
img.url(gifId, { transformation: { page: 3, width: 240, format: "jpg" } }); // frame 3 as a JPEG
img.url(pdfId, { transformation: { page: 2, density: 300, format: "png" } });
// → …/img/dn_300,pg_2,f_png/<id>   (page 2 of a PDF at 300 dpi; the server needs ALLOW_PDF=true)
```

`page` is 1-based (1..10000), `density` 36..600 (PDFs only). `animated` can't go with `page` or a still
format (`jpg png avif`). Upload results tell you `pages`, and for animations `animated`, `duration` (ms)
and `loop`.

### Effects (imagepp 0.10+)

```js
img.url(id, { transformation: { width: 800, effects: ["sepia", { vignette: 60 }, { brightness: -10 }] } });
// → …/img/w_800,e_sepia,e_vignette:60,e_brightness:-10/<id>
img.url(id, { transformation: { effects: ["pixelateFaces"] } });          // hide faces (or { blurFaces: 800 })
img.url(id, { transformation: { effects: [{ tint: { amount: 40, color: "ff8800" } }], angle: 15 } });
img.url(id, { transformation: { width: 800, height: 800, crop: "pad", background: "blurred" } });
// imagepp 0.18, AI on the server (needs its model): auto-enhance, transparent background
img.url(id, { transformation: { width: 800, effects: [{ improve: 60 }] } });                    // e_improve:60
img.url(id, { transformation: { width: 600, effects: ["backgroundRemoval"], format: "png" } });  // e_background_removal
```

Up to 5, each once, applied in the order given: `"grayscale"`, `"sepia"`, `"negate"`, `"autoContrast"`,
`{ blur: 1..2000 }`, `{ sharpen: 1..2000 }`, `{ brightness: -100..100 }`, `{ contrast: -100..100 }`,
`{ saturation: -100..100 }`, `{ hue: 0..360 }`, `{ gamma: -50..150 }`, `{ tint: { amount: 0..100, color } }`,
`{ vignette: 1..100 }`, `{ pixelate: 2..200 }`, `{ median: 3..15 odd }`, `{ trim: 0..255 }`,
`{ pixelateFaces: 2..200 }`, `{ blurFaces: 1..2000 }`. Names alone (`"blur"`, `"pixelate"`, …) use the
server's default strength; brightness, contrast, saturation, hue, gamma and tint need a value. A server
without a face detector answers face effects with 501. `effect(spec)` gives one effect as URL text.

### Overlays and watermarks (imagepp 0.9+)

```js
img.url(id, { transformation: { width: 800, overlay: { image: "brand-logo", gravity: "south_east", opacity: 60, relativeWidth: 0.2, x: 0.03, y: 0.03 } } });
// → …/img/w_800/l_brand-logo,g_south_east,x_0.03,y_0.03,w_0.2,o_60/<id>
img.url(id, { transformation: { overlay: { text: "© Araham, 2026", font: "arial", size: 36, bold: true, color: "white", shadow: true, gravity: "south" } } });
img.url(id, { transformation: { overlay: { image: "brand-logo", tiled: true, angle: -30, opacity: 40, relativeWidth: 0.15 } } });
img.url(id, { transformation: { overlay: [{ image: "logo", gravity: "north_west" }, { text: "SALE", color: "red", gravity: "south_east" }] } });
```

Overlay options: `image` (an image id) or `text`, `font` (`arial helvetica verdana sans times georgia
serif courier mono monospace`), `size` (4–500), `bold`, `italic`, `gravity` (`center` and the 8
compass points), `x` / `y` (whole pixels, or a fraction like `0.03`), `width` (pixels) or
`relativeWidth` (0–1 of the picture), `opacity` (0–100), `angle`, `tiled`, `blend` (`multiply`,
`screen`), `color` (text colour; on an image layer it recolours a one-colour logo, e.g. `{ image:
"brand-logo", color: "white" }`, imagepp 0.10+), and for text `shadow`, `outline: { width, color }`. Any text works: it is
encoded for you, and URLs are percent-encoded for the wire (`encodePath`). `layer(options)` gives one
layer component (for `saveWatermark`). `noWatermark: true` adds `fl_no_watermark` (works only in a URL
signed by an admin app).

Editor hints come from JSDoc comments. MIT.
