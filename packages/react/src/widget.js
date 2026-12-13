"use client";
/**
 * Upload widget for imagepp: drop / choose / paste / camera, crop before upload, progress, cancel,
 * retry. Uploads go straight from the browser to imagepp with fields your server signed.
 *
 *   <UploadWidget signUrl="/api/imagepp/sign" crop maxBytes="5mb" onUpload={(img) => save(img.id)} />
 *   <AvatarUploader id={user.avatarId} name={user.name} signUrl="/api/imagepp/sign" onUpload={(img) => ...} />
 *   const up = useImageppUpload({ signUrl: "/api/imagepp/sign" });   // your own UI
 */
import {
  createElement as h,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import {
  MIN_CROP,
  changeAspect,
  clampCrop,
  initialCrop,
  panCrop,
  resizeCrop,
  rotateCrop90,
  rotatedSize,
  setZoom,
  zoomCrop,
  zoomOf,
  applyRotation,
} from "./crop.js";
import { mergeLabels } from "./labels.js";
import { injectStyles } from "./styles.js";
import {
  DEFAULT_ACCEPT,
  UploadQueue,
  describeAccept,
  formatBytes,
  needsRender,
  parseBytes,
  renderImage,
  roomFor,
  typeOf,
  validateFile,
} from "./upload.js";
import { ImageppContext, Avatar } from "./image.js";

/** @typedef {import("./upload.js").UploadItem} UploadItem */
/** @typedef {import("./upload.js").Rejection} Rejection */
/** @typedef {import("./crop.js").Crop} Crop */

/**
 * @typedef {Object} CropOptions
 * @property {number | null} [aspect] start with this shape (width / height); null = free
 * @property {("free" | "1:1" | "4:3" | "16:9" | "3:4" | "9:16" | "circle")[]} [aspects] the shapes offered
 * @property {boolean} [circle] round crop for avatars (1:1, shown as a circle)
 * @property {boolean} [required] hide "Skip cropping"
 */

/**
 * @typedef {Object} UploadOptions
 * @property {(info: import("./upload.js").FileInfo) => any} [getSignature]
 * @property {string} [signUrl]
 * @property {RequestInit} [signRequest]
 * @property {string} [preset] unsigned upload preset (needs baseUrl or <ImageppProvider>)
 * @property {string} [baseUrl]
 * @property {string[]} [accept] default JPEG, PNG, WebP
 * @property {number | string} [maxBytes] e.g. "5mb"
 * @property {number} [minWidth]
 * @property {number} [minHeight]
 * @property {number} [maxWidth]
 * @property {number} [maxHeight]
 * @property {number} [maxFiles]
 * @property {boolean | CropOptions} [crop] crop each photo before it is sent
 * @property {{ maxWidth?: number, maxHeight?: number, quality?: number, type?: string }} [downscale] shrink big photos in the browser first
 * @property {number} [concurrency] default 3
 * @property {number} [timeoutMs]
 * @property {(result: any, item: UploadItem) => void} [onUpload]
 * @property {(error: Error, item: UploadItem) => void} [onError]
 * @property {(items: UploadItem[]) => void} [onComplete]
 * @property {(rejections: Rejection[]) => void} [onReject]
 * @property {Partial<import("./labels.js").Labels>} [labels]
 * @property {(blob: Blob) => Promise<import("./upload.js").DecodedImage>} [decode] (tests)
 */

const ASPECTS = { free: null, "1:1": 1, "4:3": 4 / 3, "3:4": 3 / 4, "16:9": 16 / 9, "9:16": 9 / 16, circle: 1 };

function cropSettings(crop) {
  if (!crop) return null;
  const c = crop === true ? {} : crop;
  if (c.circle) return { aspects: ["circle"], start: "circle", required: c.required ?? false };
  const aspects = c.aspects ?? ["free", "1:1", "4:3", "16:9"];
  let start = aspects[0];
  if (c.aspect !== undefined) {
    const hit = aspects.find((k) => ASPECTS[k] === c.aspect && k !== "circle");
    start = hit ?? (c.aspect === null ? "free" : aspects[0]);
  }
  return {
    aspects,
    start,
    required: c.required ?? false,
    custom: c.aspect && !aspects.some((k) => ASPECTS[k] === c.aspect) ? c.aspect : null,
  };
}

/**
 * Everything the widget does, for your own UI.
 * @param {UploadOptions} options
 */
export function useImageppUpload(options = {}) {
  const ctx = useContext(ImageppContext);
  const baseUrl = options.baseUrl ?? ctx.baseUrl;
  const labels = useMemo(() => mergeLabels(options.labels), [options.labels]);
  const optsRef = useRef(options);
  optsRef.current = options;
  const queueRef = useRef(/** @type {UploadQueue | null} */ (null));
  if (!queueRef.current) {
    queueRef.current = new UploadQueue({
      getSignature: options.getSignature && ((i) => optsRef.current.getSignature(i)),
      signUrl: options.signUrl,
      signRequest: options.signRequest,
      preset: options.preset,
      baseUrl,
      concurrency: options.concurrency ?? 3,
      timeoutMs: options.timeoutMs ?? 0,
      labels,
      onUpload: (r, it) => optsRef.current.onUpload?.(r, it),
      onError: (e, it) => optsRef.current.onError?.(e, it),
      onComplete: (items) => optsRef.current.onComplete?.(items),
    });
  }
  const queue = queueRef.current;
  queue.update({ signUrl: options.signUrl, signRequest: options.signRequest, preset: options.preset, baseUrl, labels });
  const items = useSyncExternalStore(
    useCallback((fn) => queue.subscribe(fn), [queue]),
    () => queue.getSnapshot(),
    () => queue.getSnapshot(),
  );
  const [rejections, setRejections] = useState(/** @type {Rejection[]} */ ([]));
  const [pending, setPending] = useState(
    /** @type {{ key: number, file: File, image: import("./upload.js").DecodedImage }[]} */ ([]),
  );
  const [preparing, setPreparing] = useState(0);
  const pendingRef = useRef(pending);
  pendingRef.current = pending;
  const keyRef = useRef(0);
  const batchRef = useRef({ first: 1, total: 0 }); // "Photo 2 of 3" while cropping a batch
  const crop = useMemo(() => cropSettings(options.crop), [options.crop]);

  useEffect(() => () => queue.cancelAll(), [queue]);
  useEffect(() => () => pendingRef.current.forEach((p) => p.image.close()), []);

  const rules = {
    accept: options.accept ?? DEFAULT_ACCEPT,
    maxBytes: options.maxBytes,
    minWidth: options.minWidth,
    minHeight: options.minHeight,
    maxWidth: options.maxWidth,
    maxHeight: options.maxHeight,
    maxFiles: options.maxFiles,
  };

  const enqueue = useCallback(
    async (file, image, c, rotation) => {
      const out = optsRef.current.downscale ?? {};
      try {
        if (needsRender(image, c, rotation, out)) {
          const r = await renderImage(image, { crop: c, rotation, inputType: typeOf(file), name: file.name, ...out });
          queue.add([{ file: r.blob, name: r.name, width: r.width, height: r.height, meta: { originalName: file.name } }]);
        } else {
          queue.add([{ file, name: file.name, width: image.width, height: image.height }]);
        }
      } finally {
        image.close();
      }
    },
    [queue],
  );

  /** Check and add files (FileList or array). With crop on, they wait in `pending` for the cropper. */
  const addFiles = useCallback(
    async (list) => {
      const files = Array.from(list ?? []).filter(Boolean);
      if (!files.length) return;
      const o = optsRef.current;
      const live = queue.getSnapshot().filter((it) => it.status !== "canceled" && it.status !== "error").length;
      const room = roomFor(live + pendingRef.current.length, files.length, rules);
      const rejected = [];
      if (room < files.length) rejected.push({ code: "tooMany", message: labels.tooMany(rules.maxFiles) });
      setPreparing((n) => n + room);
      const accepted = [];
      for (const file of files.slice(0, room)) {
        try {
          const v = await validateFile(file, rules, labels, { decode: o.decode });
          if (!v.ok) rejected.push(v.rejection);
          else if (crop) accepted.push({ key: ++keyRef.current, file, image: v.image });
          else await enqueue(file, v.image, null, 0);
        } catch (e) {
          rejected.push({ code: "notImage", name: file.name, message: labels.notImage(file.name || "file") });
        } finally {
          setPreparing((n) => n - 1);
        }
      }
      if (accepted.length) {
        if (!pendingRef.current.length) batchRef.current = { first: accepted[0].key, total: 0 };
        batchRef.current.total += accepted.length;
        pendingRef.current = [...pendingRef.current, ...accepted];
        setPending(pendingRef.current);
      }
      if (rejected.length) {
        setRejections((r) => [...r, ...rejected]);
        o.onReject?.(rejected);
      }
    },
    // rules are read fresh from options each call
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      queue,
      crop,
      labels,
      enqueue,
      options.accept,
      options.maxBytes,
      options.minWidth,
      options.minHeight,
      options.maxWidth,
      options.maxHeight,
      options.maxFiles,
    ],
  );

  const takePending = () => {
    const [first, ...rest] = pendingRef.current;
    pendingRef.current = rest;
    setPending(rest);
    return first;
  };

  return {
    items,
    rejections,
    pending,
    preparing,
    crop,
    labels,
    queue,
    summary: queue.summary(),
    /** position of the photo being cropped in its batch */
    cropIndex: pending.length ? pending[0].key - batchRef.current.first + 1 : 0,
    cropCount: pending.length ? batchRef.current.total : 0,
    isUploading: items.some((it) => it.status === "queued" || it.status === "signing" || it.status === "uploading"),
    addFiles,
    /** finish cropping the first pending photo @param {{ crop: Crop, rotation: number }} r */
    confirmCrop: async (r) => {
      const p = takePending();
      if (p) await enqueue(p.file, p.image, r.crop, r.rotation);
    },
    /** upload the first pending photo as it is */
    skipCrop: async () => {
      const p = takePending();
      if (p) await enqueue(p.file, p.image, null, 0);
    },
    /** drop the first pending photo */
    cancelCrop: () => takePending()?.image.close(),
    cancel: (id) => queue.cancel(id),
    retry: (id) => queue.retry(id),
    remove: (id) => queue.remove(id),
    clear: () => queue.clear(),
    cancelAll: () => queue.cancelAll(),
    dismissRejection: (i) => setRejections((r) => r.filter((_, k) => k !== i)),
    clearRejections: () => setRejections([]),
  };
}

