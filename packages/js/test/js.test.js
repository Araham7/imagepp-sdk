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
  assert.throws(() => imageUrl(B, "abc", { transformation: "w_1/x" }), RangeError);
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
