/**
 * Crop maths (pure, no DOM) and the canvas drawing used by the upload widget.
 *
 * A crop is a rectangle { x, y, w, h } in the pixels of the image *as shown*: EXIF orientation applied,
 * then turned by `rotation` (0, 90, 180 or 270 degrees clockwise). `aspect` is width / height, or null
 * for a free crop. Every function returns a new crop that lies inside the image.
 */

/** @typedef {{ x: number, y: number, w: number, h: number }} Crop */
/** @typedef {0 | 90 | 180 | 270} Rotation */

/** Smallest crop side, in image pixels. */
export const MIN_CROP = 8;

/**
 * Width and height of an image of `width` x `height` after turning it by `rotation`.
 * @param {number} width
 * @param {number} height
 * @param {number} rotation
 * @returns {{ width: number, height: number }}
 */
export function rotatedSize(width, height, rotation) {
  const r = normalizeRotation(rotation);
  return r === 90 || r === 270 ? { width: height, height: width } : { width, height };
}

/**
 * 0, 90, 180 or 270 for any multiple of 90 (negative too).
 * @param {number} rotation
 * @returns {Rotation}
 */
export function normalizeRotation(rotation) {
  const r = (((Math.round(rotation / 90) * 90) % 360) + 360) % 360;
  return /** @type {Rotation} */ (r);
}

/**
 * The biggest centred crop with this aspect ratio (the whole image for a free crop).
 * @param {number} imgW
 * @param {number} imgH
 * @param {number | null} [aspect]
 * @returns {Crop}
 */
export function initialCrop(imgW, imgH, aspect = null) {
  if (!(imgW > 0 && imgH > 0)) throw new RangeError("image size must be positive");
  if (!aspect) return { x: 0, y: 0, w: imgW, h: imgH };
  let w = imgW;
  let h = w / aspect;
  if (h > imgH) {
    h = imgH;
    w = h * aspect;
  }
  return { x: (imgW - w) / 2, y: (imgH - h) / 2, w, h };
}

/**
 * Keep a crop inside the image (moving it, and shrinking it only when it is bigger than the image).
 * @param {Crop} c
 * @param {number} imgW
 * @param {number} imgH
 * @param {number | null} [aspect]
 * @returns {Crop}
 */
export function clampCrop(c, imgW, imgH, aspect = null) {
  let { w, h } = c;
  if (aspect) {
    if (w > imgW) {
      w = imgW;
      h = w / aspect;
    }
    if (h > imgH) {
      h = imgH;
      w = h * aspect;
    }
  } else {
    w = Math.min(w, imgW);
    h = Math.min(h, imgH);
  }
  const min = Math.min(MIN_CROP, imgW, imgH);
  if (w < min || h < min) {
    if (aspect) {
      const s = Math.max(min / w, min / h);
      w *= s;
      h *= s;
    } else {
      w = Math.max(w, min);
      h = Math.max(h, min);
    }
  }
  const x = Math.min(Math.max(c.x, 0), imgW - w);
  const y = Math.min(Math.max(c.y, 0), imgH - h);
  return { x, y, w, h };
}

/**
 * Move a crop by (dx, dy) image pixels.
 * @param {Crop} c
 * @param {number} dx
 * @param {number} dy
 * @param {number} imgW
 * @param {number} imgH
 * @returns {Crop}
 */
export function panCrop(c, dx, dy, imgW, imgH) {
  return clampCrop({ ...c, x: c.x + dx, y: c.y + dy }, imgW, imgH);
}

/**
 * Zoom in (factor > 1: smaller crop, the image looks bigger) or out, around a point (default: the centre).
 * @param {Crop} c
 * @param {number} factor
 * @param {number} imgW
 * @param {number} imgH
 * @param {number | null} [aspect]
 * @param {{ x: number, y: number }} [anchor] image pixels that stay put
 * @returns {Crop}
 */