// ------------------------------------------------------------------------------------- cropper

const HANDLES = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];
const CURSORS = {
  nw: "nwse-resize",
  se: "nwse-resize",
  ne: "nesw-resize",
  sw: "nesw-resize",
  n: "ns-resize",
  s: "ns-resize",
  e: "ew-resize",
  w: "ew-resize",
};

/**
 * Crop dialog: drag to move, corners / edges to resize, wheel / pinch / slider / + − to zoom, turn 90°.
 *
 * @param {Object} props
 * @param {import("./upload.js").DecodedImage} props.image
 * @param {string[]} [props.aspects] keys of the shapes: "free", "1:1", "4:3", "16:9", "3:4", "9:16", "circle"
 * @param {string} [props.start] the shape to start with
 * @param {number | null} [props.customAspect]
 * @param {boolean} [props.required] no "Skip cropping"
 * @param {(r: { crop: Crop, rotation: number }) => void} props.onConfirm
 * @param {() => void} [props.onSkip]
 * @param {() => void} props.onCancel
 * @param {number} [props.index] 1-based, when several photos wait
 * @param {number} [props.count]
 * @param {Partial<import("./labels.js").Labels>} [props.labels]
 */
export function Cropper(props) {
  const {
    image,
    aspects = ["free", "1:1", "4:3", "16:9"],
    start,
    customAspect = null,
    required,
    onConfirm,
    onSkip,
    onCancel,
    index,
    count,
  } = props;
  const labels = useMemo(() => mergeLabels(props.labels), [props.labels]);
  const titleId = useId();
  const helpId = useId();
  const [rotation, setRotation] = useState(0);
  const [shape, setShape] = useState(start ?? aspects[0]);
  const aspect = shape === "custom" ? customAspect : (ASPECTS[shape] ?? null);
  const circle = shape === "circle";
  const dims = rotatedSize(image.width, image.height, rotation);
  const [crop, setCrop] = useState(() => {
    const a = customAspect ?? ASPECTS[start ?? aspects[0]] ?? null;
    return a ? initialCrop(image.width, image.height, a) : initialCrop(image.width, image.height, null);
  });
  const stageRef = useRef(/** @type {HTMLDivElement | null} */ (null));
  const canvasRef = useRef(/** @type {HTMLCanvasElement | null} */ (null));
  const dialogRef = useRef(/** @type {HTMLDivElement | null} */ (null));
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [preview, setPreview] = useState(/** @type {CanvasImageSource | null} */ (null));
  const drag = useRef(/** @type {any} */ (null));
  const pointers = useRef(new Map());
  const state = useRef({ crop, dims, aspect });
  state.current = { crop, dims, aspect };

  // a smaller copy to draw while cropping (big photos stay smooth); the result uses the full image
  useEffect(() => {
    let alive = true;
    let made = null;
    const maxSide = 1600;
    const scale = Math.min(1, maxSide / Math.max(image.width, image.height));
    if (scale < 1 && typeof createImageBitmap === "function") {
      createImageBitmap(/** @type {any} */ (image.source), {
        resizeWidth: Math.max(1, Math.round(image.width * scale)),
        resizeHeight: Math.max(1, Math.round(image.height * scale)),
        resizeQuality: "high",
      })
        .then((b) => {
          made = b;
          if (alive) setPreview(b);
          else b.close();
        })
        .catch(() => alive && setPreview(image.source));
    } else setPreview(image.source);
    return () => {
      alive = false;
      made?.close?.();
    };
  }, [image]);

  // stage size
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const measure = () => setBox({ w: el.clientWidth, h: el.clientHeight });
    measure();
    if (typeof ResizeObserver === "function") {
      const ro = new ResizeObserver(measure);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, []);

  // focus the crop area on open, give focus back on close
  useEffect(() => {
    const before = document.activeElement;
    stageRef.current?.focus();
    return () => /** @type {HTMLElement | null} */ (before)?.focus?.();
  }, []);

  const pad = 16;
  const scale = box.w && box.h ? Math.min((box.w - 2 * pad) / dims.width, (box.h - 2 * pad) / dims.height) : 1;
  const ox = (box.w - dims.width * scale) / 2;
  const oy = (box.h - dims.height * scale) / 2;
  const view = useRef({ scale, ox, oy });
  view.current = { scale, ox, oy };

  // draw
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !box.w || !preview) return;
    const dpr = Math.min(3, globalThis.devicePixelRatio || 1);
    canvas.width = Math.round(box.w * dpr);
    canvas.height = Math.round(box.h * dpr);
    const g = canvas.getContext("2d");
    if (!g) return;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, box.w, box.h);
    g.save();
    g.translate(ox, oy);
    g.scale(scale, scale);
    g.imageSmoothingQuality = "high";
    applyRotation(g, image.width, image.height, rotation);
    g.drawImage(preview, 0, 0, image.width, image.height);
    g.restore();
    const cx = ox + crop.x * scale;
    const cy = oy + crop.y * scale;
    const cw = crop.w * scale;
    const ch = crop.h * scale;
    // darken outside the crop
    g.save();
    g.beginPath();
    g.rect(ox, oy, dims.width * scale, dims.height * scale);
    if (circle) g.ellipse(cx + cw / 2, cy + ch / 2, cw / 2, ch / 2, 0, 0, Math.PI * 2);
    else g.rect(cx, cy, cw, ch);
    g.fillStyle = "rgba(15,23,42,0.62)";
    g.fill("evenodd");
    g.restore();
    // frame, thirds, handles
    g.strokeStyle = "rgba(255,255,255,0.95)";
    g.lineWidth = 1.5;
    if (circle) {
      g.beginPath();
      g.ellipse(cx + cw / 2, cy + ch / 2, cw / 2, ch / 2, 0, 0, Math.PI * 2);
      g.stroke();
    }
    g.strokeRect(cx, cy, cw, ch);
    g.strokeStyle = "rgba(255,255,255,0.35)";
    g.lineWidth = 1;
    g.beginPath();
    for (const f of [1 / 3, 2 / 3]) {
      g.moveTo(cx + cw * f, cy);
      g.lineTo(cx + cw * f, cy + ch);
      g.moveTo(cx, cy + ch * f);
      g.lineTo(cx + cw, cy + ch * f);
    }
    g.stroke();
    g.fillStyle = "#fff";
    for (const [hx, hy] of handlePoints(cx, cy, cw, ch)) g.fillRect(hx - 5, hy - 5, 10, 10);
  }, [box, preview, crop, rotation, scale, ox, oy, image, dims.width, dims.height, circle]);

  // wheel zoom (non-passive, so the page does not scroll)
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const onWheel = (e) => {
      e.preventDefault();
      const { crop: c, dims: d, aspect: a } = state.current;
      const p = toImage(e, el);
      setCrop(zoomCrop(c, Math.exp(-e.deltaY * 0.0015), d.width, d.height, a, p));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  function toImage(e, el) {
    const r = el.getBoundingClientRect();
    const v = view.current;
    return { x: (e.clientX - r.left - v.ox) / v.scale, y: (e.clientY - r.top - v.oy) / v.scale };
  }

  function hitHandle(e) {
    const el = stageRef.current;
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const px = e.clientX - r.left;
    const py = e.clientY - r.top;
    const { crop: c } = state.current;
    const v = view.current;
    const pts = handlePoints(v.ox + c.x * v.scale, v.oy + c.y * v.scale, c.w * v.scale, c.h * v.scale);
    const tol = e.pointerType === "touch" ? 22 : 12;
    for (let i = 0; i < pts.length; i++)
      if (Math.abs(px - pts[i][0]) <= tol && Math.abs(py - pts[i][1]) <= tol) return HANDLES[i];
    return null;
  }

  const onPointerDown = (e) => {
    const el = stageRef.current;
    if (!el) return;
    el.setPointerCapture?.(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const { crop: c } = state.current;
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      drag.current = {
        kind: "pinch",
        dist: Math.hypot(a.x - b.x, a.y - b.y),
        crop: c,
        mid: toImage({ clientX: (a.x + b.x) / 2, clientY: (a.y + b.y) / 2 }, el),
      };
      return;
    }
    const handle = hitHandle(e);
    drag.current = { kind: handle ? "resize" : "move", handle, start: { x: e.clientX, y: e.clientY }, crop: c };
  };

  const onPointerMove = (e) => {
    const el = stageRef.current;
    if (!el) return;
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const d = drag.current;
    const { dims: dm, aspect: a } = state.current;
    if (!d) {
      const hnd = hitHandle(e);
      el.style.cursor = hnd ? CURSORS[hnd] : "move";
      return;
    }
    const s = view.current.scale;
    if (d.kind === "pinch" && pointers.current.size >= 2) {
      const [p1, p2] = [...pointers.current.values()];
      const dist = Math.hypot(p1.x - p2.x, p1.y - p2.y);
      if (d.dist > 0) setCrop(zoomCrop(d.crop, dist / d.dist, dm.width, dm.height, a, d.mid));
      return;
    }
    if (d.kind === "pinch") return;
    const dx = (e.clientX - d.start.x) / s;
    const dy = (e.clientY - d.start.y) / s;
    if (d.kind === "move") setCrop(panCrop(d.crop, dx, dy, dm.width, dm.height));
    else setCrop(resizeCrop(d.crop, d.handle, dx, dy, dm.width, dm.height, a));
  };

  const onPointerUp = (e) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size === 0) drag.current = null;
    else if (pointers.current.size === 1) {
      const [p] = [...pointers.current.values()];
      drag.current = { kind: "move", start: p, crop: state.current.crop };
    }
  };

  const chooseShape = (key) => {
    setShape(key);
    const a = key === "custom" ? customAspect : (ASPECTS[key] ?? null);
    setCrop((c) => (a ? changeAspect(c, a, dims.width, dims.height) : c));
  };

  const turn = () => {
    const next = (rotation + 90) % 360;
    const nd = rotatedSize(image.width, image.height, next);
    setCrop((c) => {
      const r = rotateCrop90(c, dims.width, dims.height);
      return aspect ? changeAspect(r, aspect, nd.width, nd.height) : clampCrop(r, nd.width, nd.height);
    });
    setRotation(next);
  };

  const reset = () => {
    setRotation(0);
    setCrop(initialCrop(image.width, image.height, aspect));
  };

  const zoom = zoomOf(crop, dims.width, dims.height, aspect);
  const maxZoom = Math.max(1, Math.min(10, Math.min(dims.width, dims.height) / MIN_CROP / 2));
  const zoomBy = (f) => setCrop((c) => zoomCrop(c, f, dims.width, dims.height, aspect));

  const onStageKey = (e) => {
    const step = (e.shiftKey ? 0.1 : 0.02) * Math.max(dims.width, dims.height);
    const k = e.key;
    let used = true;
    if (k === "ArrowLeft") setCrop((c) => panCrop(c, -step, 0, dims.width, dims.height));
    else if (k === "ArrowRight") setCrop((c) => panCrop(c, step, 0, dims.width, dims.height));
    else if (k === "ArrowUp") setCrop((c) => panCrop(c, 0, -step, dims.width, dims.height));
    else if (k === "ArrowDown") setCrop((c) => panCrop(c, 0, step, dims.width, dims.height));
    else if (k === "+" || k === "=") zoomBy(1.1);
    else if (k === "-" || k === "_") zoomBy(1 / 1.1);
    else if (k === "r" || k === "R") turn();
    else if (k === "Enter") onConfirm({ crop, rotation });
    else used = false;
    if (used) e.preventDefault();
  };

  // Escape closes; Tab stays inside the dialog
  const onDialogKey = (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      onCancel();
      return;
    }
    if (e.key !== "Tab" || !dialogRef.current) return;
    const f = [...dialogRef.current.querySelectorAll("button, input, [tabindex='0']")].filter((n) => !n.disabled);
    if (!f.length) return;
    const first = f[0];
    const last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };

  const shapeLabel = (k) =>
    k === "free" ? labels.free : k === "circle" ? labels.circle : k === "custom" ? `${round2(customAspect)}:1` : k;
  const shapes = customAspect && !aspects.includes("custom") ? [...aspects, "custom"] : aspects;

  return h(
    "div",
    { className: "ipp-modal", onKeyDown: onDialogKey },
    h(
      "div",
      { className: "ipp-dialog", role: "dialog", "aria-modal": "true", "aria-labelledby": titleId, ref: dialogRef },
      h(
        "div",
        { className: "ipp-dialog-head" },
        h("h2", { id: titleId }, labels.cropTitle),
        count > 1 ? h("span", { className: "ipp-hint" }, labels.cropCount(index ?? 1, count)) : null,
      ),
      h(
        "div",
        {
          className: "ipp-stage",
          ref: stageRef,
          tabIndex: 0,
          role: "application",
          "aria-roledescription": "crop area",
          "aria-label": labels.cropArea,
          "aria-describedby": helpId,
          "data-crop": `${Math.round(crop.x)},${Math.round(crop.y)},${Math.round(crop.w)},${Math.round(crop.h)}`,
          "data-rotation": rotation,
          onPointerDown,
          onPointerMove,
          onPointerUp,
          onPointerCancel: onPointerUp,
          onKeyDown: onStageKey,
        },
        h("canvas", { ref: canvasRef, "aria-hidden": "true" }),
      ),
      h("p", { id: helpId, className: "ipp-sr" }, labels.cropArea),
      h(
        "div",
        { className: "ipp-tools" },
        shapes.length > 1
          ? h(
              "div",
              { className: "ipp-chips", role: "radiogroup", "aria-label": labels.aspect },
              shapes.map((k) =>
                h(
                  "button",
                  {
                    key: k,
                    type: "button",
                    className: "ipp-chip",
                    role: "radio",
                    "aria-checked": shape === k,
                    onClick: () => chooseShape(k),
                  },
                  shapeLabel(k),
                ),
              ),
            )
          : null,
        h(
          "div",
          { className: "ipp-zoom" },
          h(
            "button",
            { type: "button", className: "ipp-icon-btn", "aria-label": labels.zoomOut, onClick: () => zoomBy(1 / 1.2) },
            "−",
          ),
          h("input", {
            type: "range",
            min: 1,
            max: maxZoom,
            step: 0.01,
            value: Math.min(maxZoom, Math.max(1, zoom)),
            "aria-label": labels.zoom,
            onChange: (e) => setCrop((c) => setZoom(c, Number(e.target.value), dims.width, dims.height, aspect)),
          }),
          h(
            "button",
            { type: "button", className: "ipp-icon-btn", "aria-label": labels.zoomIn, onClick: () => zoomBy(1.2) },
            "+",
          ),
        ),
        h("button", { type: "button", className: "ipp-icon-btn", onClick: turn }, `⟳ ${labels.rotate}`),
        h("button", { type: "button", className: "ipp-icon-btn", onClick: reset }, labels.reset),
      ),
      h(
        "div",
        { className: "ipp-foot" },
        h("button", { type: "button", className: "ipp-btn secondary", onClick: onCancel }, labels.cancelCrop),
        !required && onSkip
          ? h("button", { type: "button", className: "ipp-btn secondary", onClick: onSkip }, labels.useWhole)
          : null,
        h("button", { type: "button", className: "ipp-btn", onClick: () => onConfirm({ crop, rotation }) }, labels.confirm),
      ),
    ),
  );
}

