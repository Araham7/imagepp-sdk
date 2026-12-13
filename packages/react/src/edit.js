/**
 * Photo editing before upload: marks (pen, highlighter, arrow, box, ellipse, text), blur, pixelate and
 * erase - by brush or by box. Pure maths + canvas drawing, no React.
 *
 * Edits are a list of operations, applied in order to the photo *before* it is turned and cropped.
 * Their coordinates are pixels of the upright source image (EXIF orientation applied, not turned by the
 * cropper), so an edit always lands on the same part of the picture, whatever is turned or cropped
 * before or after it. Sizes (line width, brush, blur strength) are in the same source pixels, so the
 * preview and the full-size result look the same.
 */
import { normalizeRotation } from "./crop.js";

/** @typedef {[number, number]} Point */

/**
 * @typedef {Object} EditOp
 * @property {"pen"|"highlighter"|"arrow"|"rect"|"ellipse"|"text"|"blur"|"pixelate"|"erase"} tool
 * @property {string} [color] CSS colour (marks, text, erase with fill)
 * @property {number} [width] line width or brush diameter, source pixels
 * @property {Point[]} [points] brush / pen path
 * @property {Point} [from] box, ellipse, arrow start
 * @property {Point} [to]
 * @property {"brush"|"rect"} [mode] blur / pixelate / erase: painted or a box
 * @property {number} [strength] blur radius or pixel block, source pixels
 * @property {string | null} [fill] erase: null = transparent, or a colour to paint over
 * @property {string} [text]
 * @property {Point} [at] text: top-left
 * @property {number} [size] text: font size, source pixels
 * @property {number} [angle] text: radians (so text typed on a turned photo comes out level)
 */

/** Every tool, in toolbar order. */
export const EDIT_TOOLS = ["pen", "highlighter", "arrow", "rect", "ellipse", "text", "blur", "pixelate", "erase"];
/** Tools that change pixels in an area (brush or box). */
export const AREA_TOOLS = ["blur", "pixelate", "erase"];
/** Colours offered by default. */
export const EDIT_COLORS = ["#ef4444", "#f59e0b", "#22c55e", "#3b82f6", "#a855f7", "#ffffff", "#111827"];

/**
 * The editor settings from the `editor` prop: true / false / { tools, colors }.
 * @param {boolean | { tools?: string[], colors?: string[] } | undefined | null} e
 * @returns {{ tools: string[], colors: string[] } | null}
 */
export function editorSettings(e) {
  if (!e) return null;
  const o = e === true ? {} : e;
  const tools = (o.tools ?? EDIT_TOOLS).filter((t) => EDIT_TOOLS.includes(t));
  if (o.tools && tools.length !== o.tools.length) {
    const bad = o.tools.filter((t) => !EDIT_TOOLS.includes(t));
    throw new RangeError(`editor.tools: unknown tool ${bad.join(", ")} (use ${EDIT_TOOLS.join(", ")})`);
  }
  if (!tools.length) return null;
  const colors = o.colors?.length ? o.colors : EDIT_COLORS;
  return { tools, colors };
}

// ------------------------------------------------------------------------------- coordinates

/**
 * A point of the turned picture (what the cropper shows) -> the same point of the upright source.
 * @param {Point} p
 * @param {number} rotation 0, 90, 180, 270 clockwise
 * @param {number} srcW source width (before turning)
 * @param {number} srcH
 * @returns {Point}
 */
export function toSource([x, y], rotation, srcW, srcH) {
  const r = normalizeRotation(rotation);
  if (r === 90) return [y, srcH - x];
  if (r === 180) return [srcW - x, srcH - y];
  if (r === 270) return [srcW - y, x];
  return [x, y];
}

/**
 * A point of the upright source -> where it shows in the turned picture.
 * @param {Point} p
 * @param {number} rotation
 * @param {number} srcW
 * @param {number} srcH
 * @returns {Point}
 */
export function fromSource([x, y], rotation, srcW, srcH) {
  const r = normalizeRotation(rotation);
  if (r === 90) return [srcH - y, x];
  if (r === 180) return [srcW - x, srcH - y];
  if (r === 270) return [y, srcW - x];
  return [x, y];
}

/**
 * Line width / brush diameter for a tool, from the size slider (1..20), in screen pixels.
 * @param {string} tool
 * @param {number} size
 * @returns {number}
 */
export function toolWidth(tool, size) {
  if (tool === "highlighter") return size * 3;
  if (tool === "text") return Math.max(12, size * 4); // font size
  if (AREA_TOOLS.includes(tool)) return size * 6; // brush
  return size;
}

/**
 * Blur radius or pixel block in source pixels for strength 1..10, relative to the photo, so it looks
 * alike on small and big photos.
 * @param {"blur" | "pixelate"} tool
 * @param {number} strength
 * @param {number} srcW
 * @param {number} srcH
 * @returns {number}
 */
