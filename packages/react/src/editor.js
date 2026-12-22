"use client";
/**
 * <ImageEditor> — open an image that is already in imagepp, crop / turn / mark / blur it, and save the
 * result as its new version (imagepp 0.17). The id, URLs, folder, tags and access stay the same; the
 * old version is kept in its history (restore it from the API or the dashboard).
 *
 *   const [editing, setEditing] = useState(false);
 *   {editing && (
 *     <ImageEditor id={photo.id} version={photo.version} signUrl="/api/imagepp/sign"
 *                  onSave={(img) => { setPhoto(img); setEditing(false); }} onCancel={() => setEditing(false)} />
 *   )}
 *
 * Your sign route must allow it: signUploadHandler(imagepp, { replace: (req, { id }) => mayEdit(req.user, id) }).
 * The browser fetches the image: your site must be in the server's CLIENT_URL (CORS), or pass `src`
 * (a signed URL for a private image, or your own proxy).
 *
 * With `version`, a save over someone else's newer version is refused (onError, status 409) instead of
 * quietly throwing their work away.
 */
import { createElement as h, useEffect, useMemo, useRef, useState, useContext } from "react";

import { imageUrl } from "@imagepp/js";
import { ImageppContext } from "./image.js";
import { Cropper } from "./widget.js";
import { UploadQueue, decodeImage, needsRender, renderImage, typeOf } from "./upload.js";
import { mergeLabels } from "./labels.js";
import { editorSettings } from "./edit.js";
import { injectStyles } from "./styles.js";

/**
 * @param {Object} props
 * @param {string} props.id the imagepp image id
 * @param {number} [props.version] the version you show the user (from the API): edit exactly that one, and
 *   refuse the save (409) if someone saved another version meanwhile
 * @param {string} [props.src] where to load the image from (default /img/v<version>/<id> on the provider's server)
 * @param {string} [props.signUrl] your sign route (it gets { name, size, type, width, height, replace: { id, version } })
 * @param {(info: object) => Promise<{ uploadUrl: string, fields: Record<string, string> }>} [props.getSignature] or sign yourself
 * @param {RequestInit} [props.signRequest] extra fetch options for signUrl
 * @param {boolean | { aspects?: string[], start?: string }} [props.crop] default true
 * @param {boolean | { tools?: string[], colors?: string[] }} [props.editor] marks, blur, pixelate, erase; default true
 * @param {{ maxWidth?: number, maxHeight?: number, type?: string, quality?: number }} [props.output] how the result is encoded
 * @param {(image: object) => void} [props.onSave] the image as the server has it now (new version)
 * @param {(error: Error & { status?: number }) => void} [props.onError]
 * @param {(info?: { unchanged?: boolean }) => void} [props.onCancel] closed without saving (or nothing was changed)
 * @param {Record<string, any>} [props.labels]
 * @param {string} [props.baseUrl] instead of <ImageppProvider>
 * @param {boolean} [props.unstyled]
 */