function handlePoints(x, y, w, h) {
  return [
    [x, y],
    [x + w / 2, y],
    [x + w, y],
    [x + w, y + h / 2],
    [x + w, y + h],
    [x + w / 2, y + h],
    [x, y + h],
    [x, y + h / 2],
  ];
}

const round2 = (n) => Math.round(n * 100) / 100;

// ------------------------------------------------------------------------------- shared pieces

function useStyles(unstyled) {
  useEffect(() => {
    if (!unstyled) injectStyles();
  }, [unstyled]);
}

/** previews of queued files, revoked when items go away */
function usePreviews(items) {
  const urls = useRef(new Map());
  const map = urls.current;
  const ids = new Set(items.map((it) => it.id));
  for (const [id, u] of map) {
    if (!ids.has(id)) {
      URL.revokeObjectURL(u);
      map.delete(id);
    }
  }
  if (typeof URL !== "undefined" && URL.createObjectURL)
    for (const it of items) if (!map.has(it.id)) map.set(it.id, URL.createObjectURL(it.file));
  useEffect(
    () => () => {
      for (const u of urls.current.values()) URL.revokeObjectURL(u);
      urls.current.clear();
    },
    [],
  );
  return map;
}

/** a short message for screen readers when uploads finish or fail */
function useAnnouncements(items, labels) {
  const [text, setText] = useState("");
  const seen = useRef(new Map());
  useEffect(() => {
    const msgs = [];
    for (const it of items) {
      const before = seen.current.get(it.id);
      if (before !== it.status) {
        if (it.status === "done") msgs.push(labels.uploadedOne(it.name));
        if (it.status === "error") msgs.push(labels.failedOne(it.name, it.error ?? ""));
      }
      seen.current.set(it.id, it.status);
    }
    if (msgs.length) setText(msgs.join(". "));
  }, [items, labels]);
  return text;
}

