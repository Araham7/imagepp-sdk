"use client";
/**
 * The imagepp Media Library (imagepp 0.21) in React: pick or upload pictures, videos and sounds that are
 * already on your imagepp server. Same protocol as the server's /admin/media-library.js loader.
 *
 *   // a popup; the user logs in to the imagepp dashboard there
 *   <MediaLibraryButton multiple kind="video" onSelect={(assets) => save(assets)}>Choose videos</MediaLibraryButton>
 *
 *   // inside your page: your server asks imagepp for a token (POST /api/v1/embed/token {origin}, with its key)
 *   <MediaLibrary getToken={() => fetch("/api/imagepp/embed-token").then((r) => r.json()).then((d) => d.token)}
 *                 height={600} onSelect={(assets) => save(assets)} onClose={() => setOpen(false)} />
 *
 *   const lib = useMediaLibrary({ onSelect });  lib.open();   // your own button
 *
 * The server needs your site's origin in EMBED_ORIGINS. Each asset: {id, kind, format, width, height,
 * duration, bytes, folder, tags, context, url, versionUrl, secureUrl, derivedUrl?, thumbnailUrl}.
 */
import { createElement as h, useCallback, useContext, useEffect, useRef, useState } from "react";
import { ImageppContext } from "./image.js";

const QUERY_KEYS = [
  ["multiple", "multiple"],
  ["kind", "kind"],
  ["folder", "folder"],
  ["transformation", "transformation"],
  ["videoTransformation", "videoTransformation"],
  ["audioTransformation", "audioTransformation"],
  ["maxFiles", "max"],
];

/**
 * The library page's URL.
 * @param {string} server imagepp's base URL
 * @param {{multiple?: boolean, kind?: string, folder?: string, transformation?: string,
 *   videoTransformation?: string, audioTransformation?: string, maxFiles?: number}} [options]
 * @param {string} origin your page's origin (where the picks are sent)
 * @param {string} [token] inline mode: the token from POST /api/v1/embed/token
 */
export function mediaLibraryUrl(server, options, origin, token) {
  if (!server) throw new Error("imagepp media library: a server (baseUrl) is required");
  const base = String(server).replace(/\/+$/, "");
  const q = new URLSearchParams();
  q.set("origin", origin);
  const o = options || {};
  for (const [key, name] of QUERY_KEYS) {
    const v = o[key];
    if (v === undefined || v === null || v === false || v === "") continue;
    q.set(name, v === true ? "1" : String(v));
  }
  if (token) q.set("mode", "inline");
  return `${base}/admin/embed?${q.toString()}${token ? "#token=" + encodeURIComponent(token) : ""}`;
}

/**
 * What a message from the library means for us: {type: "select", assets} | {type: "close"} | null.
 * Only messages from the imagepp server's origin and from our own popup / iframe count.
 */
export function readLibraryMessage(event, serverOrigin, source) {
  if (!event || event.origin !== serverOrigin || !source || event.source !== source) return null;
  const d = event.data || {};
  if (d.type === "imagepp:select" && Array.isArray(d.assets)) return { type: "select", assets: d.assets };
  if (d.type === "imagepp:close") return { type: "close" };
  return null;
}

function useServer(server) {
  const ctx = useContext(ImageppContext);
  return server || ctx.baseUrl;
}

/**
 * Open the library in a popup from your own button.
 * @returns {{ open: () => void, close: () => void, isOpen: boolean, error: Error | null }}
 */
