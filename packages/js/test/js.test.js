import { test } from "node:test";
import assert from "node:assert/strict";
import {
  transformation,
  imageUrl,
  deliveryPath,
  initialsUrl,
  srcSet,
  dprSrcSet,
  createImagepp,
  isImageId,
  layer,
  encodePath,
  effect,
  spriteUrl,
  spriteVttUrl,
  parseSpriteVtt,
  spriteCueAt,
  spriteCueStyle,
  waveformDataUrl,
  subtitlesUrl,
  chaptersUrl,
  parseVtt,
  activeCues,
  readChapters,
  chapterAt,
  readWaveform,
  waveformBars,
  plainCueText,
} from "../src/index.js";

const B = "https://img.example.com";

test("transformation text", () => {
  assert.equal(
    transformation({ width: 96, height: 96, crop: "thumb", gravity: "face", radius: "max", format: "auto" }),
    "w_96,h_96,c_thumb,g_face,r_max,f_auto",
  );
  assert.equal(
    transformation({ border: { width: 4, color: "#ff8800" }, background: "transparent", effect: { blur: 300 } }),
    "bo_4_ff8800,b_transparent,e_blur:300",
  );
  assert.equal(transformation({ width: "auto", dpr: 2 }), "w_auto,dpr_2.0");
  assert.equal(transformation({ width: { auto: 400 }, dpr: 1.5 }), "w_auto:400,dpr_1.5");
  assert.equal(transformation({ named: "avatar", width: 64 }), "t_avatar,w_64");
  assert.equal(
    transformation({ quality: 80, defaultImage: "fallback-1", color: "rgb:fff", raw: "e_grayscale" }),
    "co_rgb:fff,q_80,d_fallback-1,e_grayscale",
  );
  assert.equal(transformation(), "");
});

test("bad options throw", () => {
  assert.throws(() => transformation({ width: 0 }), RangeError);
  assert.throws(() => transformation({ width: 1.5 }), RangeError);
  assert.throws(() => transformation({ quality: 101 }), RangeError);
  assert.throws(() => transformation({ border: { width: 2, color: "nope" } }), RangeError);
  assert.throws(() => transformation({ dpr: 5 }), RangeError);
  assert.throws(() => transformation({ named: "Bad Name" }), RangeError);
  assert.throws(() => transformation({ raw: "a/b" }), RangeError);
});

test("ids", () => {
  assert.ok(isImageId("q3ZtV0b-8kLx_2Pa") && isImageId("user-42"));
  assert.ok(!isImageId("v3") && !isImageId("a/b") && !isImageId("") && !isImageId("x".repeat(65)));
});

test("urls", () => {
  assert.equal(imageUrl(B + "/", "abc"), "https://img.example.com/img/abc");
  assert.equal(imageUrl(B, "abc", { version: 3, transformation: { width: 200 } }), "https://img.example.com/img/v3/w_200/abc");
  assert.equal(deliveryPath("abc", { transformation: "w_200,c_fill" }), "w_200,c_fill/abc");
  assert.throws(() => imageUrl("img.example.com", "abc"), TypeError);
  assert.throws(() => imageUrl(B, "../etc"), RangeError);
  assert.throws(() => imageUrl(B, "abc", { version: 0 }), RangeError);
  assert.throws(() => imageUrl(B, "abc", { transformation: "w_1//x" }), RangeError); // components may not be empty
});

test("initials", () => {
  assert.equal(initialsUrl(B, "Ada Lovelace"), "https://img.example.com/img/initials:Ada%20Lovelace");
  assert.equal(
    initialsUrl(B, "अरहम", { width: 64, radius: "max" }),
    "https://img.example.com/img/w_64,r_max/initials:%E0%A4%85%E0%A4%B0%E0%A4%B9%E0%A4%AE",
  );
  assert.throws(() => initialsUrl(B, "  "), RangeError);
});