export function strengthPixels(tool, strength, srcW, srcH) {
  const side = Math.max(srcW, srcH);
  const s = Math.min(10, Math.max(1, strength));
  return tool === "blur" ? Math.max(1, (s * side) / 250) : Math.max(2, Math.round((s * side) / 120));
}

/**
 * Does any edit cut a transparent hole (then JPEG would lose it)?
 * @param {EditOp[]} ops
 */
export function hasTransparency(ops) {
  return (ops ?? []).some((o) => o.tool === "erase" && !o.fill);
}

/**
 * Is an operation worth keeping (not a click without a drag, not empty text)?
 * @param {EditOp} op
 * @returns {boolean}
 */
export function isMeaningful(op) {
  if (!op) return false;
  if (op.tool === "text") return Boolean(op.text && op.text.trim());
  if (op.points) return op.points.length > 0;
  if (op.from && op.to) {
    const dx = Math.abs(op.to[0] - op.from[0]);
    const dy = Math.abs(op.to[1] - op.from[1]);
    return op.tool === "arrow" ? Math.hypot(dx, dy) >= 2 : dx >= 2 && dy >= 2;
  }
  return false;
}

/**
 * The part of the source an operation touches, [x, y, w, h] (rough: for tests and redraw limits).
 * @param {EditOp} op
 * @returns {[number, number, number, number]}
 */
export function editBounds(op) {
  const pts = op.points ?? (op.from && op.to ? [op.from, op.to] : op.at ? [op.at] : []);
  if (!pts.length) return [0, 0, 0, 0];
  const pad = (op.width ?? 0) / 2 + (op.tool === "blur" ? (op.strength ?? 0) * 2 : 0);
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  for (const [x, y] of pts) {
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  }
  if (op.tool === "text") {
    const lines = String(op.text ?? "").split("\n");
    x1 = x0 + Math.max(...lines.map((l) => l.length)) * (op.size ?? 0) * 0.6;
    y1 = y0 + lines.length * (op.size ?? 0) * 1.25;
  }
  return [x0 - pad, y0 - pad, x1 - x0 + 2 * pad, y1 - y0 + 2 * pad];
}

// ------------------------------------------------------------------------------- undo / redo

/** @typedef {{ ops: EditOp[], undone: EditOp[] }} EditState */

/** @returns {EditState} */
export const emptyEdits = () => ({ ops: [], undone: [] });

/**
 * Add an operation (clears redo).
 * @param {EditState} s
 * @param {EditOp} op
 * @returns {EditState}
 */
export function pushEdit(s, op) {
  return isMeaningful(op) ? { ops: [...s.ops, op], undone: [] } : s;
}

/** @param {EditState} s @returns {EditState} */
export function undoEdit(s) {
  if (!s.ops.length) return s;
  return { ops: s.ops.slice(0, -1), undone: [...s.undone, s.ops[s.ops.length - 1]] };
}

/** @param {EditState} s @returns {EditState} */
export function redoEdit(s) {
  if (!s.undone.length) return s;
  return { ops: [...s.ops, s.undone[s.undone.length - 1]], undone: s.undone.slice(0, -1) };
}

/** @param {EditState} s @returns {EditState} */
export function clearEdits(s) {
  return s.ops.length ? { ops: [], undone: [...s.undone, ...[...s.ops].reverse()] } : s;
}

// ------------------------------------------------------------------------------- drawing

/**
 * A canvas (OffscreenCanvas when there is one).
 * @param {number} w
 * @param {number} h
 * @returns {HTMLCanvasElement | OffscreenCanvas}
 */
export function makeCanvas(w, h) {
  w = Math.max(1, Math.round(w));
  h = Math.max(1, Math.round(h));
  if (typeof OffscreenCanvas === "function") return new OffscreenCanvas(w, h);
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}

let filterWorks;
function canFilter() {
  if (filterWorks !== undefined) return filterWorks;
  try {
    const c = makeCanvas(4, 1);
    const g = c.getContext("2d");
    g.fillStyle = "#000";
    g.fillRect(0, 0, 4, 1);
    const d = makeCanvas(4, 1);
    const h = d.getContext("2d");
    h.filter = "blur(1px)";
    h.drawImage(c, 0, 0);
    // a blurred black strip has softened (half transparent) ends; without filter support it stays solid
    filterWorks = h.filter === "blur(1px)" && h.getImageData(0, 0, 1, 1).data[3] < 250;
  } catch {
    filterWorks = false;
  }
  return filterWorks;
}