export function useMediaLibrary(options = {}) {
  const server = useServer(options.server);
  const opts = useRef(options);
  opts.current = options;
  const win = useRef(null);
  const [isOpen, setOpen] = useState(false);
  const [error, setError] = useState(null);

  const close = useCallback(() => {
    if (win.current && !win.current.closed) win.current.close();
    win.current = null;
    setOpen(false);
  }, []);

  useEffect(() => {
    if (!isOpen) return undefined;
    const origin = new URL(server).origin;
    const onMessage = (e) => {
      const m = readLibraryMessage(e, origin, win.current);
      if (!m) return;
      if (m.type === "select") opts.current.onSelect?.(m.assets);
      else close();
    };
    window.addEventListener("message", onMessage);
    const timer = window.setInterval(() => {
      if (win.current && win.current.closed) {
        win.current = null;
        setOpen(false);
      }
    }, 500);
    return () => {
      window.removeEventListener("message", onMessage);
      window.clearInterval(timer);
      opts.current.onClose?.();
    };
  }, [isOpen, server, close]);

  useEffect(() => () => win.current && !win.current.closed && win.current.close(), []);

  const open = useCallback(() => {
    setError(null);
    if (win.current && !win.current.closed) {
      win.current.focus();
      return;
    }
    try {
      const url = mediaLibraryUrl(server, opts.current, window.location.origin);
      const w = Math.min(1100, window.screen.availWidth - 40);
      const hh = Math.min(800, window.screen.availHeight - 60);
      const left = Math.max(0, (window.screen.availWidth - w) / 2);
      const top = Math.max(0, (window.screen.availHeight - hh) / 2);
      // no "noopener": the library answers through window.opener
      const popup = window.open(url, "imagepp-media-library", `popup=yes,width=${w},height=${hh},left=${left},top=${top}`);
      if (!popup) throw new Error("imagepp media library: the popup was blocked (open it from a click)");
      win.current = popup;
      setOpen(true);
    } catch (e) {
      setError(e);
      opts.current.onError?.(e);
    }
  }, [server]);

  return { open, close, isOpen, error };
}

/**
 * A button that opens the library in a popup.
 * Props: the options of useMediaLibrary (server?, multiple, kind, folder, transformation,
 * videoTransformation, audioTransformation, maxFiles, onSelect, onClose, onError) + any button props.
 */
export function MediaLibraryButton({
  server, multiple, kind, folder, transformation, videoTransformation, audioTransformation, maxFiles,
  onSelect, onClose, onError, children, ...rest
}) {
  const lib = useMediaLibrary({
    server, multiple, kind, folder, transformation, videoTransformation, audioTransformation, maxFiles, onSelect, onClose, onError,
  });
  return h(
    "button",
    {
      type: "button",
      ...rest,
      onClick: (e) => {
        rest.onClick?.(e);
        if (!e.defaultPrevented) lib.open();
      },
      "aria-haspopup": "dialog",
      "aria-expanded": lib.isOpen,
      "data-imagepp-library": "",
    },
    children ?? "Choose from the library",
  );
}

/**
 * The library inside your page (an iframe). getToken() gives a token your server got from
 * POST /api/v1/embed/token {"origin": <your site>} with its app key (read; upload to upload).
 * Props: getToken, server?, height (default 640), the same picking options, onSelect, onClose, onError,
 * className, style, title.
 */
export function MediaLibrary({
  getToken, server: serverProp, height = 640, multiple, kind, folder, transformation, videoTransformation, audioTransformation,
  maxFiles, onSelect, onClose, onError, className, style, title = "Media library",
}) {
  const server = useServer(serverProp);
  const frame = useRef(null);
  const handlers = useRef({ onSelect, onClose, onError });
  handlers.current = { onSelect, onClose, onError };
  const [src, setSrc] = useState("");
  const [error, setError] = useState(null);
  const key = [server, multiple, kind, folder, transformation, videoTransformation, audioTransformation, maxFiles].join("|");

  useEffect(() => {
    let off = false;
    setSrc("");
    setError(null);
    Promise.resolve()
      .then(() => {
        if (typeof getToken !== "function") throw new Error("imagepp media library: <MediaLibrary> needs getToken");
        return getToken();
      })
      .then((token) => {
        if (off) return;
        if (!token || typeof token !== "string") throw new Error("imagepp media library: getToken() gave no token");
        setSrc(mediaLibraryUrl(server, { multiple, kind, folder, transformation, videoTransformation, audioTransformation, maxFiles },
          window.location.origin, token));
      })
      .catch((e) => {
        if (off) return;
        setError(e);
        handlers.current.onError?.(e);
      });
    return () => {
      off = true;
    };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!src) return undefined;
    const origin = new URL(server).origin;
    const onMessage = (e) => {
      const m = readLibraryMessage(e, origin, frame.current && frame.current.contentWindow);
      if (!m) return;
      if (m.type === "select") handlers.current.onSelect?.(m.assets);
      else handlers.current.onClose?.();
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [src, server]);

  const h0 = typeof height === "number" ? `${height}px` : height;
  if (error) return h("div", { role: "alert", className, style: { padding: 16, ...style } }, error.message);
  if (!src) return h("div", { "aria-busy": "true", className, style: { height: h0, ...style } });
  return h("iframe", {
    ref: frame,
    src,
    title,
    allow: "fullscreen",
    className,
    style: { width: "100%", height: h0, border: 0, borderRadius: 12, background: "#fff", ...style },
    "data-imagepp-library": "",
  });
}