test("srcset", () => {
  assert.equal(
    srcSet(B, "abc", [320, 640], { width: 320, height: 160, crop: "fill", format: "auto" }),
    "https://img.example.com/img/w_320,h_160,c_fill,f_auto/abc 320w, https://img.example.com/img/w_640,h_320,c_fill,f_auto/abc 640w",
  );
  assert.equal(
    dprSrcSet(B, "abc", { width: 96, height: 96, crop: "fill" }),
    "https://img.example.com/img/w_96,h_96,c_fill/abc 1x, https://img.example.com/img/w_96,h_96,c_fill,dpr_2.0/abc 2x, https://img.example.com/img/w_96,h_96,c_fill,dpr_3.0/abc 3x",
  );
  assert.equal(
    dprSrcSet(B, "abc", "t_avatar", [1, 2]),
    "https://img.example.com/img/t_avatar/abc 1x, https://img.example.com/img/t_avatar,dpr_2.0/abc 2x",
  );
});

test("createImagepp binds the base url", () => {
  const img = createImagepp({ baseUrl: B });
  assert.equal(img.url("abc", { transformation: "t_avatar" }), "https://img.example.com/img/t_avatar/abc");
  assert.equal(img.initials("Ada"), "https://img.example.com/img/initials:Ada");
});

test("overlays: image and text layers (imagepp 0.9)", () => {
  assert.equal(
    transformation({
      width: 800,
      overlay: { image: "brand-logo", gravity: "south_east", opacity: 60, relativeWidth: 0.2, x: 0.03, y: 0.03 },
    }),
    "w_800/l_brand-logo,g_south_east,x_0.03,y_0.03,w_0.2,o_60",
  );
  assert.equal(
    layer({
      text: "© Araham, 2026/27 + 100%",
      font: "Arial",
      size: 36,
      bold: true,
      color: "white",
      shadow: true,
      gravity: "south",
    }),
    "l_text:arial_36_bold:%C2%A9%20Araham%2C%202026%2F27%20%2B%20100%25,co_white,e_shadow,g_south",
  );
  assert.equal(
    layer({ image: "logo", tiled: true, angle: -30, opacity: 40, relativeWidth: 0.15 }),
    "l_logo,w_0.15,o_40,a_-30,fl_tiled",
  );
  assert.equal(layer({ image: "logo", width: 120, x: -10, y: 20, blend: "multiply" }), "l_logo,x_-10,y_20,w_120,e_multiply");
  assert.equal(
    layer({ text: "x", outline: { width: 2, color: "000" }, italic: true, font: "times" }),
    "l_text:times_32_italic:x,bo_2_000",
  );
  assert.equal(layer({ image: "logo", relativeWidth: 1 }), "l_logo,w_1.0");
  assert.equal(
    transformation({ overlay: [{ image: "a" }, { text: "SALE", color: "red", gravity: "north_east" }] }),
    "l_a/l_text:arial_32:SALE,co_red,g_north_east",
  );
  assert.equal(transformation({ width: 200, noWatermark: true }), "fl_no_watermark,w_200");
  assert.throws(() => layer({}), RangeError);
  assert.throws(() => layer({ image: "a", text: "b" }), RangeError);
  assert.equal(layer({ image: "a", color: "red" }), "l_a,co_red");
  assert.throws(() => layer({ image: "a", shadow: true }), RangeError);
  assert.throws(() => layer({ text: "x", font: "comic" }), RangeError);
  assert.throws(() => layer({ text: "x", size: 501 }), RangeError);
  assert.throws(() => layer({ text: "a\nb" }), RangeError);
  assert.throws(() => layer({ text: "x".repeat(201) }), RangeError);
  assert.throws(() => layer({ image: "a", opacity: 101 }), RangeError);
  assert.throws(() => layer({ image: "a", relativeWidth: 1.5 }), RangeError);
  assert.throws(() => layer({ image: "a", x: 1.5 }), RangeError);
  assert.throws(() => layer({ image: "a", gravity: "face" }), RangeError);
  assert.throws(() => transformation({ overlay: [1, 2, 3, 4, 5, 6].map(() => ({ image: "a" })) }), RangeError);
});