/** A blurred copy (edges extended so the borders do not fade). */
function blurredCopy(src, radius) {
  const w = src.width;
  const h = src.height;
  const pad = Math.ceil(radius * 2);
  const out = makeCanvas(w, h);
  const g = out.getContext("2d");
  if (canFilter()) {
    // paint the picture with its edges stretched outwards, blur, keep the middle
    const big = makeCanvas(w + 2 * pad, h + 2 * pad);
    const b = big.getContext("2d");
    b.drawImage(src, 0, 0, w, h, pad, pad, w, h);
    b.drawImage(src, 0, 0, 1, h, 0, pad, pad, h);
    b.drawImage(src, w - 1, 0, 1, h, pad + w, pad, pad, h);
    b.drawImage(big, 0, pad, w + 2 * pad, 1, 0, 0, w + 2 * pad, pad);
    b.drawImage(big, 0, pad + h - 1, w + 2 * pad, 1, 0, pad + h, w + 2 * pad, pad);
    const blurred = makeCanvas(w + 2 * pad, h + 2 * pad);
    const bg = blurred.getContext("2d");
    bg.filter = `blur(${radius}px)`;
    bg.drawImage(big, 0, 0);
    bg.filter = "none";
    g.drawImage(blurred, pad, pad, w, h, 0, 0, w, h);
    return out;
  }
  // no canvas filter (older Safari): shrink and grow twice, close to a gaussian
  const f = Math.max(1, radius / 1.5);
  const sw = Math.max(1, Math.round(w / f));
  const sh = Math.max(1, Math.round(h / f));
  const small = makeCanvas(sw, sh);
  const s = small.getContext("2d");
  s.imageSmoothingEnabled = true;
  s.imageSmoothingQuality = "high";
  s.drawImage(src, 0, 0, sw, sh);
  const mid = makeCanvas(Math.max(1, Math.round(sw / 2)), Math.max(1, Math.round(sh / 2)));
  mid.getContext("2d").drawImage(small, 0, 0, mid.width, mid.height);
  s.clearRect(0, 0, sw, sh);
  s.drawImage(mid, 0, 0, sw, sh);
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = "high";
  g.drawImage(small, 0, 0, w, h);
  return out;
}

/** Blocks of `block` pixels, each one colour. */
function pixelatedCopy(src, block) {
  const w = src.width;
  const h = src.height;
  const bw = Math.max(1, Math.ceil(w / block));
  const bh = Math.max(1, Math.ceil(h / block));
  const small = makeCanvas(bw, bh);
  const s = small.getContext("2d");
  s.imageSmoothingEnabled = true;
  s.imageSmoothingQuality = "high";
  s.drawImage(src, 0, 0, bw * block, bh * block, 0, 0, bw, bh);
  const out = makeCanvas(w, h);
  const g = out.getContext("2d");
  g.imageSmoothingEnabled = false;
  g.drawImage(small, 0, 0, bw, bh, 0, 0, bw * block, bh * block);
  return out;
}

/** Opaque where the operation acts, as a canvas of w x h (coordinates already scaled). */
function areaMask(op, w, h, k) {
  const m = makeCanvas(w, h);
  const g = m.getContext("2d");
  g.fillStyle = "#000";
  g.strokeStyle = "#000";
  if (op.mode === "rect" && op.from && op.to) {
    const x = Math.min(op.from[0], op.to[0]) * k;
    const y = Math.min(op.from[1], op.to[1]) * k;
    g.fillRect(x, y, Math.abs(op.to[0] - op.from[0]) * k, Math.abs(op.to[1] - op.from[1]) * k);
  } else {
    strokePath(g, op.points ?? [], (op.width ?? 10) * k, k);
  }
  return m;
}

/** A smooth round path through the points (a dot for a single point). */
function strokePath(g, points, width, k) {
  if (!points.length) return;
  g.lineWidth = width;
  g.lineCap = "round";
  g.lineJoin = "round";
  if (points.length === 1) {
    g.beginPath();
    g.arc(points[0][0] * k, points[0][1] * k, width / 2, 0, Math.PI * 2);
    g.fill();
    return;
  }
  g.beginPath();
  g.moveTo(points[0][0] * k, points[0][1] * k);
  for (let i = 1; i < points.length - 1; i++) {
    const [x, y] = points[i];
    const [nx, ny] = points[i + 1];
    g.quadraticCurveTo(x * k, y * k, ((x + nx) / 2) * k, ((y + ny) / 2) * k);
  }
  const last = points[points.length - 1];
  g.lineTo(last[0] * k, last[1] * k);
  g.stroke();
}

/** Black or white, whichever stands out against `color` (outline for text). */
function contrast(color) {
  const m = /^#?([0-9a-f]{6})$/i.exec(color ?? "");
  if (!m) return "rgba(0,0,0,0.6)";
  const n = parseInt(m[1], 16);
  const l = 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255);
  return l > 150 ? "rgba(0,0,0,0.65)" : "rgba(255,255,255,0.75)";
}