const busy = (s) => s === "queued" || s === "signing" || s === "uploading";

function statusText(it, labels) {
  if (it.status === "uploading") return `${labels.uploading} ${Math.round(it.progress * 100)}%`;
  if (it.status === "signing") return labels.uploading;
  if (it.status === "queued") return labels.queued;
  if (it.status === "done") return labels.done;
  if (it.status === "canceled") return labels.canceled;
  return it.error ? `${labels.failed}: ${it.error}` : labels.failed;
}

function Rejections({ list, labels, onDismiss }) {
  if (!list.length) return null;
  return h(
    "ul",
    { className: "ipp-errors", role: "alert" },
    list.map((r, i) =>
      h(
        "li",
        { key: `${i}-${r.message}` },
        h("span", null, r.message),
        h(
          "button",
          { type: "button", className: "ipp-icon-btn", "aria-label": labels.dismiss, onClick: () => onDismiss(i) },
          "×",
        ),
      ),
    ),
  );
}

function CropperFor({ up, labels }) {
  const p = up.pending[0];
  if (!p || !up.crop) return null;
  return h(Cropper, {
    key: p.key,
    image: p.image,
    aspects: up.crop.aspects,
    start: up.crop.start,
    customAspect: up.crop.custom,
    required: up.crop.required,
    labels,
    index: up.cropIndex,
    count: up.cropCount,
    onConfirm: up.confirmCrop,
    onSkip: up.skipCrop,
    onCancel: up.cancelCrop,
  });
}