test("URLs carry layers percent-encoded for the wire", () => {
  const t = { overlay: { text: "Hi there, 100%", gravity: "south" } };
  assert.equal(deliveryPath("abc", { transformation: t }), "l_text:arial_32:Hi%20there%2C%20100%25,g_south/abc");
  assert.equal(imageUrl(B, "abc", { transformation: t }), `${B}/img/l_text:arial_32:Hi%2520there%252C%2520100%2525,g_south/abc`);
  assert.equal(encodePath("w_200,c_fill/abc"), "w_200,c_fill/abc", "ordinary paths are unchanged");
  assert.equal(encodePath("a b+c/ä"), "a%20b%2Bc/%C3%A4");
  assert.equal(imageUrl(B, "abc", { transformation: "w_400/l_logo,g_south_east" }), `${B}/img/w_400/l_logo,g_south_east/abc`);
  assert.throws(() => imageUrl(B, "abc", { transformation: "w_400//l_logo" }), RangeError);
  // srcset / dpr: options go into the base component, never into a layer
  const set = dprSrcSet(B, "abc", "l_logo,g_south_east", [1, 2]);
  assert.ok(set.includes("/img/dpr_2.0/l_logo,g_south_east/abc 2x"), set);
  const set2 = dprSrcSet(B, "abc", "w_96/l_logo", [2]);
  assert.ok(set2.includes("/img/w_96,dpr_2.0/l_logo/abc 2x"), set2);
});

test("effects, angle, new crops, blurred pad, logo colour (imagepp 0.10)", () => {
  assert.equal(
    transformation({ effects: ["sepia", { vignette: 60 }, { brightness: -10 }] }),
    "e_sepia,e_vignette:60,e_brightness:-10",
  );
  assert.equal(
    transformation({ effects: ["autoContrast", "pixelateFaces", { blurFaces: 800 }] }),
    "e_auto_contrast,e_pixelate_faces,e_blur_faces:800",
  );
  assert.equal(transformation({ effects: [{ tint: { amount: 40, color: "ff8800" } }] }), "e_tint:40:ff8800");
  assert.equal(transformation({ effect: "grayscale" }), "e_grayscale");
  assert.equal(transformation({ effect: { blur: 300 } }), "e_blur:300");
  assert.equal(transformation({ angle: -90 }), "a_-90");
  assert.equal(transformation({ width: 500, crop: "limit" }), "w_500,c_limit");
  assert.equal(transformation({ width: 400, height: 400, crop: "lfill", gravity: "face" }).includes("c_lfill"), true);
  assert.equal(transformation({ width: 800, height: 800, crop: "pad", background: "blurred" }), "w_800,h_800,c_pad,b_blurred");
  assert.equal(
    transformation({ width: 800, height: 800, crop: "pad", background: { blurred: 200 } }),
    "w_800,h_800,c_pad,b_blurred:200",
  );
  assert.equal(
    transformation({ overlay: { image: "brand-logo", color: "white" } })
      .split("/")
      .pop(),
    "l_brand-logo,co_white",
  );
  for (const bad of [
    { effects: ["sepia", "sepia"] },
    { effects: ["sepia", "negate", "grayscale", "autoContrast", "trim", "median"] },
    { effects: [{ brightness: 200 }] },
    { effects: ["hue"] },
    { effects: [{ median: 4 }] },
    { effects: ["sepiaa"] },
    { effects: [{ sepia: 3 }] },
    { angle: 400 },
    { overlay: { image: "logo", shadow: true } },
  ])
    assert.throws(() => transformation(bad), RangeError, JSON.stringify(bad));
});

test("pages, PDF density, animations (imagepp 0.11)", () => {
  assert.equal(transformation({ page: 2, density: 300, format: "png" }), "dn_300,pg_2,f_png");
  assert.equal(transformation({ width: 240, format: "gif" }), "w_240,f_gif");
  assert.equal(transformation({ animated: true, width: 240, format: "auto" }), "fl_animated,w_240,f_auto");
  assert.equal(transformation({ animated: true, noWatermark: true }), "fl_animated.no_watermark");
  assert.equal(transformation({ page: 3, width: 100, format: "jpg" }), "w_100,pg_3,f_jpg");
  for (const bad of [
    { page: 0 },
    { page: 10001 },
    { page: 1.5 },
    { density: 35 },
    { density: 601 },
    { animated: true, page: 2 },
    { animated: true, format: "jpg" },
    { animated: true, format: "avif" },
  ])
    assert.throws(() => transformation(bad), RangeError, JSON.stringify(bad));
  assert.equal(
    imageUrl("http://x", "AbCdEfGh12345678", { transformation: { page: 2, width: 300, format: "jpg" } }),
    "http://x/img/w_300,pg_2,f_jpg/AbCdEfGh12345678",
  );
});