/**
 * Draw edits onto a canvas that already holds the (upright) photo. `k` = canvas pixels per source pixel
 * (1 for the full-size result, < 1 for a preview).
 * @param {HTMLCanvasElement | OffscreenCanvas} canvas
 * @param {EditOp[]} ops
 * @param {number} [k]
 */
export function applyEdits(canvas, ops, k = 1) {
  const g = canvas.getContext("2d");
  const W = canvas.width;
  const H = canvas.height;
  for (const op of ops ?? []) {
    g.save();
    switch (op.tool) {
      case "pen":
      case "highlighter":
        g.strokeStyle = op.color ?? "#ef4444";
        g.fillStyle = op.color ?? "#ef4444";
        if (op.tool === "highlighter") g.globalAlpha = 0.38;
        strokePath(g, op.points ?? [], (op.width ?? 4) * k, k);
        break;
      case "arrow": {
        const [x0, y0] = op.from;
        const [x1, y1] = op.to;
        const lw = (op.width ?? 4) * k;
        const ang = Math.atan2(y1 - y0, x1 - x0);
        const head = Math.max(lw * 3.5, 10 * k);
        g.strokeStyle = g.fillStyle = op.color ?? "#ef4444";
        g.lineWidth = lw;
        g.lineCap = "round";
        g.beginPath();
        g.moveTo(x0 * k, y0 * k);
        g.lineTo(x1 * k - Math.cos(ang) * head * 0.6, y1 * k - Math.sin(ang) * head * 0.6);
        g.stroke();
        g.beginPath();
        g.moveTo(x1 * k, y1 * k);
        g.lineTo(x1 * k - Math.cos(ang - 0.45) * head, y1 * k - Math.sin(ang - 0.45) * head);
        g.lineTo(x1 * k - Math.cos(ang + 0.45) * head, y1 * k - Math.sin(ang + 0.45) * head);
        g.closePath();
        g.fill();
        break;
      }
      case "rect":
      case "ellipse": {
        const x = Math.min(op.from[0], op.to[0]) * k;
        const y = Math.min(op.from[1], op.to[1]) * k;
        const w = Math.abs(op.to[0] - op.from[0]) * k;
        const h = Math.abs(op.to[1] - op.from[1]) * k;
        g.strokeStyle = op.color ?? "#ef4444";
        g.lineWidth = (op.width ?? 4) * k;
        g.lineJoin = "round";
        g.beginPath();
        if (op.tool === "rect") g.rect(x, y, w, h);
        else g.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
        g.stroke();
        break;
      }
      case "text": {
        const size = (op.size ?? 24) * k;
        g.translate(op.at[0] * k, op.at[1] * k);
        if (op.angle) g.rotate(op.angle);
        g.font = `600 ${size}px system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans", "Noto Sans Devanagari", sans-serif`;
        g.textBaseline = "top";
        g.lineJoin = "round";
        g.lineWidth = Math.max(1, size / 7);
        g.strokeStyle = contrast(op.color);
        g.fillStyle = op.color ?? "#ffffff";
        String(op.text ?? "")
          .split("\n")
          .forEach((line, i) => {
            g.strokeText(line, 0, i * size * 1.25);
            g.fillText(line, 0, i * size * 1.25);
          });
        break;
      }
      case "blur":
      case "pixelate":
      case "erase": {
        const mask = areaMask(op, W, H, k);
        if (op.tool === "erase") {
          if (op.fill) {
            const mg = mask.getContext("2d");
            mg.globalCompositeOperation = "source-in";
            mg.fillStyle = op.fill;
            mg.fillRect(0, 0, W, H);
            g.drawImage(mask, 0, 0);
          } else {
            g.globalCompositeOperation = "destination-out";
            g.drawImage(mask, 0, 0);
          }
          break;
        }
        const amount = Math.max(1, (op.strength ?? 8) * k);
        const effect = op.tool === "blur" ? blurredCopy(canvas, amount) : pixelatedCopy(canvas, Math.max(2, Math.round(amount)));
        const eg = effect.getContext("2d");
        eg.globalCompositeOperation = "destination-in";
        eg.drawImage(mask, 0, 0);
        g.drawImage(effect, 0, 0);
        break;
      }
      default:
        break;
    }
    g.restore();
  }
}

/**
 * The upright photo with the edits, at `scale` (1 = full size): what renderImage and the preview draw from.
 * @param {CanvasImageSource} source
 * @param {number} srcW natural width of the source
 * @param {number} srcH
 * @param {EditOp[]} ops
 * @param {number} [scale]
 * @returns {HTMLCanvasElement | OffscreenCanvas}
 */
export function editedCanvas(source, srcW, srcH, ops, scale = 1) {
  const c = makeCanvas(srcW * scale, srcH * scale);
  const g = c.getContext("2d");
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = "high";
  g.drawImage(source, 0, 0, c.width, c.height);
  applyEdits(c, ops, c.width / srcW);
  return c;
}
