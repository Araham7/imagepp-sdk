import { test } from "node:test";
import assert from "node:assert/strict";
import { imageppLoader, nextImageUrl, imageUrl, transformation } from "../src/index.js";
import { imageppLoader as fromSubpath } from "../src/next.js";

const B = "https://img.example.com";
const L = imageppLoader({ baseUrl: B + "/" });

test("next loader: an id at Next's width, never enlarged, best format", () => {
  assert.equal(fromSubpath, imageppLoader);
  assert.equal(L({ src: "6MnvYGd8DY5TxWy_", width: 640 }), `${B}/img/w_640,c_limit,f_auto,q_auto/6MnvYGd8DY5TxWy_`);
  assert.equal(L({ src: "6MnvYGd8DY5TxWy_", width: 1080, quality: 60 }), `${B}/img/w_1080,c_limit,f_auto,q_60/6MnvYGd8DY5TxWy_`);
  // the URL changes with the width (Next warns in development when it doesn't)
  assert.notEqual(L({ src: "abc", width: 16 }), L({ src: "abc", width: 32 }));
});

test("next loader: version, own transformation, height kept in shape, dpr dropped", () => {
  assert.equal(L({ src: "v3/abc", width: 320 }), `${B}/img/v3/w_320,c_limit,f_auto,q_auto/abc`);
  assert.equal(L({ src: "c_fill,w_800,h_600,g_face/abc", width: 400 }), `${B}/img/w_400,c_fill,h_300,g_face,f_auto,q_auto/abc`);
  assert.equal(
    L({ src: "e_grayscale/e_blur:300/abc", width: 64 }),
    `${B}/img/w_64,e_grayscale,e_blur:300,c_limit,f_auto,q_auto/abc`,
  );
  assert.equal(L({ src: "w_100,dpr_2.0,f_webp,q_50/abc", width: 256, quality: 90 }), `${B}/img/w_256,f_webp,q_50,c_limit/abc`);
});

test("next loader: layers, named transformations, mappings, initials", () => {
  const logo = transformation({ width: 800, overlay: { image: "logo", gravity: "south_east" } });
  assert.equal(L({ src: `${logo}/abc`, width: 1200 }), `${B}/img/w_1200,c_limit,f_auto,q_auto/l_logo,g_south_east/abc`);
  // t_<name> decides crop, format and quality itself (only the width and an explicit quality are added)
  assert.equal(L({ src: "t_card/abc", width: 640 }), `${B}/img/w_640,t_card/abc`);
  assert.equal(L({ src: "t_card/abc", width: 640, quality: 80 }), `${B}/img/w_640,t_card,q_80/abc`);
  assert.equal(
    L({ src: "@shop/products/shoe 12.jpg", width: 400 }),
    `${B}/img/w_400,c_limit,f_auto,q_auto/@shop/products/shoe%2012.jpg`,
  );
  assert.equal(L({ src: "initials:Ana Roy", width: 96 }), `${B}/img/w_96,c_limit,f_auto,q_auto/initials:Ana%20Roy`);
  const text = transformation({ overlay: { text: "50% off", font: "arial", size: 40 } });
  assert.match(L({ src: `${text}/abc`, width: 300 }), /\/l_text:arial_40:50%25%20off\/abc$/);
});

test("next loader: full imagepp URLs on the same base, others unchanged", () => {
  const full = imageUrl(B, "abc", { version: 2, transformation: { width: 50, effect: "sepia" } });
  assert.equal(L({ src: full, width: 750 }), `${B}/img/v2/w_750,e_sepia,c_limit,f_auto,q_auto/abc`);
  for (const src of ["/logo.png", "/_next/static/media/a.png", "https://other.example.com/a.jpg", "data:image/png;base64,AA"])
    assert.equal(L({ src, width: 100 }), src);
  const strict = imageppLoader({ baseUrl: B, others: "error" });
  assert.throws(() => strict({ src: "/logo.png", width: 100 }), /not an imagepp image/);
});

test("next loader: options and errors", () => {
  const webp = imageppLoader({ baseUrl: B, format: "webp", crop: null, quality: 70, transformation: { effect: "sharpen" } });
  assert.equal(webp({ src: "abc", width: 828 }), `${B}/img/w_828,e_sharpen,f_webp,q_70/abc`);
  const bare = imageppLoader({ baseUrl: B, format: null, crop: null, quality: null });
  assert.equal(bare({ src: "abc", width: 828 }), `${B}/img/w_828/abc`);
  const wm = imageppLoader({ baseUrl: B, transformation: "q_60/l_logo,g_north_west" });
  assert.equal(wm({ src: "q_40/abc", width: 10 }), `${B}/img/w_10,q_40,c_limit,f_auto/l_logo,g_north_west/abc`);
  assert.throws(() => imageppLoader({ baseUrl: "img.example.com" }), /baseUrl/);
  assert.throws(() => imageppLoader({ baseUrl: B, format: "gif" }), /format/);
  assert.throws(() => L({ src: "abc", width: 0 }), /width/);
  assert.throws(() => L({ src: "w_100/not an id!", width: 10 }), /no image id/);
  assert.throws(() => L({ src: `${B}/img/s--abc--/w_100/abc`, width: 10 }), /signed/);
  assert.throws(() => L({ src: "abc", width: 10, quality: 101 }), /quality/);
  assert.equal(nextImageUrl({ baseUrl: B }, { src: "abc", width: 5 }), `${B}/img/w_5,c_limit,f_auto,q_auto/abc`);
});