function useDrop(onFiles) {
  const [dragging, setDragging] = useState(false);
  const depth = useRef(0);
  const hasFiles = (e) => [...(e.dataTransfer?.types ?? [])].includes("Files");
  return {
    dragging,
    handlers: {
      onDragEnter: (e) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        depth.current++;
        setDragging(true);
      },
      onDragOver: (e) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "copy";
      },
      onDragLeave: () => {
        depth.current = Math.max(0, depth.current - 1);
        if (!depth.current) setDragging(false);
      },
      onDrop: (e) => {
        e.preventDefault();
        depth.current = 0;
        setDragging(false);
        onFiles(e.dataTransfer?.files);
      },
    },
  };
}

function usePaste(enabled, onFiles) {
  const cb = useRef(onFiles);
  cb.current = onFiles;
  useEffect(() => {
    if (!enabled || typeof document === "undefined") return;
    const onPaste = (e) => {
      const t = /** @type {HTMLElement} */ (e.target);
      const typing = t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable);
      const files = [...(e.clipboardData?.files ?? [])];
      if (!files.length || (typing && !t.closest?.(".ipp-root"))) return;
      e.preventDefault();
      cb.current(files);
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, [enabled]);
}

const UploadIcon = () =>
  h(
    "svg",
    {
      viewBox: "0 0 24 24",
      fill: "none",
      stroke: "currentColor",
      strokeWidth: 1.8,
      strokeLinecap: "round",
      strokeLinejoin: "round",
      "aria-hidden": "true",
    },
    h("path", { d: "M4 16.5V19a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-2.5" }),
    h("path", { d: "M12 15V4m0 0L7.5 8.5M12 4l4.5 4.5" }),
  );

// --------------------------------------------------------------------------------- the widget

/**
 * Drop zone + file list. Other props go to the outer <div>.
 *
 * @param {UploadOptions & {
 *   multiple?: boolean, camera?: boolean | "user" | "environment", paste?: boolean, unstyled?: boolean,
 *   className?: string, style?: object, hideList?: boolean
 * }} props
 */
export function UploadWidget(props) {
  const {
    getSignature,
    signUrl,
    signRequest,
    preset,
    baseUrl,
    accept,
    maxBytes,
    minWidth,
    minHeight,
    maxWidth,
    maxHeight,
    maxFiles,
    crop,
    downscale,
    concurrency,
    timeoutMs,
    onUpload,
    onError,
    onComplete,
    onReject,
    labels: customLabels,
    decode,
    multiple = true,
    camera = true,
    paste = true,
    unstyled,
    className,
    hideList,
    ...rest
  } = props;
  useStyles(unstyled);
  const up = useImageppUpload({
    getSignature,
    signUrl,
    signRequest,
    preset,
    baseUrl,
    accept,
    maxBytes,
    minWidth,
    minHeight,
    maxWidth,
    maxHeight,
    maxFiles,
    crop,
    downscale,
    concurrency,
    timeoutMs,
    onUpload,
    onError,
    onComplete,
    onReject,
    labels: customLabels,
    decode,
  });
  const labels = up.labels;
  const fileRef = useRef(/** @type {HTMLInputElement | null} */ (null));
  const camRef = useRef(/** @type {HTMLInputElement | null} */ (null));
  const hintId = useId();
  const drop = useDrop(up.addFiles);
  usePaste(paste, up.addFiles);
  const previews = usePreviews(up.items);
  const said = useAnnouncements(up.items, labels);
  const acc = accept ?? DEFAULT_ACCEPT;
  const max = maxBytes ? formatBytes(parseBytes(maxBytes)) : "";
  const s = up.summary;
  const open = () => fileRef.current?.click();
  const onInput = (e) => {
    const files = [...(e.target.files ?? [])];
    e.target.value = ""; // the same file can be chosen again
    up.addFiles(files);
  };
  const finished = up.items.some((it) => !busy(it.status));

  return h(
    "div",
    { ...rest, className: `ipp-root ipp-widget${className ? ` ${className}` : ""}` },
    h(
      "div",
      {
        className: `ipp-drop${drop.dragging ? " is-dragging" : ""}`,
        role: "button",
        tabIndex: 0,
        "aria-label": labels.zoneLabel,
        "aria-describedby": hintId,
        onClick: open,
        onKeyDown: (e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            open();
          }
        },
        ...drop.handlers,
      },
      h(UploadIcon),
      h("strong", null, drop.dragging ? labels.dropActive : labels.drop),
      h(
        "div",
        { className: "ipp-row" },
        h("span", { className: "ipp-hint" }, labels.or),
        h("span", { className: "ipp-btn", "aria-hidden": "true" }, multiple ? labels.browse : labels.browseOne),
      ),
      h(
        "p",
        { id: hintId, className: "ipp-hint" },
        labels.rules(describeAccept(acc), max),
        paste ? ` · ${labels.pasteHint}` : "",
      ),
    ),
    camera
      ? h(
          "div",
          { className: "ipp-row", style: { marginTop: 8 } },
          h(
            "button",
            { type: "button", className: "ipp-btn ghost", onClick: () => camRef.current?.click() },
            `📷 ${labels.camera}`,
          ),
        )
      : null,
    h("input", {
      ref: fileRef,
      type: "file",
      accept: acc.join(","),
      multiple,
      hidden: true,
      tabIndex: -1,
      "aria-hidden": "true",
      onChange: onInput,
      "data-ipp": "file",
    }),
    camera
      ? h("input", {
          ref: camRef,
          type: "file",
          accept: "image/*",
          capture: camera === true ? "environment" : camera,
          hidden: true,
          tabIndex: -1,
          "aria-hidden": "true",
          onChange: onInput,
          "data-ipp": "camera",
        })
      : null,
    h(Rejections, { list: up.rejections, labels, onDismiss: up.dismissRejection }),
    !hideList && up.items.length
      ? h(
          "ul",
          { className: "ipp-list", "aria-label": labels.uploading },
          up.items.map((it) =>
            h(
              "li",
              { key: it.id, className: `ipp-item is-${it.status}`, "data-status": it.status },
              h("img", { className: "ipp-thumb", src: previews.get(it.id), alt: "" }),
              h(
                "div",
                { className: "ipp-meta" },
                h("div", { className: "ipp-name", title: it.name }, it.name),
                h("div", { className: "ipp-status" }, `${formatBytes(it.size)} · ${statusText(it, labels)}`),
                h(
                  "div",
                  {
                    className: "ipp-bar",
                    role: "progressbar",
                    "aria-label": it.name,
                    "aria-valuemin": 0,
                    "aria-valuemax": 100,
                    "aria-valuenow": Math.round(it.progress * 100),
                  },
                  h("span", { style: { width: `${Math.round(it.progress * 100)}%` } }),
                ),
              ),
              h(
                "div",
                { className: "ipp-actions" },
                busy(it.status)
                  ? h("button", { type: "button", className: "ipp-icon-btn", onClick: () => up.cancel(it.id) }, labels.cancel)
                  : null,
                it.status === "error" || it.status === "canceled"
                  ? h("button", { type: "button", className: "ipp-icon-btn", onClick: () => up.retry(it.id) }, labels.retry)
                  : null,
                !busy(it.status)
                  ? h(
                      "button",
                      {
                        type: "button",
                        className: "ipp-icon-btn",
                        "aria-label": `${labels.remove} ${it.name}`,
                        onClick: () => up.remove(it.id),
                      },
                      "×",
                    )
                  : null,
              ),
            ),
          ),
        )
      : null,
    !hideList && finished && up.items.length > 1
      ? h(
          "div",
          { className: "ipp-row", style: { marginTop: 8 } },
          h("button", { type: "button", className: "ipp-btn ghost", onClick: up.clear }, labels.clear),
        )
      : null,
    h(
      "div",
      { className: "ipp-sr", "aria-live": "polite", "aria-atomic": "true" },
      s.active ? labels.progressSummary(s.active, s.percent) : said,
    ),
    h(CropperFor, { up, labels: customLabels }),
  );
}