test("video and sound options (imagepp 0.19)", () => {
  assert.equal(
    transformation({ width: 640, startOffset: 1.5, duration: 10, format: "mp4", quality: 70 }),
    "w_640,so_1.5,du_10,f_mp4,q_70",
  );
  assert.equal(transformation({ height: 360, videoCodec: "vp9", bitRate: 800000, fps: 24, format: "webm" }), "h_360,vc_vp9,br_800k,fps_24,f_webm");
  assert.equal(transformation({ format: "mp3", bitRate: "96k", mute: false, volume: 50 }), "br_96k,e_volume:50,f_mp3");
  assert.equal(transformation({ mute: true, endOffset: 4, width: 320 }), "w_320,eo_4,ac_none");
  assert.equal(transformation({ waveform: true, width: 800, height: 120, color: "4f46e5", format: "png" }), "fl_waveform,w_800,h_120,co_4f46e5,f_png");
  assert.equal(transformation({ streaming: "hls", overlay: { image: "logo", gravity: "south_east" } }), "sp_hls/l_logo,g_south_east");
  assert.equal(transformation({ bitRate: 2000000 }), "br_2m");
  for (const bad of [
    { duration: 0 },
    { startOffset: -1 },
    { videoCodec: "xvid" },
    { bitRate: 1000 },
    { bitRate: "fast" },
    { fps: 0 },
    { fps: 61 },
    { volume: 500 },
    { streaming: "rtmp" },
    { streaming: "hls", format: "mp4" },
  ])
    assert.throws(() => transformation(bad), RangeError, JSON.stringify(bad));
  const img = createImagepp({ baseUrl: "https://img.example.com/" });
  assert.equal(img.poster("clip", { width: 640, startOffset: 2 }), "https://img.example.com/img/w_640,so_2,f_jpg/clip");
  assert.equal(img.poster("clip", "w_320,c_fill"), "https://img.example.com/img/w_320,c_fill,f_jpg/clip");
  assert.equal(img.poster("clip", { format: "webp" }, 3), "https://img.example.com/img/v3/f_webp/clip");
  assert.throws(() => img.poster("clip", { format: "mp4" }), RangeError);
  assert.equal(img.waveform("song", { width: 600, height: 100 }), "https://img.example.com/img/fl_waveform,w_600,h_100,f_png/song");
  assert.equal(img.stream("clip"), "https://img.example.com/img/sp_hls/clip");
  assert.equal(img.stream("clip", "dash", { duration: 30 }), "https://img.example.com/img/du_30,sp_dash/clip");
});

test("upload mapping URLs (imagepp 0.20)", () => {
  const img = createImagepp({ baseUrl: "https://img.example.com" });
  assert.equal(img.mapped("shop", "products/shoe 1.jpg"), "https://img.example.com/img/@shop/products/shoe%201.jpg");
  assert.equal(img.mapped("shop", "/a/b.png", { width: 400, format: "auto" }), "https://img.example.com/img/w_400,f_auto/@shop/a/b.png");
  for (const [m, p] of [["Shop", "a.jpg"], ["shop", ""], ["shop", "a/../b.jpg"], ["shop", "a//b.jpg"]])
    assert.throws(() => img.mapped(m, p), RangeError, `${m} ${p}`);
});

test("timeline pictures: sprite sheet + WebVTT (imagepp 0.22)", () => {
  const img = createImagepp({ baseUrl: B });
  assert.equal(img.sprite("clip"), "https://img.example.com/img/fl_sprite/clip");
  assert.equal(
    spriteUrl(B, "clip", { width: 120, quality: 60, format: "webp" }, 2),
    "https://img.example.com/img/v2/fl_sprite,w_120,q_60,f_webp/clip",
  );
  assert.equal(img.spriteVtt("clip", { width: 120 }), "https://img.example.com/img/fl_sprite,w_120,f_vtt/clip");
  assert.equal(spriteVttUrl(B, "clip", {}, 3), "https://img.example.com/img/v3/fl_sprite,f_vtt/clip");
  for (const bad of [{ width: 20 }, { width: 481 }, { quality: 0 }, { format: "gif" }])
    assert.throws(() => spriteUrl(B, "clip", bad), RangeError);
  const vtt = [
    "WEBVTT",
    "",
    "00:00:00.000 --> 00:00:01.000",
    "https://img.example.com/img/v1/fl_sprite/clip#xywh=0,0,160,120",
    "",
    "00:00:01.000 --> 00:00:02.000",
    "/img/v1/fl_sprite/clip#xywh=160,0,160,120",
    "",
  ].join("\n");
  const s = parseSpriteVtt(vtt, "https://img.example.com/img/fl_sprite,f_vtt/clip");
  assert.equal(s.url, "https://img.example.com/img/v1/fl_sprite/clip");
  assert.equal(s.cues.length, 2);
  assert.deepEqual([s.width, s.height], [320, 120]);
  assert.equal(spriteCueAt(s, 1.4).x, 160);
  assert.equal(spriteCueAt(s, 99).x, 160);
  const st = spriteCueStyle(s, spriteCueAt(s, 0.2), 80);
  assert.deepEqual([st.width, st.height, st.backgroundSize, st.backgroundPosition], ["80px", "60px", "160px 60px", "0px 0px"]);
  assert.equal(parseSpriteVtt("not a vtt"), null);
});

