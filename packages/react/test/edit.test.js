import { test } from "node:test";
import assert from "node:assert/strict";
import {
  EDIT_TOOLS,
  clearEdits,
  editBounds,
  editorSettings,
  emptyEdits,
  fromSource,
  hasTransparency,
  isMeaningful,
  pushEdit,
  redoEdit,
  strengthPixels,
  toSource,
  toolWidth,
  undoEdit,
} from "../src/edit.js";
import { rotatedSize } from "../src/crop.js";
import { needsRender, outputType } from "../src/upload.js";

const pen = (x) => ({ tool: "pen", color: "#f00", width: 4, points: [[x, 1]] });

test("editorSettings: true, false, tool lists, colours", () => {
  assert.equal(editorSettings(false), null);
  assert.equal(editorSettings(undefined), null);
  assert.deepEqual(editorSettings(true).tools, EDIT_TOOLS);
  assert.deepEqual(editorSettings({ tools: ["blur", "pen"] }).tools, ["blur", "pen"]);
  assert.deepEqual(editorSettings({ colors: ["#000"] }).colors, ["#000"]);
  assert.equal(editorSettings({ tools: [] }), null);
  assert.throws(() => editorSettings({ tools: ["pen", "lasso"] }), /unknown tool lasso/);
});

test("toSource / fromSource: every turn maps back and forth", () => {
  const W = 300;
  const H = 200;
  for (const r of [0, 90, 180, 270]) {
    const d = rotatedSize(W, H, r);
    for (const p of [
      [0, 0],
      [10, 20],
      [d.width, d.height],
      [d.width - 5, 3],
    ]) {
      const s = toSource(/** @type {any} */ (p), r, W, H);
      assert.ok(s[0] >= 0 && s[0] <= W && s[1] >= 0 && s[1] <= H, `inside the source ${r}`);
      assert.deepEqual(fromSource(s, r, W, H), p, `round trip at ${r}`);
    }
  }
  // turned 90° clockwise: the top-left of what you see was the bottom-left of the photo
  assert.deepEqual(toSource([0, 0], 90, W, H), [0, H]);
  // and the top-right was the top-left
  assert.deepEqual(toSource([H, 0], 90, W, H), [0, 0]);
  assert.deepEqual(toSource([0, 0], 180, W, H), [W, H]);
  assert.deepEqual(toSource([0, 0], 270, W, H), [W, 0]);
});

test("undo / redo / clear keep the order; a new edit clears redo", () => {
  let s = emptyEdits();
  s = pushEdit(s, pen(1));
  s = pushEdit(s, pen(2));
  s = pushEdit(s, pen(3));
  assert.equal(s.ops.length, 3);
  s = undoEdit(undoEdit(s));
  assert.deepEqual(
    s.ops.map((o) => o.points[0][0]),
    [1],
  );
  s = redoEdit(s);
  assert.deepEqual(
    s.ops.map((o) => o.points[0][0]),
    [1, 2],
  );
  s = pushEdit(s, pen(9));
  assert.equal(s.undone.length, 0, "a new edit drops what could be redone");
  assert.equal(redoEdit(s), s, "nothing to redo");
  s = clearEdits(s);
  assert.equal(s.ops.length, 0);
  s = redoEdit(redoEdit(s));
  assert.deepEqual(
    s.ops.map((o) => o.points[0][0]),
    [1, 2],
    "clear can be undone step by step",
  );
  assert.equal(undoEdit(emptyEdits()).ops.length, 0);
});

test("isMeaningful: clicks without a drag and empty text are dropped", () => {
  assert.ok(isMeaningful(pen(1)));
  assert.ok(!isMeaningful({ tool: "rect", from: [5, 5], to: [6, 6] }));
  assert.ok(isMeaningful({ tool: "rect", from: [5, 5], to: [50, 40] }));
  assert.ok(!isMeaningful({ tool: "arrow", from: [5, 5], to: [5, 6] }));
  assert.ok(!isMeaningful({ tool: "text", at: [0, 0], text: "   " }));
  assert.ok(isMeaningful({ tool: "text", at: [0, 0], text: "Hi" }));
  assert.equal(pushEdit(emptyEdits(), { tool: "rect", from: [1, 1], to: [1, 1] }).ops.length, 0);
});

test("sizes: tool widths from the slider, strength relative to the photo", () => {
  assert.equal(toolWidth("pen", 4), 4);
  assert.equal(toolWidth("highlighter", 4), 12);
  assert.equal(toolWidth("blur", 4), 24);
  assert.equal(toolWidth("text", 1), 12);
  assert.equal(strengthPixels("blur", 10, 1000, 800), 40);
  assert.equal(strengthPixels("pixelate", 6, 1000, 800), 50);
  assert.equal(strengthPixels("pixelate", 6, 4000, 3000), 200, "same look on a 4x bigger photo");
  assert.equal(strengthPixels("blur", 99, 1000, 800), 40, "clamped to 10");
});

test("transparency: erase without fill makes holes; JPEG output turns into PNG (or WebP)", () => {
  assert.ok(!hasTransparency([pen(1), { tool: "erase", mode: "rect", from: [0, 0], to: [9, 9], fill: "#fff" }]));
  assert.ok(hasTransparency([{ tool: "erase", mode: "rect", from: [0, 0], to: [9, 9], fill: null }]));
  assert.deepEqual(outputType(undefined, "image/jpeg", true), { type: "image/png", switched: true });
  assert.deepEqual(outputType(undefined, "image/webp", true), { type: "image/webp", switched: false });
  assert.deepEqual(outputType("image/jpeg", "image/webp", true), { type: "image/webp", switched: true });
  assert.deepEqual(outputType(undefined, "image/jpeg", false), { type: "image/jpeg", switched: false });
  assert.deepEqual(outputType(undefined, "image/gif", false), { type: "image/jpeg", switched: false });
});

test("needsRender: any edit means the photo is drawn again", () => {
  const img = { width: 100, height: 80 };
  assert.equal(needsRender(img, null, 0, {}), false);
  assert.equal(needsRender(img, null, 0, {}, []), false);
  assert.equal(needsRender(img, null, 0, {}, [pen(1)]), true);
});

test("editBounds covers the stroke and its width", () => {
  assert.deepEqual(
    editBounds({
      tool: "pen",
      width: 10,
      points: [
        [10, 10],
        [30, 20],
      ],
    }),
    [5, 5, 30, 20],
  );
  const t = editBounds({ tool: "text", at: [0, 0], size: 10, text: "abcd\nx" });
  assert.ok(t[2] >= 20 && t[3] >= 20);
});
