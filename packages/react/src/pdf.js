"use client";
/**
 * <PdfPreview> — a PDF (or an animated GIF / WebP) stored in imagepp, page by page, as images.
 * Nothing is sent to the browser but small JPEG / WebP / AVIF renders of the pages: no PDF viewer, no pdf.js.
 *
 *   <PdfPreview id={doc.id} pages={doc.pages} width={720} />
 *
 * Private files: pass `url` and build signed URLs on your server (imagepp.signedUrl(id, { transformation })).
 *
 *   <PdfPreview id={doc.id} pages={doc.pages} url={(id, t) => signed[t]} />
 *
 * Keyboard: ← / → (and PageUp / PageDown, Home / End) when the preview has focus.
 */
import { createElement as h, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";

import { imageUrl, transformation as txText } from "@imagepp/js";
import { ImageppContext } from "./image.js";

/**
 * The transformation of one page. Exported for servers that sign the URLs.
 * @param {number} page 1-based
 * @param {number} width CSS pixels
 * @param {{ dpr?: number, format?: string, quality?: number|"auto" }} [o]
 */
export function pdfPageTransformation(page, width, o = {}) {
  return txText({
    page,
    width,
    crop: "scale",
    dpr: o.dpr && o.dpr > 1 ? o.dpr : undefined,
    format: o.format ?? "auto",
    quality: o.quality,
  });
}

const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

/**
 * @param {Object} props
 * @param {string} props.id imagepp image id of the PDF
 * @param {number} [props.pages] page count (the image's `pages`; default 1)
 * @param {number} [props.width] page width in CSS pixels, default 720 (it shrinks to fit its box)
 * @param {number} [props.page] controlled page (1-based); use with onPageChange
 * @param {number} [props.initialPage] default 1
 * @param {(page: number) => void} [props.onPageChange]
 * @param {boolean} [props.thumbnails] the strip of small pages, default true when there are 2+ pages
 * @param {number} [props.thumbWidth] default 72
 * @param {"auto"|"jpg"|"webp"|"avif"|"png"} [props.format] default "auto"
 * @param {(id: string, transformation: string) => string} [props.url] build URLs yourself (signed, other CDN)
 * @param {string} [props.title] read out with the page number ("Invoice, page 2 of 5")
 * @param {Record<string, string>} [props.labels] { previous, next, page, of, pages }
 * @param {string} [props.baseUrl] instead of <ImageppProvider>
 * @param {string} [props.className]
 * @param {import("react").CSSProperties} [props.style]
 */
export function PdfPreview(props) {
  const {
    id,
    pages = 1,
    width = 720,
    page: controlled,
    initialPage = 1,
    onPageChange,
    thumbWidth = 72,
    format = "auto",
    url,
    title,
    baseUrl,
    className,
    style,
  } = props;
  const L = { previous: "Previous page", next: "Next page", page: "Page", of: "of", pages: "Pages", ...props.labels };
  const { baseUrl: ctxBase } = useContext(ImageppContext);
  const base = baseUrl ?? ctxBase;
  if (!url && !base) throw new Error("@imagepp/react: wrap your app in <ImageppProvider baseUrl=...>, or pass baseUrl or url");
  const total = Math.max(1, Math.floor(pages));
  const showThumbs = props.thumbnails ?? total > 1;

  const [own, setOwn] = useState(() => clamp(initialPage, 1, total));
  const current = clamp(controlled ?? own, 1, total);
  const go = useCallback(
    (n) => {
      const p = clamp(n, 1, total);
      if (controlled === undefined) setOwn(p);
      if (p !== current) onPageChange?.(p);
    },
    [controlled, current, onPageChange, total],
  );

  const src = useCallback(
    (p, w, dpr) => {
      const t = pdfPageTransformation(p, w, { dpr, format });
      return url ? url(id, t) : imageUrl(base, id, { transformation: t });
    },
    [base, format, id, url],
  );

  // the next page is fetched while you read this one
  useEffect(() => {
    if (current >= total || typeof window === "undefined") return;
    const img = new window.Image();
    img.src = src(current + 1, width, 1);
  }, [current, src, total, width]);

  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setLoading(true);
    setFailed(false);
  }, [current, id]);

  // keep the selected thumbnail in view
  const strip = useRef(null);
  useEffect(() => {
    const el = strip.current?.querySelector?.(`[data-page="${current}"]`);
    el?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [current]);

  const onKey = (e) => {
    const k = e.key;
    if (k === "ArrowRight" || k === "PageDown") go(current + 1);
    else if (k === "ArrowLeft" || k === "PageUp") go(current - 1);
    else if (k === "Home") go(1);
    else if (k === "End") go(total);
    else return;
    e.preventDefault();
  };

  const name = `${title ? `${title}, ` : ""}${L.page.toLowerCase()} ${current} ${L.of} ${total}`;
  const thumbs = useMemo(() => Array.from({ length: total }, (_, i) => i + 1), [total]);

  const btn = (label, disabled, onClick, text) =>
    h(
      "button",
      { type: "button", "aria-label": label, disabled, onClick, style: S.btn(disabled), className: "ipp-pdf-btn" },
      text,
    );

  return h(
    "div",
    {
      className: ["ipp-pdf", className].filter(Boolean).join(" "),
      style: { ...S.root, maxWidth: width + (showThumbs ? thumbWidth + 28 : 0), ...style },
      role: "region",
      "aria-roledescription": "document preview",
      "aria-label": title ?? "PDF",
    },
    showThumbs &&
      h(
        "nav",
        { ref: strip, "aria-label": L.pages, style: S.strip, className: "ipp-pdf-thumbs" },
        thumbs.map((p) =>
          h(
            "button",
            {
              key: p,
              type: "button",
              "data-page": p,
              "aria-label": `${L.page} ${p}`,
              "aria-current": p === current ? "page" : undefined,
              onClick: () => go(p),
              style: S.thumb(p === current, thumbWidth),
            },
            h("img", {
              src: src(p, thumbWidth, 2),
              alt: "",
              width: thumbWidth,
              loading: "lazy",
              decoding: "async",
              style: { display: "block", width: "100%", height: "auto" },
            }),
            h("span", { style: S.num }, p),
          ),
        ),
      ),
    h(
      "div",
      { style: S.main },
      h(
        "div",
        { tabIndex: 0, onKeyDown: onKey, style: S.page, className: "ipp-pdf-page", "aria-live": "polite" },
        failed
          ? h("div", { role: "alert", style: S.failed }, `${L.page} ${current}: could not be shown`)
          : h("img", {
              key: current,
              src: src(current, width, 1),
              srcSet: `${src(current, width, 1)} 1x, ${src(current, width, 2)} 2x`,
              alt: name,
              width,
              decoding: "async",
              onLoad: () => setLoading(false),
              onError: () => {
                setLoading(false);
                setFailed(true);
              },
              style: { display: "block", width: "100%", height: "auto", opacity: loading ? 0.35 : 1, transition: "opacity .15s" },
            }),
      ),
      total > 1 &&
        h(
          "div",
          { style: S.bar, className: "ipp-pdf-bar" },
          btn(L.previous, current <= 1, () => go(current - 1), "‹"),
          h("span", { style: S.count, "aria-hidden": true }, `${current} / ${total}`),
          btn(L.next, current >= total, () => go(current + 1), "›"),
        ),
    ),
  );
}