/**
 * The user's profile photo with a "Change photo" button: pick or drop a photo, crop it round, upload.
 *
 * @param {Omit<UploadOptions, "crop" | "maxFiles"> & {
 *   id?: string | null, name: string, size?: number, unstyled?: boolean, className?: string
 * }} props `id` = the current avatar's image id (or none: initials)
 */
export function AvatarUploader(props) {
  const {
    id,
    name,
    size = 96,
    getSignature,
    signUrl,
    signRequest,
    preset,
    baseUrl,
    accept,
    maxBytes,
    minWidth = 64,
    minHeight = 64,
    maxWidth,
    maxHeight,
    downscale = { maxWidth: 1024, maxHeight: 1024 },
    concurrency,
    timeoutMs,
    onUpload,
    onError,
    onComplete,
    onReject,
    labels: customLabels,
    decode,
    unstyled,
    className,
    ...rest
  } = props;
  useStyles(unstyled);
  const [current, setCurrent] = useState(id ?? null);
  useEffect(() => setCurrent(id ?? null), [id]);
  const up = useImageppUpload({
    getSignature,
    signUrl,
    signRequest,
    preset,
    baseUrl,
    accept,
    maxBytes,
    minWidth,
    minHeight,
    maxWidth,
    maxHeight,
    downscale,
    concurrency: concurrency ?? 1,
    timeoutMs,
    onComplete,
    onReject,
    labels: customLabels,
    decode,
    crop: { circle: true, required: true },
    onUpload: (r, it) => {
      if (r?.id) setCurrent(r.id);
      onUpload?.(r, it);
    },
    onError,
  });
  const labels = up.labels;
  const fileRef = useRef(/** @type {HTMLInputElement | null} */ (null));
  const drop = useDrop((files) => up.addFiles([...(files ?? [])].slice(0, 1)));
  const said = useAnnouncements(up.items, labels);
  const active = up.items.find((it) => busy(it.status));
  const failed = [...up.items].reverse().find((it) => it.status === "error");
  const last = up.items[up.items.length - 1];
  const r = size / 2 + 4;
  const circ = 2 * Math.PI * r;
  const open = () => fileRef.current?.click();

  return h(
    "div",
    { ...rest, className: `ipp-root ipp-avatar-up${className ? ` ${className}` : ""}` },
    h(
      "button",
      {
        type: "button",
        className: `ipp-avatar-drop${drop.dragging ? " is-dragging" : ""}`,
        "aria-label": current ? labels.changePhoto : labels.uploadPhoto,
        onClick: open,
        ...drop.handlers,
      },
      h(Avatar, { key: current ?? "none", id: current, name, size, baseUrl, loading: "eager" }),
      active
        ? h(
            "svg",
            {
              className: "ipp-ring",
              viewBox: `0 0 ${size + 12} ${size + 12}`,
              width: size + 12,
              height: size + 12,
              "aria-hidden": "true",
            },
            h("circle", { cx: size / 2 + 6, cy: size / 2 + 6, r, stroke: "rgba(0,0,0,.15)" }),
            h("circle", {
              cx: size / 2 + 6,
              cy: size / 2 + 6,
              r,
              stroke: "var(--ipp-accent)",
              strokeDasharray: circ,
              strokeDashoffset: circ * (1 - active.progress),
              transform: `rotate(-90 ${size / 2 + 6} ${size / 2 + 6})`,
            }),
          )
        : null,
    ),
    h(
      "div",
      { className: "ipp-row" },
      h(
        "button",
        { type: "button", className: "ipp-btn secondary", onClick: open, disabled: Boolean(active) },
        current ? labels.changePhoto : labels.uploadPhoto,
      ),
      active
        ? h("button", { type: "button", className: "ipp-icon-btn", onClick: () => up.cancel(active.id) }, labels.cancel)
        : null,
      !active && failed && failed === last
        ? h("button", { type: "button", className: "ipp-icon-btn", onClick: () => up.retry(failed.id) }, labels.retry)
        : null,
    ),
    active ? h("div", { className: "ipp-hint", "data-status": "uploading" }, statusText(active, labels)) : null,
    !active && failed && failed === last
      ? h("div", { className: "ipp-hint", role: "alert", style: { color: "var(--ipp-danger)" } }, statusText(failed, labels))
      : null,
    h("input", {
      ref: fileRef,
      type: "file",
      accept: (accept ?? DEFAULT_ACCEPT).join(","),
      hidden: true,
      tabIndex: -1,
      "aria-hidden": "true",
      onChange: (e) => {
        const files = [...(e.target.files ?? [])].slice(0, 1);
        e.target.value = "";
        up.addFiles(files);
      },
      "data-ipp": "file",
    }),
    h(Rejections, { list: up.rejections, labels, onDismiss: up.dismissRejection }),
    h(
      "div",
      { className: "ipp-sr", "aria-live": "polite", "aria-atomic": "true" },
      active ? labels.progressSummary(1, Math.round(active.progress * 100)) : said,
    ),
    h(CropperFor, { up, labels: customLabels }),
  );
}
