import { test } from "node:test";
import assert from "node:assert/strict";
import { fileKind, gifFrames, sniffType, validateFile, webpAnimated } from "../src/upload.js";
import { serverThumb } from "../src/widget.js";
import { defaultLabels } from "../src/labels.js";

// a 1x1 GIF with `n` frames (each: graphic control extension + image descriptor + LZW data)
function gif(n) {
  const head = [0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 1, 0, 1, 0, 0x80, 0, 0, 0, 0, 0, 255, 255, 255];
  const frame = [0x21, 0xf9, 4, 0, 10, 0, 0, 0, 0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0, 2, 2, 0x44, 0x01, 0];
  const bytes = [...head];
  for (let i = 0; i < n; i++) bytes.push(...frame);
  bytes.push(0x3b);
  return new Uint8Array(bytes);
}
// a VP8X WebP header; `animated` sets the animation flag
function webp(animated) {
  const b = new Uint8Array(40);
  const put = (i, s) => [...s].forEach((c, k) => (b[i + k] = c.charCodeAt(0)));
  put(0, "RIFF");
  put(8, "WEBP");
  put(12, "VP8X");
  b[20] = animated ? 0x02 : 0x10;
  return b;
}
const blob = (bytes, type = "", name = "f") => Object.assign(new Blob([bytes], { type }), { name });

test("gifFrames counts frames by walking the GIF blocks", () => {
  assert.equal(gifFrames(gif(1)), 1);
  assert.equal(gifFrames(gif(7)), 7);
  assert.equal(gifFrames(new Uint8Array([1, 2, 3])), 0);
  assert.equal(gifFrames(gif(3).slice(0, 40)), 1, "a cut file counts what it has");
});

test("webpAnimated reads the VP8X animation flag", () => {
  assert.equal(webpAnimated(webp(true)), true);
  assert.equal(webpAnimated(webp(false)), false);
  assert.equal(webpAnimated(new Uint8Array(10)), false);
});

test("sniffType knows PDFs; fileKind sorts images, animations and PDFs", async () => {
  const pdf = blob(new TextEncoder().encode("%PDF-1.4\n%..."), "application/pdf", "a.pdf");
  assert.equal(await sniffType(pdf), "application/pdf");
  assert.deepEqual(await fileKind(pdf, "application/pdf"), { kind: "pdf" });
  assert.deepEqual(await fileKind(blob(gif(1)), "image/gif"), { kind: "image" });
  assert.deepEqual(await fileKind(blob(gif(4)), "image/gif"), { kind: "animation", frames: 4 });
  assert.deepEqual(await fileKind(blob(webp(true)), "image/webp"), { kind: "animation" });
  assert.deepEqual(await fileKind(blob(webp(false)), "image/webp"), { kind: "image" });
});

test("validateFile: PDFs need no decoding; animations report their kind; accept still rules", async () => {
  const decode = async () => ({ width: 1, height: 1, close() {} });
  const pdf = blob(new TextEncoder().encode("%PDF-1.7\n"), "application/pdf", "doc.pdf");
  const noPdf = await validateFile(pdf, {}, defaultLabels, { decode });
  assert.equal(noPdf.ok, false, "PDF refused unless accepted");
  const okPdf = await validateFile(pdf, { accept: ["image/*", "application/pdf"] }, defaultLabels, {
    decode: () => assert.fail("a PDF is never decoded in the browser"),
  });
  assert.equal(okPdf.ok, true);
  assert.equal(okPdf.kind, "pdf");
  assert.equal(okPdf.image, null);
  const anim = await validateFile(blob(gif(5), "image/gif", "a.gif"), { accept: ["image/gif"] }, defaultLabels, { decode });
  assert.equal(anim.ok && anim.kind, "animation");
  assert.equal(anim.frames, 5);
  const still = await validateFile(blob(gif(1), "image/gif", "s.gif"), { accept: ["image/gif"] }, defaultLabels, { decode });
  assert.equal(still.ok && still.kind, "image");
});

test("serverThumb: page 1 of an uploaded file, small", () => {
  assert.equal(serverThumb({ url: "https://img.example.com/img/abc_DEF-123" }, 120), "https://img.example.com/img/pg_1,w_120/abc_DEF-123");
  assert.equal(serverThumb({}), "");
  assert.equal(serverThumb({ url: "https://x/elsewhere" }), "");
});

test("labels for animations and PDFs", () => {
  assert.match(defaultLabels.animationAsIs, /every frame/);
  assert.equal(defaultLabels.pdfPages(1), "PDF, 1 page");
  assert.equal(defaultLabels.pdfPages(3), "PDF, 3 pages");
});
