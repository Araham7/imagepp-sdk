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
import {
  AREA_TOOLS,
  applyEdits,
  clearEdits,
  editedCanvas,
  editorSettings,
  emptyEdits,
  fromSource,
  hasTransparency,
  makeCanvas,
  pushEdit,
  redoEdit,
  strengthPixels,
  toSource,
  toolWidth,
  undoEdit,
} from "./edit.js";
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
 * @property {boolean | { tools?: string[], colors?: string[] }} [editor] mark, blur, pixelate and remove parts
 *   before upload; on by default when `crop` is on. Tools: pen, highlighter, arrow, rect, ellipse, text,
 *   blur, pixelate, erase
 * @property {{ maxWidth?: number, maxHeight?: number, quality?: number, type?: string }} [downscale] shrink big photos in the browser first
 * @property {number} [concurrency] default 3
 * @property {number} [timeoutMs]
 * @property {number} [resumableAbove] imagepp 0.19: files bigger than this go up in pieces (default 8 MB, 0 = never)
 * @property {number} [chunkSize] bytes per piece of a resumable upload (default 8 MB)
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
      resumableAbove: options.resumableAbove,
      chunkSize: options.chunkSize,
      labels,
      onUpload: (r, it) => optsRef.current.onUpload?.(r, it),
      onError: (e, it) => optsRef.current.onError?.(e, it),
      onComplete: (items) => optsRef.current.onComplete?.(items),
    });
  }
  const queue = queueRef.current;
  queue.update({
    signUrl: options.signUrl,
    signRequest: options.signRequest,
    preset: options.preset,
    baseUrl,
    labels,
    resumableAbove: options.resumableAbove,
    chunkSize: options.chunkSize,
  });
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
  const editorKey = JSON.stringify(options.editor ?? null);
  const editor = useMemo(
    () => editorSettings(options.editor === undefined ? Boolean(options.crop) : options.editor),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [editorKey, Boolean(options.crop)],
  );
  const dialog = Boolean(crop || editor);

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
    async (file, image, c, rotation, edits = []) => {
      const out = optsRef.current.downscale ?? {};
      try {
        if (needsRender(image, c, rotation, out, edits)) {
          const r = await renderImage(image, { crop: c, rotation, edits, inputType: typeOf(file), name: file.name, ...out });
          queue.add([
            {
              file: r.blob,
              name: r.name,
              width: r.width,
              height: r.height,
              meta: { originalName: file.name, edits: edits.length, switchedType: r.switchedType },
            },
          ]);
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
          else if (v.kind === "pdf" || v.kind === "animation" || v.kind === "video" || v.kind === "audio") {
            // uploaded exactly as they are: no crop / edit / downscale (that would keep only one frame or
            // page); the list says so
            const width = v.image?.width ?? 0, height = v.image?.height ?? 0;
            v.image?.close();
            queue.add([{ file, name: file.name, width, height, meta: { kind: v.kind, frames: v.frames } }]);
          } else if (dialog) accepted.push({ key: ++keyRef.current, file, image: v.image });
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
      dialog,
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
    editor,
    labels,
    queue,
    summary: queue.summary(),
    /** position of the photo being cropped in its batch */
    cropIndex: pending.length ? pending[0].key - batchRef.current.first + 1 : 0,
    cropCount: pending.length ? batchRef.current.total : 0,
    isUploading: items.some((it) => it.status === "queued" || it.status === "signing" || it.status === "uploading"),
    addFiles,
    /** finish cropping / editing the first pending photo @param {{ crop: Crop, rotation: number, edits?: import("./edit.js").EditOp[] }} r */
    confirmCrop: async (r) => {
      const p = takePending();
      if (p) await enqueue(p.file, p.image, r.crop, r.rotation, r.edits ?? []);
    },
    /** upload the first pending photo uncropped (its edits, if any, are kept) @param {{ edits?: import("./edit.js").EditOp[] }} [r] */
    skipCrop: async (r) => {
      const p = takePending();
      if (p) await enqueue(p.file, p.image, null, 0, r?.edits ?? []);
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
 * @param {(r: { crop: Crop, rotation: number, edits: import("./edit.js").EditOp[] }) => void} props.onConfirm
 * @param {(r: { edits: import("./edit.js").EditOp[] }) => void} [props.onSkip]
 * @param {boolean} [props.cropEnabled] false: only the editor (the whole photo is kept)
 * @param {{ tools: string[], colors: string[] } | null} [props.editor] from editorSettings(); null = no editor
 * @param {string} [props.inputType] e.g. "image/jpeg" (to say when removed parts make it a PNG)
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
    cropEnabled = true,
    editor = null,
    inputType,
  } = props;
  const labels = useMemo(() => mergeLabels(props.labels), [props.labels]);
  const [mode, setMode] = useState(cropEnabled ? "crop" : "edit");
  const editing = mode === "edit" && Boolean(editor);
  const [edits, setEdits] = useState(emptyEdits);
  const [tool, setTool] = useState(editor?.tools[0] ?? "pen");
  const [color, setColor] = useState(editor?.colors[0] ?? "#ef4444");
  const [size, setSize] = useState(4);
  const [strength, setStrength] = useState(5);
  const [areaMode, setAreaMode] = useState("brush");
  const [eraseFill, setEraseFill] = useState(false);
  const [live, setLive] = useState(/** @type {import("./edit.js").EditOp | null} */ (null));
  const liveRef = useRef(/** @type {import("./edit.js").EditOp | null} */ (null));
  const textRef = useRef(/** @type {any} */ (null)); // the open text box, read by commit (no stale closures)
  const [textBox, setTextBoxState] = useState(
    /** @type {{ left: number, top: number, at: [number, number], value: string } | null} */ (null),
  );
  const setTextBox = (tb) => {
    textRef.current = tb;
    setTextBoxState(tb);
  };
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
  const state = useRef({ crop, dims, aspect, editing: false });
  state.current = { crop, dims, aspect, editing };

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

  // the preview with the edits drawn in (redone only when the edits change)
  const previewScale = preview
    ? /** @type {any} */ (preview.width || /** @type {any} */ (preview).naturalWidth || image.width) / image.width
    : 1;
  const editedPreview = useMemo(
    () => (preview && edits.ops.length ? editedCanvas(preview, image.width, image.height, edits.ops, previewScale) : null),
    [preview, edits.ops, image, previewScale],
  );

  // draw
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !box.w || !preview) return;
    let pic = editedPreview ?? preview;
    if (live) {
      // the stroke being drawn, on a copy
      const tmp = makeCanvas(image.width * previewScale, image.height * previewScale);
      tmp.getContext("2d").drawImage(/** @type {any} */ (pic), 0, 0, tmp.width, tmp.height);
      applyEdits(tmp, [live], tmp.width / image.width);
      pic = /** @type {any} */ (tmp);
    }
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
    if (hasTransparency(edits.ops) || (live && hasTransparency([live]))) {
      // see-through parts show a chequerboard
      const t = makeCanvas(16, 16);
      const tg = t.getContext("2d");
      tg.fillStyle = "#e2e8f0";
      tg.fillRect(0, 0, 16, 16);
      tg.fillStyle = "#94a3b8";
      tg.fillRect(0, 0, 8, 8);
      tg.fillRect(8, 8, 8, 8);
      g.save();
      g.scale(1 / scale, 1 / scale);
      g.fillStyle = /** @type {any} */ (g.createPattern(/** @type {any} */ (t), "repeat"));
      g.fillRect(0, 0, dims.width * scale, dims.height * scale);
      g.restore();
    }
    applyRotation(g, image.width, image.height, rotation);
    g.drawImage(/** @type {any} */ (pic), 0, 0, image.width, image.height);
    g.restore();
    if (editing && !cropEnabled) return; // editor only: the whole photo, no frame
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
    g.fillStyle = editing ? "rgba(15,23,42,0.35)" : "rgba(15,23,42,0.62)";
    g.fill("evenodd");
    g.restore();
    if (editing) {
      // while editing: only a thin frame shows what the crop keeps
      g.setLineDash([6, 4]);
      g.strokeStyle = "rgba(255,255,255,0.8)";
      g.lineWidth = 1;
      if (circle) {
        g.beginPath();
        g.ellipse(cx + cw / 2, cy + ch / 2, cw / 2, ch / 2, 0, 0, Math.PI * 2);
        g.stroke();
      } else g.strokeRect(cx, cy, cw, ch);
      return;
    }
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
  }, [
    box,
    preview,
    editedPreview,
    live,
    editing,
    cropEnabled,
    previewScale,
    crop,
    rotation,
    scale,
    ox,
    oy,
    image,
    dims.width,
    dims.height,
    circle,
  ]);

  // wheel zoom (non-passive, so the page does not scroll)
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const onWheel = (e) => {
      e.preventDefault();
      if (state.current.editing) return;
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

  // ---- editing: pointer -> source pixels
  const sourcePoint = (e) => {
    const el = stageRef.current;
    const p = toImage(e, el);
    const x = Math.min(Math.max(p.x, 0), dims.width);
    const y = Math.min(Math.max(p.y, 0), dims.height);
    return /** @type {[number, number]} */ (toSource([x, y], rotation, image.width, image.height));
  };

  const commitText = () => {
    const tb = textRef.current;
    if (!tb) return;
    textRef.current = null;
    if (tb.value.trim()) {
      const op = {
        tool: "text",
        color,
        size: toolWidth("text", size) / view.current.scale,
        at: tb.at,
        text: tb.value,
        angle: (-rotation * Math.PI) / 180,
      };
      setEdits((st) => pushEdit(st, /** @type {any} */ (op)));
    }
    setTextBox(null);
  };

  const editDown = (e) => {
    const el = stageRef.current;
    if (!el) return;
    if (e.button !== undefined && e.button > 0) return;
    if (pointers.current.size > 0) {
      // a second finger: no drawing (stops the stroke)
      pointers.current.set(e.pointerId, true);
      liveRef.current = null;
      setLive(null);
      return;
    }
    pointers.current.set(e.pointerId, true);
    el.setPointerCapture?.(e.pointerId);
    const at = sourcePoint(e);
    if (tool === "text") {
      e.preventDefault(); // keep the focus in the new text box (no focus move to the stage)
      commitText();
      const r = el.getBoundingClientRect();
      setTextBox({ left: e.clientX - r.left, top: e.clientY - r.top, at, value: "" });
      return;
    }
    const k = view.current.scale;
    const width = toolWidth(tool, size) / k;
    const area = AREA_TOOLS.includes(tool);
    /** @type {any} */
    let op;
    if (area) {
      const extra = {
        strength: tool === "erase" ? undefined : strengthPixels(/** @type {any} */ (tool), strength, image.width, image.height),
        fill: tool === "erase" ? (eraseFill ? color : null) : undefined,
      };
      op =
        areaMode === "rect"
          ? { tool, mode: "rect", from: at, to: at, ...extra }
          : { tool, mode: "brush", width, points: [at], ...extra };
    } else if (tool === "pen" || tool === "highlighter") op = { tool, color, width, points: [at] };
    else op = { tool, color, width, from: at, to: at };
    liveRef.current = op;
    setLive(op);
  };

  const editMove = (e) => {
    const op = liveRef.current;
    if (!op || !pointers.current.has(e.pointerId)) return;
    const at = sourcePoint(e);
    let next;
    if (op.points) {
      const last = op.points[op.points.length - 1];
      if (Math.hypot(at[0] - last[0], at[1] - last[1]) * view.current.scale < 2) return;
      next = { ...op, points: [...op.points, at] };
    } else next = { ...op, to: at };
    liveRef.current = next;
    setLive(next);
  };

  const editUp = (e) => {
    pointers.current.delete(e.pointerId);
    const op = liveRef.current;
    liveRef.current = null;
    setLive(null);
    if (op) setEdits((st) => pushEdit(st, op));
  };

  const undo = () => setEdits(undoEdit);
  const redo = () => setEdits(redoEdit);

  const onPointerDown = (e) => {
    const el = stageRef.current;
    if (!el) return;
    if (editing) return editDown(e);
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
    if (editing) {
      el.style.cursor = tool === "text" ? "text" : "crosshair";
      return editMove(e);
    }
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
    if (editing) return editUp(e);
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
    if (editing) {
      if (e.key === "Enter" && !textBox) {
        e.preventDefault();
        onConfirm({ crop, rotation, edits: edits.ops });
      }
      return;
    }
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
    else if (k === "Enter") onConfirm({ crop, rotation, edits: edits.ops });
    else used = false;
    if (used) e.preventDefault();
  };

  // Escape closes; Tab stays inside the dialog
  const onDialogKey = (e) => {
    const typing = /** @type {HTMLElement} */ (e.target)?.classList?.contains("ipp-textbox");
    if (editor && !typing && (e.ctrlKey || e.metaKey) && (e.key === "z" || e.key === "Z" || e.key === "y" || e.key === "Y")) {
      e.preventDefault();
      if (e.key === "y" || e.key === "Y" || e.shiftKey) redo();
      else undo();
      return;
    }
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
        h("h2", { id: titleId }, editor ? (cropEnabled ? labels.cropAndEditTitle : labels.editTitle) : labels.cropTitle),
        count > 1 ? h("span", { className: "ipp-hint" }, labels.cropCount(index ?? 1, count)) : null,
      ),
      editor && cropEnabled
        ? h(
            "div",
            { className: "ipp-tabs", role: "tablist" },
            [
              ["crop", labels.cropTab],
              ["edit", labels.editTab],
            ].map(([m, text]) =>
              h(
                "button",
                {
                  key: m,
                  type: "button",
                  role: "tab",
                  className: "ipp-tab",
                  "aria-selected": mode === m,
                  "data-mode": m,
                  onClick: () => {
                    if (textBox) commitText();
                    setMode(m);
                  },
                },
                text,
                m === "edit" && edits.ops.length ? ` (${edits.ops.length})` : "",
              ),
            ),
          )
        : null,
      h(
        "div",
        {
          className: "ipp-stage",
          ref: stageRef,
          tabIndex: 0,
          role: "application",
          "aria-roledescription": editing ? "drawing area" : "crop area",
          "aria-label": editing ? labels.drawArea : labels.cropArea,
          "aria-describedby": helpId,
          "data-crop": `${Math.round(crop.x)},${Math.round(crop.y)},${Math.round(crop.w)},${Math.round(crop.h)}`,
          "data-rotation": rotation,
          "data-size": `${dims.width}x${dims.height}`,
          "data-mode": editing ? "edit" : "crop",
          "data-edits": edits.ops.length,
          onPointerDown,
          onPointerMove,
          onPointerUp,
          onPointerCancel: onPointerUp,
          onKeyDown: onStageKey,
        },
        h("canvas", { ref: canvasRef, "aria-hidden": "true" }),
        textBox
          ? h("input", {
              className: "ipp-textbox",
              autoFocus: true,
              ref: (el) => {
                if (el && document.activeElement !== el) requestAnimationFrame(() => el.isConnected && el.focus());
              },
              value: textBox.value,
              placeholder: labels.textPlaceholder,
              "aria-label": labels.text,
              style: {
                left: textBox.left,
                top: textBox.top,
                color,
                fontSize: Math.max(12, Math.min(48, toolWidth("text", size))),
              },
              onPointerDown: (e) => e.stopPropagation(),
              onChange: (e) => setTextBox({ ...textBox, value: e.target.value }),
              onKeyDown: (e) => {
                e.stopPropagation();
                if (e.key === "Enter") {
                  e.preventDefault();
                  commitText();
                  stageRef.current?.focus();
                } else if (e.key === "Escape") {
                  e.preventDefault();
                  setTextBox(null);
                  stageRef.current?.focus();
                }
              },
              onBlur: () => commitText(),
            })
          : null,
      ),
      h("p", { id: helpId, className: "ipp-sr" }, editing ? labels.drawArea : labels.cropArea),
      editing
        ? h(EditBar, {
            labels,
            editor,
            tool,
            setTool: (t) => {
              if (textBox) commitText();
              setTool(t);
            },
            color,
            setColor,
            size,
            setSize,
            strength,
            setStrength,
            areaMode,
            setAreaMode,
            eraseFill,
            setEraseFill,
            canUndo: edits.ops.length > 0,
            canRedo: edits.undone.length > 0,
            undo,
            redo,
            clear: () => setEdits(clearEdits),
            turn,
            count: edits.ops.length,
            note: hasTransparency(edits.ops) && (!inputType || inputType === "image/jpeg") ? labels.transparentNote : "",
          })
        : null,
      editing
        ? null
        : h(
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
        !required && onSkip && cropEnabled
          ? h(
              "button",
              { type: "button", className: "ipp-btn secondary", onClick: () => onSkip({ edits: edits.ops }) },
              labels.useWhole,
            )
          : null,
        h(
          "button",
          {
            type: "button",
            className: "ipp-btn",
            "data-ipp": "confirm",
            onClick: () => onConfirm({ crop, rotation, edits: edits.ops }),
          },
          labels.confirm,
        ),
      ),
    ),
  );
}

