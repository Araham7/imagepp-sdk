"use client";
/**
 * Videos and sounds from imagepp 0.19, in React (plain JavaScript).
 *
 *   <Video id={clip.id} width={640} height={360} formats={["webm", "mp4"]} />          // <source> per format + poster
 *   <Video id={clip.id} width={640} streaming="hls" hls={Hls} />                        // adaptive (hls.js where needed)
 *   <Audio id={song.id} waveform={{ width: 600, height: 80, color: "4f46e5" }} />
 *
 * The URLs are plain (public files). For private ones pass `src` / `poster` you signed on your server.
 */
import { createElement as h, useContext, useEffect, useMemo, useRef } from "react";

import { imageUrl, transformation as txText } from "@imagepp/js";

import { ImageppContext } from "./image.js";

const MIME = {
  mp4: "video/mp4",
  webm: "video/webm",
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  ogg: "audio/ogg",
  opus: "audio/ogg; codecs=opus",
  wav: "audio/wav",
  flac: "audio/flac",
};

function useBase(override) {
  const { baseUrl } = useContext(ImageppContext);
  const b = override ?? baseUrl;
  if (!b) throw new Error("@imagepp/react: wrap your app in <ImageppProvider baseUrl=...> or pass baseUrl");
  return b;
}

/**
 * The URLs a <Video> uses (also handy without React).
 * @param {string} baseUrl
 * @param {Object} p same props as <Video>
 * @returns {{ sources: { src: string, type: string }[], poster: string | undefined, stream: string | undefined }}
 */
export function videoSources(baseUrl, p) {
  const t = p.transformation ?? {};
  const size = {
    width: p.width,
    height: p.height,
    crop: p.crop ?? t.crop ?? (p.width && p.height ? "fill" : undefined),
    gravity: p.gravity ?? t.gravity,
  };
  const trim = {
    startOffset: p.startOffset ?? t.startOffset,
    endOffset: p.endOffset ?? t.endOffset,
    duration: p.duration ?? t.duration,
  };
  const url = (o) => imageUrl(baseUrl, p.id, { transformation: txText(o), version: p.version });
  const stream = p.streaming
    ? url({
        ...t,
        ...trim,
        streaming: p.streaming,
        format: undefined,
        quality: undefined,
        width: undefined,
        height: undefined,
        crop: undefined,
      })
    : undefined;
  const formats = p.formats ?? ["mp4"];
  const sources = formats.map((f) => ({
    src: url({ ...t, ...size, ...trim, format: f, quality: p.quality ?? t.quality }),
    type: MIME[f] ?? `video/${f}`,
  }));
  let poster;
  if (p.poster !== false) {
    const at = typeof p.poster === "number" ? p.poster : trim.startOffset;
    poster = url({ ...size, startOffset: at, format: p.posterFormat ?? "jpg", overlay: t.overlay });
  }
  return { sources, poster, stream };
}

/**
 * An imagepp video. Other props (className, autoPlay, muted, loop, onEnded ...) go to the <video>.
 * @param {Object} props
 * @param {string} props.id the video's id
 * @param {number} [props.width] size of the transcode (and of the element)
 * @param {number} [props.height]
 * @param {"scale" | "fit" | "fill" | "pad" | "limit"} [props.crop] default "fill" with width and height
 * @param {string} [props.gravity]
 * @param {("mp4" | "webm")[]} [props.formats] one <source> each, in this order (default ["mp4"])
 * @param {number} [props.quality] 1..100
 * @param {number} [props.startOffset] seconds: start here (also the poster frame)
 * @param {number} [props.endOffset]
 * @param {number} [props.duration]
 * @param {boolean | number} [props.poster] false = none; a number = the poster's second (default: as the server picks)
 * @param {"jpg" | "png" | "webp" | "avif"} [props.posterFormat]
 * @param {"hls" | "dash"} [props.streaming] adaptive: HLS plays natively in Safari / iOS; elsewhere pass `hls`
 * @param {any} [props.hls] the hls.js class (import Hls from "hls.js"), used where the browser can't play HLS
 * @param {import("@imagepp/js").TransformOptions} [props.transformation] more options (overlay, effects, mute ...)
 * @param {number} [props.version]
 * @param {string} [props.src] a ready URL (e.g. signed) instead of building one
 * @param {string} [props.baseUrl]
 */
