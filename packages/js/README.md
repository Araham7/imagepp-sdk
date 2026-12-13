# @imagepp/js

Build [imagepp](https://github.com/Araham7/imagepp) image URLs: transformations, responsive `srcset`,
initials avatars. Browser + Node, ES modules, no dependencies, **no secrets** (signing is in `@imagepp/node`).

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

Options: `width` (number, `"auto"`, `{ auto: 400 }`), `height`, `crop` (`scale fill fit thumb pad crop`),
`gravity` (`face faces auto center north … south_west`), `radius` (number or `"max"`), `border`,
`background`, `color`, `effect` (`"grayscale"` or `{ blur }`), `dpr` (1–4 or `"auto"`), `format`
(`jpg png webp avif auto`), `quality`, `defaultImage`, `named`, `raw`. Bad values throw `RangeError`.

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
`screen`), and for text `color`, `shadow`, `outline: { width, color }`. Any text works: it is
encoded for you, and URLs are percent-encoded for the wire (`encodePath`). `layer(options)` gives one
layer component (for `saveWatermark`). `noWatermark: true` adds `fl_no_watermark` (works only in a URL
signed by an admin app).

Editor hints come from JSDoc comments. MIT.