const TOOL_GLYPHS = {
  pen: "✎",
  highlighter: "▬",
  arrow: "↗",
  rect: "▭",
  ellipse: "◯",
  text: "T",
  blur: "◌",
  pixelate: "▦",
  erase: "⌫",
};

function Chips({ label, options, value, onChange }) {
  return h(
    "div",
    { className: "ipp-chips", role: "radiogroup", "aria-label": label },
    options.map(([v, text]) =>
      h(
        "button",
        {
          key: v,
          type: "button",
          className: "ipp-chip",
          role: "radio",
          "aria-checked": value === v,
          onClick: () => onChange(v),
          "data-value": v,
        },
        text,
      ),
    ),
  );
}

/** The editor's toolbar: tools, colours, size, strength, undo / redo. */
function EditBar(p) {
  const { labels: L, editor, tool } = p;
  const area = AREA_TOOLS.includes(tool);
  const usesColor = !area || (tool === "erase" && p.eraseFill);
  const usesSize = !(area && p.areaMode === "rect");
  return h(
    "div",
    { className: "ipp-editbar" },
    h(
      "div",
      { className: "ipp-toolrow", role: "radiogroup", "aria-label": L.tools },
      editor.tools.map((t) =>
        h(
          "button",
          {
            key: t,
            type: "button",
            className: "ipp-tool",
            role: "radio",
            "aria-checked": tool === t,
            "data-tool": t,
            title: L[t],
            onClick: () => p.setTool(t),
          },
          h("span", { className: "ipp-glyph", "aria-hidden": "true" }, TOOL_GLYPHS[t]),
          L[t],
        ),
      ),
    ),
    h(
      "div",
      { className: "ipp-toolrow" },
      area
        ? h(Chips, {
            label: L.tools,
            options: [
              ["brush", L.brush],
              ["rect", L.box],
            ],
            value: p.areaMode,
            onChange: p.setAreaMode,
          })
        : null,
      tool === "erase"
        ? h(Chips, {
            label: L.erase,
            options: [
              ["transparent", L.transparent],
              ["fill", L.fillColor],
            ],
            value: p.eraseFill ? "fill" : "transparent",
            onChange: (v) => p.setEraseFill(v === "fill"),
          })
        : null,
      usesColor
        ? h(
            "div",
            { className: "ipp-swatches", role: "radiogroup", "aria-label": L.color },
            editor.colors.map((c) =>
              h("button", {
                key: c,
                type: "button",
                className: "ipp-swatch",
                role: "radio",
                "aria-checked": p.color.toLowerCase() === c.toLowerCase(),
                "aria-label": c,
                "data-color": c,
                style: { background: c },
                onClick: () => p.setColor(c),
              }),
            ),
            h("input", {
              type: "color",
              "aria-label": L.customColor,
              value: /^#[0-9a-f]{6}$/i.test(p.color) ? p.color : "#ef4444",
              onChange: (e) => p.setColor(e.target.value),
            }),
          )
        : null,
      usesSize
        ? h(
            "label",
            { className: "ipp-slider" },
            L.size,
            h("input", {
              type: "range",
              min: 1,
              max: 20,
              step: 1,
              value: p.size,
              "data-ipp": "size",
              onChange: (e) => p.setSize(Number(e.target.value)),
            }),
          )
        : null,
      tool === "blur" || tool === "pixelate"
        ? h(
            "label",
            { className: "ipp-slider" },
            L.strength,
            h("input", {
              type: "range",
              min: 1,
              max: 10,
              step: 1,
              value: p.strength,
              "data-ipp": "strength",
              onChange: (e) => p.setStrength(Number(e.target.value)),
            }),
          )
        : null,
    ),
    h(
      "div",
      { className: "ipp-toolrow" },
      h(
        "button",
        { type: "button", className: "ipp-tool", onClick: p.undo, disabled: !p.canUndo, "data-ipp": "undo", title: "Ctrl+Z" },
        `↶ ${L.undo}`,
      ),
      h(
        "button",
        {
          type: "button",
          className: "ipp-tool",
          onClick: p.redo,
          disabled: !p.canRedo,
          "data-ipp": "redo",
          title: "Ctrl+Shift+Z",
        },
        `↷ ${L.redo}`,
      ),
      h(
        "button",
        { type: "button", className: "ipp-tool", onClick: p.clear, disabled: !p.canUndo, "data-ipp": "clear" },
        L.clearEdits,
      ),
      h("button", { type: "button", className: "ipp-tool", onClick: p.turn, "data-ipp": "turn" }, `⟳ ${L.rotate}`),
      p.count ? h("span", { className: "ipp-hint", "aria-live": "polite" }, L.editsCount(p.count)) : null,
    ),
    p.note ? h("p", { className: "ipp-note", role: "status" }, p.note) : null,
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

function kindNote(it, labels) {
  const k = it.meta?.kind;
  if (k === "animation") return labels.animationAsIs;
  if (k === "pdf") return it.result?.pages ? labels.pdfPages(it.result.pages) : labels.pdfAsIs;
  if (k === "video" || k === "audio") return it.result?.duration ? labels.mediaLength(it.result.duration) : labels.mediaAsIs(k);
  return "";
}

/** a server URL of page 1 / frame 1, small: `/img/<id>` -> `/img/pg_1,w_<px>/<id>` */
export function serverThumb(result, px = 120) {
  const url = typeof result?.url === "string" ? result.url : "";
  const m = /^(.*\/img\/)([^/?#]+)$/.exec(url);
  return m ? `${m[1]}pg_1,w_${px}/${m[2]}` : "";
}

/** a still of a video (poster) or a sound (waveform), small: `/img/<id>` -> `/img/w_<px>,f_jpg/<id>` */
export function mediaThumb(result, px = 120) {
  const url = typeof result?.url === "string" ? result.url : "";
  const m = /^(.*\/img\/)([^/?#]+)$/.exec(url);
  if (!m) return "";
  return result.kind === "audio" ? `${m[1]}fl_waveform,w_${px},h_${Math.round(px / 2)},f_png/${m[2]}` : `${m[1]}w_${px},f_jpg/${m[2]}`;
}

function Thumb({ it, src, labels }) {
  const [failed, setFailed] = useState(false); // e.g. signed delivery: keep the PDF card
  const mk = it.meta?.kind;
  if (mk === "video" || mk === "audio") {
    const thumb = it.status === "done" ? mediaThumb(it.result, 120) : "";
    if (thumb && !failed)
      return h("img", { className: "ipp-thumb", src: thumb, alt: "", "data-ipp": "media-thumb", onError: () => setFailed(true) });
    return h(
      "span",
      { className: "ipp-thumb ipp-thumb-media", "aria-hidden": "true", "data-ipp": "media-card" },
      mk === "video" ? labels.videoBadge : labels.audioBadge,
    );
  }
  if (it.meta?.kind === "pdf") {
    const thumb = it.status === "done" ? serverThumb(it.result, 120) : "";
    if (thumb && !failed)
      return h("img", { className: "ipp-thumb", src: thumb, alt: "", "data-ipp": "pdf-thumb", onError: () => setFailed(true) });
    return h("span", { className: "ipp-thumb ipp-thumb-pdf", "aria-hidden": "true", "data-ipp": "pdf-card" }, labels.pdfBadge);
  }
  // an animated GIF / WebP plays in <img> by itself
  return h("img", { className: "ipp-thumb", src, alt: "", "data-ipp": it.meta?.kind === "animation" ? "animated-thumb" : undefined });
}

function statusText(it, labels) {
  const note = kindNote(it, labels);
  const text = baseStatus(it, labels);
  return note ? `${text} · ${note}` : text;
}

function baseStatus(it, labels) {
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
  if (!p || !(up.crop || up.editor)) return null;
  return h(Cropper, {
    key: p.key,
    image: p.image,
    cropEnabled: Boolean(up.crop),
    editor: up.editor,
    inputType: typeOf(p.file),
    aspects: up.crop ? up.crop.aspects : ["free"],
    start: up.crop?.start,
    customAspect: up.crop?.custom ?? null,
    required: up.crop ? up.crop.required : false,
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
    editor,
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
    editor,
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
              h(Thumb, { it, src: previews.get(it.id), labels }),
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
 * }} props `id` = the current avatar's image id (or none: initials). `editor` is off unless you pass it.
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
    editor = false,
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
    editor,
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