export function Video(props) {
  const {
    id,
    width,
    height,
    crop,
    gravity,
    formats,
    quality,
    startOffset,
    endOffset,
    duration,
    poster,
    posterFormat,
    streaming,
    hls,
    transformation,
    version,
    src,
    baseUrl,
    controls = true,
    playsInline = true,
    preload = "metadata",
    ...rest
  } = props;
  const base = useBase(baseUrl);
  const urls = useMemo(
    () => videoSources(base, props),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      base,
      id,
      width,
      height,
      crop,
      gravity,
      JSON.stringify(formats),
      quality,
      startOffset,
      endOffset,
      duration,
      poster,
      posterFormat,
      streaming,
      JSON.stringify(transformation ?? {}),
      version,
    ],
  );
  const ref = useRef(null);
  const useHlsJs = streaming === "hls" && hls && !src;
  useEffect(() => {
    const el = ref.current;
    if (!el || !useHlsJs) return;
    if (el.canPlayType("application/vnd.apple.mpegurl")) {
      el.src = urls.stream;
      return;
    }
    if (!hls.isSupported?.()) return;
    const player = new hls();
    player.loadSource(urls.stream);
    player.attachMedia(el);
    return () => player.destroy();
  }, [useHlsJs, urls.stream, hls]);
  const common = { ref, width, height, controls, playsInline, preload, poster: urls.poster, ...rest };
  if (src) return h("video", { ...common, src });
  if (streaming === "hls" && hls) return h("video", common);
  if (streaming) return h("video", { ...common, src: urls.stream });
  return h(
    "video",
    common,
    urls.sources.map((s) => h("source", { key: s.src, src: s.src, type: s.type })),
  );
}

/**
 * An imagepp sound, with an optional waveform picture above the player. Other props go to the <audio>.
 * @param {Object} props
 * @param {string} props.id
 * @param {("mp3" | "m4a" | "ogg" | "opus" | "wav" | "flac")[]} [props.formats] one <source> each; default: the stored file
 * @param {string} [props.bitRate] "128k" (with formats)
 * @param {number} [props.startOffset]
 * @param {number} [props.duration]
 * @param {boolean | { width?: number, height?: number, color?: string, background?: string }} [props.waveform]
 * @param {number} [props.version]
 * @param {string} [props.src] a ready URL (e.g. signed)
 * @param {string} [props.baseUrl]
 */
export function Audio(props) {
  const {
    id,
    formats,
    bitRate,
    startOffset,
    duration,
    waveform,
    version,
    src,
    baseUrl,
    controls = true,
    preload = "metadata",
    className,
    style,
    ...rest
  } = props;
  const base = useBase(baseUrl);
  const url = (o) => imageUrl(base, id, { transformation: txText(o), version });
  const trim = { startOffset, duration };
  const player = src
    ? h("audio", { controls, preload, src, ...rest })
    : formats?.length
      ? h(
          "audio",
          { controls, preload, ...rest },
          formats.map((f) => {
            const s = url({ ...trim, format: f, bitRate });
            return h("source", { key: s, src: s, type: MIME[f] ?? `audio/${f}` });
          }),
        )
      : h("audio", { controls, preload, src: url(trim), ...rest });
  if (!waveform) return h("div", { className, style }, player);
  const w = typeof waveform === "object" ? waveform : {};
  const pic = url({
    waveform: true,
    width: w.width ?? 800,
    height: w.height ?? 120,
    color: w.color,
    background: w.background,
    format: "png",
  });
  return h(
    "div",
    { className, style },
    h("img", {
      src: pic,
      alt: "",
      width: w.width ?? 800,
      height: w.height ?? 120,
      style: { display: "block", maxWidth: "100%", height: "auto" },
      loading: "lazy",
    }),
    player,
  );
}
