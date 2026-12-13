import { test } from "node:test";
import assert from "node:assert/strict";
import {
  MIN_CROP,
  changeAspect,
  clampCrop,
  initialCrop,
  normalizeRotation,
  outputSize,
  panCrop,
  resizeCrop,
  rotateCrop90,
  rotatedSize,
  roundCrop,
  setZoom,
  zoomCrop,
  zoomOf,
  applyRotation,
} from "../src/crop.js";

const inside = (c, W, H) => c.x >= -1e-9 && c.y >= -1e-9 && c.x + c.w <= W + 1e-9 && c.y + c.h <= H + 1e-9;
const near = (a, b, eps = 1e-6) => Math.abs(a - b) < eps;

test("initialCrop: biggest centred rectangle of the shape", () => {
  assert.deepEqual(initialCrop(400, 300), { x: 0, y: 0, w: 400, h: 300 });
  assert.deepEqual(initialCrop(400, 300, 1), { x: 50, y: 0, w: 300, h: 300 });
  const wide = initialCrop(400, 300, 16 / 9);
  assert.ok(near(wide.w, 400) && near(wide.h, 225) && near(wide.y, 37.5));
  const tall = initialCrop(300, 400, 16 / 9);
  assert.ok(near(tall.w, 300) && near(tall.h, 168.75));
  assert.throws(() => initialCrop(0, 10), RangeError);
});

test("rotation helpers", () => {
  assert.equal(normalizeRotation(-90), 270);
  assert.equal(normalizeRotation(450), 90);
  assert.deepEqual(rotatedSize(400, 300, 90), { width: 300, height: 400 });
  assert.deepEqual(rotatedSize(400, 300, 180), { width: 400, height: 300 });
  // the top-left corner of the crop goes to the top-right after a clockwise turn
  assert.deepEqual(rotateCrop90({ x: 10, y: 20, w: 100, h: 50 }, 400, 300), { x: 230, y: 10, w: 50, h: 100 });
});

test("panCrop stays inside the image", () => {
  const c = initialCrop(400, 300, 1);
  assert.deepEqual(panCrop(c, 1000, 1000, 400, 300), { x: 100, y: 0, w: 300, h: 300 });
  assert.deepEqual(panCrop(c, -1000, 0, 400, 300), { x: 0, y: 0, w: 300, h: 300 });
  const small = { x: 10, y: 10, w: 50, h: 50 };
  assert.deepEqual(panCrop(small, 5, -3, 400, 300), { x: 15, y: 7, w: 50, h: 50 });
});

test("zoomCrop: around the centre or a point, keeps the shape, limited", () => {
  const c = initialCrop(400, 300, 4 / 3);
  const z = zoomCrop(c, 2, 400, 300, 4 / 3);
  assert.ok(near(z.w, 200) && near(z.h, 150) && near(z.x, 100) && near(z.y, 75));
  assert.ok(near(zoomOf(z, 400, 300, 4 / 3), 2));
  // the anchor point stays where it was
  const a = zoomCrop(c, 2, 400, 300, 4 / 3, { x: 0, y: 0 });
  assert.ok(near(a.x, 0) && near(a.y, 0) && near(a.w, 200));
  // zooming out never goes past the image
  const out = zoomCrop(z, 0.1, 400, 300, 4 / 3);
  assert.ok(near(out.w, 400) && near(out.h, 300) && inside(out, 400, 300));
  // never smaller than MIN_CROP
  const tiny = zoomCrop(c, 1e6, 400, 300, 4 / 3);
  assert.ok(Math.min(tiny.w, tiny.h) >= MIN_CROP - 1e-9 && near(tiny.w / tiny.h, 4 / 3));
  assert.ok(near(setZoom(c, 4, 400, 300, 4 / 3).w, 100));
});

test("resizeCrop: free corners and edges, fixed shape keeps its ratio", () => {
  const c = { x: 100, y: 100, w: 100, h: 100 };
  assert.deepEqual(resizeCrop(c, "se", 50, 20, 400, 300), { x: 100, y: 100, w: 150, h: 120 });
  assert.deepEqual(resizeCrop(c, "nw", -30, -40, 400, 300), { x: 70, y: 60, w: 130, h: 140 });
  assert.deepEqual(resizeCrop(c, "e", 1000, 0, 400, 300), { x: 100, y: 100, w: 300, h: 100 });
  const minimum = resizeCrop(c, "w", 500, 0, 400, 300);
  assert.equal(minimum.w, MIN_CROP);
  const sq = resizeCrop(c, "se", 60, 10, 400, 300, 1);
  assert.ok(near(sq.w, sq.h) && near(sq.w, 160) && sq.x === 100 && sq.y === 100);
  const big = resizeCrop(c, "se", 1000, 1000, 400, 300, 1);
  assert.ok(near(big.w, big.h) && inside(big, 400, 300) && near(big.w, 200));
  const edge = resizeCrop({ x: 100, y: 100, w: 160, h: 90 }, "n", 0, -30, 400, 300, 16 / 9);
  assert.ok(near(edge.w / edge.h, 16 / 9) && inside(edge, 400, 300));
});

test("changeAspect, clampCrop, roundCrop, outputSize", () => {
  const c = changeAspect({ x: 0, y: 0, w: 400, h: 300 }, 1, 400, 300);
  assert.ok(near(c.w, c.h) && inside(c, 400, 300));
  const wide = changeAspect({ x: 50, y: 0, w: 300, h: 300 }, 16 / 9, 400, 300);
  assert.ok(near(wide.w / wide.h, 16 / 9) && inside(wide, 400, 300));
  assert.deepEqual(clampCrop({ x: -10, y: 290, w: 50, h: 50 }, 400, 300), { x: 0, y: 250, w: 50, h: 50 });
  const r = clampCrop({ x: 0, y: 0, w: 1000, h: 1000 }, 400, 300, 1);
  assert.ok(near(r.w, 300) && near(r.h, 300));
  assert.deepEqual(roundCrop({ x: 10.4, y: 0.6, w: 99.5, h: 1000 }, 400, 300), { x: 10, y: 1, w: 100, h: 299 });
  assert.deepEqual(outputSize({ x: 0, y: 0, w: 4000, h: 3000 }, 1024, 1024), { width: 1024, height: 768 });
  assert.deepEqual(outputSize({ x: 0, y: 0, w: 300, h: 200 }, 1024), { width: 300, height: 200 });
});

test("applyRotation maps the source corners where a clockwise turn puts them", () => {
  // a tiny fake 2D context that records the transform
  const make = () => {
    let m = [1, 0, 0, 1, 0, 0];
    return {
      translate(x, y) {
        m = [m[0], m[1], m[2], m[3], m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
      },
      rotate(a) {
        const c = Math.cos(a);
        const s = Math.sin(a);
        m = [m[0] * c + m[2] * s, m[1] * c + m[3] * s, -m[0] * s + m[2] * c, -m[1] * s + m[3] * c, m[4], m[5]];
      },
      map(x, y) {
        return [Math.round(m[0] * x + m[2] * y + m[4]) + 0, Math.round(m[1] * x + m[3] * y + m[5]) + 0];
      },
    };
  };
  for (const [rot, tl, br] of [
    [0, [0, 0], [40, 30]],
    [90, [30, 0], [0, 40]],
    [180, [40, 30], [0, 0]],
    [270, [0, 40], [30, 0]],
  ]) {
    const g = make();
    applyRotation(g, 40, 30, rot);
    assert.deepEqual(g.map(0, 0), tl, `top-left at ${rot}`);
    assert.deepEqual(g.map(40, 30), br, `bottom-right at ${rot}`);
  }
});