export function zoomCrop(c, factor, imgW, imgH, aspect = null, anchor) {
  if (!(factor > 0)) return c;
  const a = anchor ?? { x: c.x + c.w / 2, y: c.y + c.h / 2 };
  let w = c.w / factor;
  let h = c.h / factor;
  // never bigger than the image (keeping the shape), never smaller than MIN_CROP
  const grow = Math.min(imgW / w, imgH / h, 1);
  w *= grow;
  h *= grow;
  const min = Math.min(MIN_CROP, imgW, imgH);
  const shrink = Math.max(min / w, min / h, 1);
  w *= shrink;
  h *= shrink;
  const s = w / c.w;
  const next = { x: a.x - (a.x - c.x) * s, y: a.y - (a.y - c.y) * s, w, h };
  return clampCrop(next, imgW, imgH, aspect);
}

/**
 * The zoom of a crop: 1 = as big as it can be, 2 = half as wide ...
 * @param {Crop} c
 * @param {number} imgW
 * @param {number} imgH
 * @param {number | null} [aspect]
 * @returns {number}
 */
export function zoomOf(c, imgW, imgH, aspect = null) {
  const full = initialCrop(imgW, imgH, aspect ?? c.w / c.h);
  return full.w / c.w;
}

/**
 * Set an absolute zoom (1 = biggest crop), keeping the centre.
 * @param {Crop} c
 * @param {number} zoom
 * @param {number} imgW
 * @param {number} imgH
 * @param {number | null} [aspect]
 * @returns {Crop}
 */
export function setZoom(c, zoom, imgW, imgH, aspect = null) {
  return zoomCrop(c, zoom / zoomOf(c, imgW, imgH, aspect), imgW, imgH, aspect);
}

/**
 * Drag a corner or an edge of the crop.
 * @param {Crop} c
 * @param {"nw"|"n"|"ne"|"e"|"se"|"s"|"sw"|"w"} handle
 * @param {number} dx image pixels
 * @param {number} dy
 * @param {number} imgW
 * @param {number} imgH
 * @param {number | null} [aspect] keep this shape
 * @returns {Crop}
 */
export function resizeCrop(c, handle, dx, dy, imgW, imgH, aspect = null) {
  const min = Math.min(MIN_CROP, imgW, imgH);
  let left = c.x;
  let top = c.y;
  let right = c.x + c.w;
  let bottom = c.y + c.h;
  const west = handle.includes("w");
  const east = handle.includes("e");
  const north = handle.includes("n");
  const south = handle.includes("s");
  if (west) left = Math.min(Math.max(0, left + dx), right - min);
  if (east) right = Math.max(Math.min(imgW, right + dx), left + min);
  if (north) top = Math.min(Math.max(0, top + dy), bottom - min);
  if (south) bottom = Math.max(Math.min(imgH, bottom + dy), top + min);
  if (!aspect) return { x: left, y: top, w: right - left, h: bottom - top };

  // keep the shape: the dragged size wins, the other follows, anchored at the opposite side
  let w = right - left;
  let h = bottom - top;
  const horizontal = west || east;
  const vertical = north || south;
  if (horizontal && !vertical) h = w / aspect;
  else if (vertical && !horizontal) w = h * aspect;
  else if (Math.abs(w - c.w) / aspect >= Math.abs(h - c.h)) h = w / aspect;
  else w = h * aspect;
  // room on the anchored side
  const maxW = west ? c.x + c.w : imgW - c.x;
  const maxH = north ? c.y + c.h : imgH - c.y;
  const centreX = c.x + c.w / 2;
  const centreY = c.y + c.h / 2;
  const roomW = horizontal ? maxW : 2 * Math.min(centreX, imgW - centreX);
  const roomH = vertical ? maxH : 2 * Math.min(centreY, imgH - centreY);
  const fit = Math.min(1, roomW / w, roomH / h);
  w *= fit;
  h *= fit;
  const x = horizontal ? (west ? c.x + c.w - w : c.x) : centreX - w / 2;
  const y = vertical ? (north ? c.y + c.h - h : c.y) : centreY - h / 2;
  return clampCrop({ x, y, w, h }, imgW, imgH, aspect);
}

