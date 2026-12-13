"use client";
/**
 * @imagepp/react — imagepp images in React (plain JavaScript, no build step needed).
 *
 *   <ImageppProvider baseUrl="https://img.example.com">
 *     <Image id={img.id} width={600} height={400} widths={[320, 640, 960]} sizes="(max-width: 640px) 100vw, 600px"
 *            placeholder={img.placeholder} alt="Holiday" />
 *     <Avatar id={user.avatarId} name={user.name} size={48} />
 *   </ImageppProvider>
 *
 * Images get f_auto (AVIF / WebP when the browser can), a srcset (1x/2x/3x for fixed sizes, widths
 * for responsive ones), loading="lazy", and the blurred placeholder until the real image is in.
 */
import { createContext, createElement as h, useContext, useMemo, useState } from "react";

import { dprSrcSet, imageUrl, initialsUrl, srcSet as widthSrcSet, transformation as txText } from "@imagepp/js";

/** @typedef {import("@imagepp/js").TransformOptions} TransformOptions */

/** The provider's settings (baseUrl). */
export const ImageppContext = createContext({ baseUrl: undefined });
const Ctx = ImageppContext;

/**
 * Set the imagepp server once for everything inside.
 * @param {{ baseUrl: string, children?: import("react").ReactNode }} props
 */
export function ImageppProvider({ baseUrl, children }) {
  const value = useMemo(() => ({ baseUrl }), [baseUrl]);
  return h(Ctx.Provider, { value }, children);
}

function useBase(override) {
  const { baseUrl } = useContext(Ctx);
  const b = override ?? baseUrl;
  if (!b) throw new Error("@imagepp/react: wrap your app in <ImageppProvider baseUrl=...> or pass baseUrl");
  return b;
}

function options(p) {
  const t = p.transformation ?? {};
  return {
    ...t,
    width: p.width,
    height: p.height,
    crop: p.crop ?? t.crop ?? (p.width && p.height ? "fill" : undefined),
    gravity: p.gravity ?? t.gravity,
    radius: p.radius ?? t.radius,
    format: p.format ?? t.format ?? "auto",
    quality: p.quality ?? t.quality,
  };
}

/**
 * The URL builder from context: const url = useImageppUrl(); url(id, { transformation: { width: 64 } })
 * @param {string} [baseUrl]
 * @returns {(id: string, o?: import("@imagepp/js").UrlOptions) => string}
 */
export function useImageppUrl(baseUrl) {
  const base = useBase(baseUrl);
  return useMemo(() => (id, o) => imageUrl(base, id, o), [base]);
}

/**
 * An imagepp image. Other props (alt, className, sizes, onClick, ...) go to the <img>.
 * Note: `id` is the imagepp image id (not an HTML id).
 *
 * @param {Object} props
 * @param {string} props.id imagepp image id
 * @param {number} [props.width] displayed width in CSS pixels (also the transformation size)
 * @param {number} [props.height]
 * @param {"scale"|"fill"|"fit"|"thumb"|"pad"|"crop"} [props.crop] default "fill" when width and height are given
 * @param {string} [props.gravity] "face", "auto", "north", ...
 * @param {number|"max"} [props.radius]
 * @param {TransformOptions} [props.transformation] more options (border, effect, background, named ...)
 * @param {"jpg"|"png"|"webp"|"avif"|"auto"} [props.format] default "auto"
 * @param {number|"auto"} [props.quality]
 * @param {number[]} [props.widths] responsive: these widths in the srcset (use with `sizes`); otherwise 1x/2x/3x
 * @param {number[]} [props.dprs] default [1, 2, 3]
 * @param {number} [props.version] pin a version (immutable URL)
 * @param {string} [props.placeholder] the image's `placeholder` from the API: shown blurred until loaded
 * @param {string} [props.baseUrl] instead of <ImageppProvider>
 */
export function Image(props) {
  const {
    id, width, height, crop, gravity, radius, transformation, format, quality, widths, dprs, version, placeholder, baseUrl,
    style, onLoad, loading, decoding, alt, ...rest
  } = props;
  const base = useBase(baseUrl);
  const [loaded, setLoaded] = useState(false);
  const opts = options({ width, height, crop, gravity, radius, transformation, format, quality });
  const src = imageUrl(base, id, { transformation: txText(opts), version });
  let srcSet;
  if (widths?.length) srcSet = widthSrcSet(base, id, widths, { ...opts, width: width ?? widths[0] }, version);
  else if (width || height) srcSet = dprSrcSet(base, id, opts, dprs ?? [1, 2, 3], version);
  const blur =
    placeholder && !loaded
      ? { backgroundImage: `url("${placeholder}")`, backgroundSize: "cover", backgroundPosition: "center", backgroundRepeat: "no-repeat" }
      : undefined;
  return h("img", {
    ...rest,
    alt: alt ?? "",
    src,
    srcSet,
    width,
    height,
    loading: loading ?? "lazy",
    decoding: decoding ?? "async",
    style: { ...blur, ...(radius === "max" ? { borderRadius: "50%" } : undefined), ...style },
    onLoad: (e) => {
      setLoaded(true);
      onLoad?.(e);
    },
  });
}

/**
 * A person's avatar: their photo cropped around the face, or (no id / it fails to load) their initials.
 *
 * @param {Object} props
 * @param {string|null} [props.id] imagepp image id
 * @param {string} props.name the person's name: alt text and the initials
 * @param {number} [props.size] CSS pixels, default 48
 * @param {boolean|number} [props.round] circle (default) or a corner radius
 * @param {string} [props.gravity] default "face"
 * @param {string} [props.placeholder]
 * @param {{ width: number, color: string }} [props.border]
 * @param {string} [props.baseUrl]
 */
export function Avatar(props) {
  const { id, name, size = 48, round = true, gravity = "face", placeholder, border, baseUrl, style, onError, ...rest } = props;
  const base = useBase(baseUrl);
  const [failed, setFailed] = useState(false);
  const radius = round === true ? "max" : typeof round === "number" ? round : undefined;
  const common = { width: size, height: size, radius, border, format: "auto" };
  const useInitials = !id || failed;
  const t = useInitials ? common : { ...common, crop: "thumb", gravity };
  const src = useInitials ? initialsUrl(base, name, t) : imageUrl(base, id, { transformation: t });
  const srcSet = useInitials
    ? [1, 2, 3].map((d) => `${initialsUrl(base, name, d === 1 ? t : { ...t, dpr: d })} ${d}x`).join(", ")
    : dprSrcSet(base, id, t);
  return h("img", {
    ...rest,
    alt: rest["aria-hidden"] ? "" : name,
    src,
    srcSet,
    width: size,
    height: size,
    loading: rest.loading ?? "lazy",
    decoding: "async",
    style: {
      ...(placeholder && !useInitials ? { backgroundImage: `url("${placeholder}")`, backgroundSize: "cover" } : undefined),
      ...(round === true ? { borderRadius: "50%" } : typeof round === "number" ? { borderRadius: round } : undefined),
      ...style,
    },
    onError: (e) => {
      if (!useInitials) setFailed(true);
      onError?.(e);
    },
  });
}

