import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ImageppProvider, MediaLibraryButton, MediaLibrary, mediaLibraryUrl, readLibraryMessage } from "../src/index.js";

const B = "https://img.example.com";

test("mediaLibraryUrl: popup and inline", () => {
  assert.equal(mediaLibraryUrl(B + "/", {}, "https://shop.example"), `${B}/admin/embed?origin=https%3A%2F%2Fshop.example`);
  const u = new URL(
    mediaLibraryUrl(B, { multiple: true, kind: "video", folder: "p", videoTransformation: "h_720,f_mp4", maxFiles: 5, transformation: "" },
      "https://shop.example"),
  );
  assert.equal(u.searchParams.get("multiple"), "1");
  assert.equal(u.searchParams.get("kind"), "video");
  assert.equal(u.searchParams.get("folder"), "p");
  assert.equal(u.searchParams.get("videoTransformation"), "h_720,f_mp4");
  assert.equal(u.searchParams.get("max"), "5");
  assert.equal(u.searchParams.has("transformation"), false);
  assert.equal(u.searchParams.has("mode"), false);
  const inline = mediaLibraryUrl(B, {}, "https://shop.example", "tok/+=");
  assert.ok(inline.includes("mode=inline"));
  assert.ok(inline.endsWith("#token=tok%2F%2B%3D"));
  assert.throws(() => mediaLibraryUrl("", {}, "x"), /server/);
});

test("readLibraryMessage: only our server and our window", () => {
  const win = {};
  const assets = [{ id: "a" }];
  assert.deepEqual(readLibraryMessage({ origin: B, source: win, data: { type: "imagepp:select", assets } }, B, win), { type: "select", assets });
  assert.deepEqual(readLibraryMessage({ origin: B, source: win, data: { type: "imagepp:close" } }, B, win), { type: "close" });
  assert.equal(readLibraryMessage({ origin: "https://evil.example", source: win, data: { type: "imagepp:close" } }, B, win), null);
  assert.equal(readLibraryMessage({ origin: B, source: {}, data: { type: "imagepp:close" } }, B, win), null);
  assert.equal(readLibraryMessage({ origin: B, source: win, data: { type: "imagepp:select", assets: "x" } }, B, win), null);
  assert.equal(readLibraryMessage({ origin: B, source: win, data: { type: "other" } }, B, win), null);
  assert.equal(readLibraryMessage({ origin: B, source: win, data: { type: "imagepp:close" } }, B, null), null);
});

test("<MediaLibraryButton> renders a button; <MediaLibrary> waits for its token", () => {
  const html = renderToStaticMarkup(h(ImageppProvider, { baseUrl: B }, h(MediaLibraryButton, { className: "pick" }, "Pick")));
  assert.match(html, /^<button type="button" class="pick" aria-haspopup="dialog" aria-expanded="false" data-imagepp-library="">Pick<\/button>$/);
  const def = renderToStaticMarkup(h(ImageppProvider, { baseUrl: B }, h(MediaLibraryButton)));
  assert.match(def, />Choose from the library</);
  const inline = renderToStaticMarkup(h(ImageppProvider, { baseUrl: B }, h(MediaLibrary, { getToken: () => "t", height: 500 })));
  assert.match(inline, /aria-busy="true"/);
  assert.match(inline, /height:500px/);
});