/**
 * Change the aspect ratio, keeping the centre and about the same size.
 * @param {Crop} c
 * @param {number | null} aspect
 * @param {number} imgW
 * @param {number} imgH
 * @returns {Crop}
 */
export function changeAspect(c, aspect, imgW, imgH) {
  if (!aspect) return clampCrop(c, imgW, imgH);
  const area = c.w * c.h;
  let w = Math.sqrt(area * aspect);
  let h = w / aspect;
  const fit = Math.min(1, imgW / w, imgH / h);
  w *= fit;
  h *= fit;
  return clampCrop({ x: c.x + c.w / 2 - w / 2, y: c.y + c.h / 2 - h / 2, w, h }, imgW, imgH, aspect);
}

/**
 * The same part of the picture after turning the image 90 degrees clockwise.
 * @param {Crop} c
 * @param {number} imgW width before turning
 * @param {number} imgH height before turning
 * @returns {Crop}
 */
export function rotateCrop90(c, imgW, imgH) {
  // (x, y) -> (imgH - y, x): the crop's top-left becomes its top-right
  return { x: imgH - (c.y + c.h), y: c.x, w: c.h, h: c.w };
}

/**
 * Pixel size of the result: the crop, made smaller (never bigger) to fit maxWidth x maxHeight.
 * @param {Crop} c
 * @param {number} [maxWidth]
 * @param {number} [maxHeight]
 * @returns {{ width: number, height: number }}
 */
export function outputSize(c, maxWidth, maxHeight) {
  let s = 1;
  if (maxWidth > 0) s = Math.min(s, maxWidth / c.w);
  if (maxHeight > 0) s = Math.min(s, maxHeight / c.h);
  return { width: Math.max(1, Math.round(c.w * s)), height: Math.max(1, Math.round(c.h * s)) };
}

/**
 * Round a crop to whole pixels inside the image.
 * @param {Crop} c
 * @param {number} imgW
 * @param {number} imgH
 * @returns {Crop}
 */
export function roundCrop(c, imgW, imgH) {
  const x = Math.max(0, Math.min(imgW - 1, Math.round(c.x)));
  const y = Math.max(0, Math.min(imgH - 1, Math.round(c.y)));
  const w = Math.max(1, Math.min(imgW - x, Math.round(c.w)));
  const h = Math.max(1, Math.min(imgH - y, Math.round(c.h)));
  return { x, y, w, h };
}

/**
 * Canvas transform that draws the source (upright, as decoded) turned by `rotation`: after it,
 * ctx.drawImage(source, 0, 0) paints the rotated image with its top-left at (0, 0).
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} srcW
 * @param {number} srcH
 * @param {number} rotation
 */
export function applyRotation(ctx, srcW, srcH, rotation) {
  const r = normalizeRotation(rotation);
  if (r === 90) {
    ctx.translate(srcH, 0);
    ctx.rotate(Math.PI / 2);
  } else if (r === 180) {
    ctx.translate(srcW, srcH);
    ctx.rotate(Math.PI);
  } else if (r === 270) {
    ctx.translate(0, srcW);
    ctx.rotate(-Math.PI / 2);
  }
}

/**
 * Paint `crop` of the rotated source into a width x height area of ctx.
 * @param {CanvasRenderingContext2D} ctx
 * @param {CanvasImageSource} source
 * @param {number} srcW natural width of `source`
 * @param {number} srcH
 * @param {number} rotation
 * @param {Crop} crop in rotated pixels of `source`
 * @param {number} width
 * @param {number} height
 */
export function drawCrop(ctx, source, srcW, srcH, rotation, crop, width, height) {
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.scale(width / crop.w, height / crop.h);
  ctx.translate(-crop.x, -crop.y);
  applyRotation(ctx, srcW, srcH, rotation);
  ctx.drawImage(source, 0, 0, srcW, srcH);
  ctx.restore();
}