const S = {
  root: { display: "flex", gap: 12, alignItems: "flex-start", width: "100%", fontFamily: "inherit" },
  strip: {
    display: "flex",
    flexDirection: "column",
    gap: 8,
    maxHeight: "80vh",
    overflowY: "auto",
    padding: 2,
    flex: "none",
  },
  thumb: (on, w) => ({
    position: "relative",
    width: w + 4,
    padding: 1,
    border: `2px solid ${on ? "#2563eb" : "transparent"}`,
    borderRadius: 4,
    background: "#fff",
    cursor: "pointer",
    boxShadow: "0 1px 3px rgba(0,0,0,.18)",
  }),
  num: {
    position: "absolute",
    right: 3,
    bottom: 3,
    fontSize: 10,
    lineHeight: "14px",
    padding: "0 4px",
    borderRadius: 3,
    background: "rgba(0,0,0,.6)",
    color: "#fff",
  },
  main: { flex: "1 1 auto", minWidth: 0, display: "flex", flexDirection: "column", gap: 8 },
  page: { background: "#fff", boxShadow: "0 1px 4px rgba(0,0,0,.2)", borderRadius: 2, outlineOffset: 2, minHeight: 120 },
  failed: { padding: 24, color: "#b91c1c", textAlign: "center" },
  bar: { display: "flex", justifyContent: "center", alignItems: "center", gap: 12 },
  btn: (off) => ({
    minWidth: 44,
    minHeight: 36,
    fontSize: 20,
    borderRadius: 6,
    border: "1px solid #d1d5db",
    background: "#fff",
    cursor: off ? "default" : "pointer",
    opacity: off ? 0.4 : 1,
  }),
  count: { fontVariantNumeric: "tabular-nums", minWidth: 64, textAlign: "center" },
};