test("waveform data, subtitles and chapters (imagepp 0.24)", () => {
  const img = createImagepp({ baseUrl: B });
  assert.equal(img.waveformData("song"), "https://img.example.com/img/fl_waveform,f_json/song");
  assert.equal(waveformDataUrl(B, "song", { points: 1200 }, 2), "https://img.example.com/img/v2/fl_waveform,f_json,w_1200/song");
  for (const bad of [{ points: 8 }, { points: 4001 }, { points: 1.5 }]) assert.throws(() => waveformDataUrl(B, "song", bad), RangeError);
  assert.equal(img.subtitles("clip"), "https://img.example.com/img/fl_subtitles/clip");
  assert.equal(subtitlesUrl(B, "clip", "hi-sdh"), "https://img.example.com/img/fl_subtitles:hi-sdh/clip");
  assert.throws(() => subtitlesUrl(B, "clip", "Hindi!"), RangeError);
  assert.equal(img.chapters("clip"), "https://img.example.com/img/fl_chapters/clip");
  assert.equal(chaptersUrl(B, "clip", { format: "json" }), "https://img.example.com/img/fl_chapters,f_json/clip");
  assert.throws(() => chaptersUrl(B, "clip", { format: "srt" }), RangeError);

  const cues = parseVtt("\uFEFFWEBVTT\r\n\r\nintro\r\n00:00:02.000 --> 00:00:03.000 align:start\r\nTwo\r\n\r\n00:00.500 --> 00:02.500\r\n<v Ana>Hello</v> &amp; bye\r\n");
  assert.deepEqual(
    cues.map((c) => [c.start, c.end, c.id, c.text]),
    [
      [0.5, 2.5, "", "Hello & bye"],
      [2, 3, "intro", "Two"],
    ],
  );
  assert.equal(parseVtt("WEBVTT\n\n00:00.000 --> 00:01.000\n<b>x</b>\n", { plain: false })[0].text, "<b>x</b>");
  assert.deepEqual(parseVtt("not vtt"), []);
  assert.deepEqual(activeCues(cues, 2.2).map((c) => c.text), ["Hello & bye", "Two"]);
  assert.equal(plainCueText("<i>a</i> &lt;b&gt;"), "a <b>");
  const ch = readChapters({ chapters: [{ start: 5, end: 9, title: "B" }, { start: 0, end: 5, title: "A" }, { title: "bad" }] });
  assert.deepEqual(ch.map((c) => c.title), ["A", "B"]);
  assert.equal(chapterAt(ch, 6).title, "B");
  assert.equal(chapterAt(ch, -1), null);

  const w = readWaveform({ version: 2, channels: 1, bits: 8, data: [-10, 20, -64, 32, 0, 0] });
  assert.equal(w.length, 3);
  assert.ok(Math.abs(w[1] - 0.9) < 1e-6 && Math.abs(w[0] - 0.9 * (20 / 64)) < 1e-6 && w[2] === 0, String(w));
  assert.equal(readWaveform({ bits: 8, data: [-128, 127] }, { normalize: false })[0], 1);
  assert.equal(readWaveform({ data: [] }), null);
  assert.deepEqual([...waveformBars(new Float32Array([0.1, 0.5, 0.2, 0.9]), 2)].map((x) => Math.round(x * 10)), [5, 9]);
});