export function ImageEditor(props) {
  const { id, version, src, signUrl, getSignature, signRequest, output, onSave, onError, onCancel, baseUrl, unstyled } = props;
  const labels = useMemo(() => {
    const l = mergeLabels(props.labels);
    // the editor saves: its buttons say so (unless you gave your own words)
    return { ...l, confirm: props.labels?.confirm ?? l.editorSave, useWhole: props.labels?.useWhole ?? l.editorSaveWhole };
  }, [props.labels]);
  const { baseUrl: ctxBase } = useContext(ImageppContext);
  const base = baseUrl ?? ctxBase;
  if (!src && !base) throw new Error("@imagepp/react: <ImageEditor> needs <ImageppProvider baseUrl=...>, baseUrl or src");
  if (!signUrl && !getSignature) throw new Error("@imagepp/react: <ImageEditor> needs signUrl or getSignature");
  const from = src ?? imageUrl(base, id, version ? { version } : {});
  const editor = useMemo(() => editorSettings(props.editor ?? true), [JSON.stringify(props.editor ?? true)]); // eslint-disable-line react-hooks/exhaustive-deps
  const crop = props.crop ?? true;
  const aspects = typeof crop === "object" && crop.aspects ? crop.aspects : ["free", "1:1", "4:3", "16:9"];

  const cb = useRef(props);
  cb.current = props;
  const [state, setState] = useState(
    /** @type {{ step: string, image?: any, file?: Blob, error?: string, progress?: number }} */ ({ step: "loading" }),
  );

  useEffect(() => {
    if (!unstyled) injectStyles();
  }, [unstyled]);

  // load the image
  useEffect(() => {
    let gone = false;
    let decoded;
    setState({ step: "loading" });
    (async () => {
      try {
        const res = await fetch(from, { credentials: "omit", cache: "no-store" });
        if (!res.ok) throw Object.assign(new Error(`${labels.editorLoadFailed} (${res.status})`), { status: res.status });
        const blob = await res.blob();
        decoded = await decodeImage(blob);
        if (gone) return decoded.close();
        setState({ step: "edit", image: decoded, file: blob });
      } catch (e) {
        if (gone) return;
        setState({ step: "error", error: e.message });
        cb.current.onError?.(e);
      }
    })();
    return () => {
      gone = true;
      decoded?.close?.();
    };
  }, [from]); // eslint-disable-line react-hooks/exhaustive-deps

  // one queue for the save
  const queue = useMemo(
    () =>
      new UploadQueue({
        signUrl,
        getSignature: getSignature && ((i) => cb.current.getSignature(i)),
        signRequest,
        concurrency: 1,
        labels,
        onUpload: (img) => cb.current.onSave?.(img),
        onError: (e) => {
          const conflict = e.status === 409;
          setState((s) => ({ ...s, step: "edit", error: conflict ? labels.editorConflict : e.message }));
          cb.current.onError?.(e);
        },
      }),
    [signUrl], // eslint-disable-line react-hooks/exhaustive-deps
  );
  useEffect(
    () =>
      queue.subscribe(() => {
        const it = queue.getSnapshot()[0];
        if (it && it.status === "uploading") setState((s) => ({ ...s, progress: it.progress }));
      }),
    [queue],
  );
  useEffect(() => () => queue.cancelAll(), [queue]);

  const save = async (r, withCrop) => {
    const image = state.image;
    const edits = r?.edits ?? [];
    const c = withCrop ? r.crop : null;
    const rotation = withCrop ? r.rotation : 0;
    if (!needsRender(image, c, rotation, output ?? {}, edits)) {
      onCancel?.({ unchanged: true });
      return;
    }
    setState((s) => ({ ...s, step: "saving", error: undefined, progress: 0 }));
    try {
      const out = await renderImage(image, { crop: c, rotation, edits, inputType: typeOf(state.file), name: id, ...output });
      queue.clear();
      queue.add([{ file: out.blob, name: out.name, width: out.width, height: out.height, meta: { replace: { id, version } } }]);
    } catch (e) {
      setState((s) => ({ ...s, step: "edit", error: e.message }));
      onError?.(e);
    }
  };

  if (state.step === "loading" || state.step === "error")
    return h(
      "div",
      { className: "ipp-root" },
      h(
        "div",
        { className: "ipp-modal" },
        h(
          "div",
          {
            className: "ipp-dialog",
            role: "dialog",
            "aria-modal": "true",
            "aria-label": labels.editTitle,
            style: { padding: 24, textAlign: "center", maxWidth: 360 },
          },
          state.step === "loading" ? h("p", { role: "status" }, labels.editorLoading) : h("p", { role: "alert" }, state.error),
          h("button", { type: "button", className: "ipp-btn", onClick: () => onCancel?.() }, labels.cancel),
        ),
      ),
    );

  return h(
    "div",
    { className: "ipp-root ipp-image-editor" },
    h(Cropper, {
      image: state.image,
      cropEnabled: Boolean(crop),
      editor,
      inputType: typeOf(state.file),
      aspects,
      start: typeof crop === "object" ? crop.start : undefined,
      required: false,
      labels,
      onConfirm: (r) => save(r, true),
      onSkip: (r) => save(r, false),
      onCancel: () => onCancel?.(),
    }),
    (state.step === "saving" || state.error) &&
      h(
        "div",
        {
          role: state.error ? "alert" : "status",
          className: "ipp-editor-status",
          style: {
            position: "fixed",
            left: "50%",
            bottom: 24,
            transform: "translateX(-50%)",
            zIndex: 2147483647,
            background: state.error ? "#b91c1c" : "#111827",
            color: "#fff",
            padding: "10px 16px",
            borderRadius: 8,
            boxShadow: "0 4px 16px rgba(0,0,0,.3)",
            maxWidth: "90vw",
            fontSize: 14,
          },
        },
        state.error ?? `${labels.editorSaving}... ${state.progress ?? 0}%`,
      ),
  );
}
