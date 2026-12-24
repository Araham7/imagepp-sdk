/**
 * Every text the upload widget shows. Pass your own (all or some) with the `labels` prop:
 *   <UploadWidget labels={{ drop: "यहाँ फ़ोटो छोड़ें", browse: "फ़ोटो चुनें" }} ... />
 * Values that are functions get the numbers / names to put in the sentence.
 */
export const defaultLabels = {
  drop: "Drop photos here",
  dropActive: "Drop to add",
  or: "or",
  browse: "Choose photos",
  browseOne: "Choose a photo",
  camera: "Take a photo",
  pasteHint: "You can also paste an image (Ctrl+V).",
  /** @param {string} accept @param {string} max */
  rules: (accept, max) => `${accept}${max ? `, up to ${max}` : ""}`,
  zoneLabel: "Upload photos: press Enter to choose files, or drop them here",

  // queue
  queued: "Waiting",
  preparing: "Preparing",
  uploading: "Uploading",
  done: "Uploaded",
  failed: "Failed",
  canceled: "Canceled",
  cancel: "Cancel",
  retry: "Retry",
  remove: "Remove",
  clear: "Clear finished",
  /** @param {number} n @param {number} percent */
  progressSummary: (n, percent) => `Uploading ${n} ${n === 1 ? "file" : "files"}: ${percent}%`,
  /** @param {string} name */
  uploadedOne: (name) => `${name} uploaded`,
  /** @param {string} name @param {string} message */
  failedOne: (name, message) => `${name} failed: ${message}`,
  allDone: "All uploads finished",
  animationAsIs: "animation: uploaded as it is (no crop or edits, every frame kept)",
  pdfAsIs: "PDF: uploaded as it is",
  /** @param {number} n */
  pdfPages: (n) => `PDF, ${n} ${n === 1 ? "page" : "pages"}`,
  pdfBadge: "PDF",
  videoBadge: "Video",
  audioBadge: "Sound",
  /** @param {"video" | "audio"} kind */
  mediaAsIs: (kind) => (kind === "video" ? "video: uploaded as it is" : "sound: uploaded as it is"),
  /** @param {number} ms */
  mediaLength: (ms) => {
    const t = Math.round(ms / 1000);
    return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
  },

  // validation
  /** @param {string} name @param {string} accept */
  badType: (name, accept) => `${name}: this kind of file is not allowed (allowed: ${accept})`,
  /** @param {string} name */
  notImage: (name) => `${name}: this is not an image we can read`,
  /** @param {string} name @param {string} max */
  tooBig: (name, max) => `${name}: the file is too big (max ${max})`,
  /** @param {string} name @param {number} w @param {number} h */
  tooSmall: (name, w, h) => `${name}: the picture is too small (at least ${w} × ${h} pixels)`,
  /** @param {string} name @param {number} w @param {number} h */
  tooLarge: (name, w, h) => `${name}: the picture is too large (at most ${w} × ${h} pixels)`,
  /** @param {number} max */
  tooMany: (max) => `You can add at most ${max} ${max === 1 ? "file" : "files"}`,
  dismiss: "Dismiss",

  // errors while uploading
  network: "Upload failed: check the connection (or the file may be bigger than the server allows) and retry",
  /** @param {number} status */
  server: (status) => `The server answered ${status}`,
  signature: "Could not get permission to upload",

  // cropper
  cropTitle: "Crop the photo",
  /** @param {number} i @param {number} n */
  cropCount: (i, n) => `Photo ${i} of ${n}`,
  cropArea: "Crop area. Drag to move, use the corners to resize. Arrow keys move, + and − zoom, R turns.",
  aspect: "Shape",
  free: "Free",
  square: "1:1",
  circle: "Circle",
  zoom: "Zoom",
  zoomIn: "Zoom in",
  zoomOut: "Zoom out",
  rotate: "Turn 90°",
  reset: "Reset",
  useWhole: "Skip cropping",
  confirm: "Use photo",
  cancelCrop: "Cancel",

  // editor
  cropAndEditTitle: "Crop and edit the photo",
  editTitle: "Edit the photo",
  // <ImageEditor> (an image that is already uploaded)
  editorLoading: "Opening the image...",
  editorLoadFailed: "Could not open the image",
  editorSaving: "Saving",
  editorSave: "Save",
  editorSaveWhole: "Save without cropping",
  editorConflict: "Someone saved a newer version of this image. Reopen it to edit the latest one.",
  cropTab: "Crop",
  editTab: "Edit",
  tools: "Tools",
  pen: "Pen",
  highlighter: "Highlighter",
  arrow: "Arrow",
  rect: "Rectangle",
  ellipse: "Ellipse",
  text: "Text",
  blur: "Blur",
  pixelate: "Pixelate",
  erase: "Remove",
  brush: "Brush",
  box: "Box",
  transparent: "Transparent",
  fillColor: "Fill with colour",
  color: "Colour",
  customColor: "Other colour",
  size: "Size",
  strength: "Strength",
  undo: "Undo",
  redo: "Redo",
  clearEdits: "Clear edits",
  drawArea: "Drawing area. Choose a tool, then draw with the mouse, a finger or a pen. Ctrl+Z undoes, Ctrl+Shift+Z redoes.",
  textPlaceholder: "Type, then Enter",
  transparentNote: "Removed parts stay see-through, so this photo will be saved as PNG.",
  /** @param {number} n */
  editsCount: (n) => `${n} ${n === 1 ? "edit" : "edits"}`,

  // avatar
  changePhoto: "Change photo",
  uploadPhoto: "Upload photo",
  /** @param {string} name */
  avatarOf: (name) => `Profile photo of ${name}`,
};

/** @typedef {typeof defaultLabels} Labels */

/**
 * @param {Partial<Labels>} [custom]
 * @returns {Labels}
 */
export function mergeLabels(custom) {
  return custom ? { ...defaultLabels, ...custom } : defaultLabels;
}
