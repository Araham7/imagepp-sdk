"use client";
/**
 * Videos and sounds from imagepp 0.19, in React (plain JavaScript).
 *
 *   <Video id={clip.id} width={640} height={360} formats={["webm", "mp4"]} />          // <source> per format + poster
 *   <Video id={clip.id} width={640} streaming="hls" hls={Hls} />                        // adaptive (hls.js where needed)
 *   <Audio id={song.id} waveform={{ width: 600, height: 80, color: "4f46e5" }} />
 *   <Video id={clip.id} subtitles={[{ track: "en", lang: "en", label: "English", default: true }]} chapters />   // 0.24
 *   <Audio id={song.id} scrubber />          // 0.24: the waveform (data) drawn as a scrub bar: click / drag to jump
 *
 * The URLs are plain (public files). For private ones pass `src` / `poster` you signed on your server.
 */
import { createElement as h, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";

import {
  chaptersUrl,
  imageUrl,
  readWaveform,
  subtitlesUrl,
  transformation as txText,
  waveformBars,
  waveformDataUrl,
} from "@imagepp/js";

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
  // a stream takes only a trim and an overlay (the server picks the sizes; anything else is a 400)
  const stream = p.streaming
    ? url({ ...trim, overlay: t.overlay, noWatermark: t.noWatermark, streaming: p.streaming })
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
 * <track> elements for subtitles and chapters (imagepp 0.24). A track's `src` (e.g. signed) wins over the
 * built URL. The server answers CORS *: give the <video> crossOrigin="anonymous" when it is another origin
 * (<Video> does that when it has tracks).
 * @param {string} baseUrl
 * @param {string} id
 * @param {{ track?: string, lang?: string, label?: string, kind?: "subtitles" | "captions", default?: boolean, src?: string }[]} [subtitles]
 * @param {boolean | string} [chapters] true = the file's chapters; a string = a ready URL
 * @returns {{ key: string, kind: string, src: string, srcLang?: string, label?: string, default?: boolean }[]}
 */
export function trackElements(baseUrl, id, subtitles, chapters) {
  const out = [];
  for (const t of subtitles ?? []) {
    const src = t.src ?? subtitlesUrl(baseUrl, id, t.track);
    out.push({
      key: src,
      kind: t.kind === "captions" ? "captions" : "subtitles",
      src,
      srcLang: t.lang || undefined,
      label: t.label || t.lang || t.track || undefined,
      default: !!t.default,
    });
  }
  if (chapters) {
    const src = typeof chapters === "string" ? chapters : chaptersUrl(baseUrl, id);
    out.push({ key: src, kind: "chapters", src });
  }
  return out;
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
 * @param {{ track?: string, lang?: string, label?: string, kind?: "subtitles" | "captions", default?: boolean, src?: string }[]} [props.subtitles]
 *   subtitle tracks (imagepp 0.24): <track> elements from /img/fl_subtitles:<track>/<id>
 * @param {boolean | string} [props.chapters] the file's chapters as <track kind="chapters"> (imagepp 0.24)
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
    subtitles,
    chapters,
    controls = true,
    playsInline = true,
    preload = "metadata",
    ...rest
  } = props;
  const base = useBase(baseUrl);
  const tracks = useMemo(
    () => trackElements(base, id, subtitles, chapters),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [base, id, JSON.stringify(subtitles ?? []), chapters],
  );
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
  const common = {
    ref,
    width,
    height,
    controls,
    playsInline,
    preload,
    poster: urls.poster,
    ...(tracks.length ? { crossOrigin: "anonymous" } : {}),
    ...rest,
  };
  const trackKids = tracks.map(({ key, ...t }) => h("track", { key, ...t }));
  if (src) return h("video", { ...common, src }, trackKids);
  if (streaming === "hls" && hls) return h("video", common, trackKids);
  if (streaming) return h("video", { ...common, src: urls.stream }, trackKids);
  return h("video", common, [...urls.sources.map((s) => h("source", { key: s.src, src: s.src, type: s.type })), ...trackKids]);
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
 * @param {boolean | { points?: number, height?: number, color?: string, played?: string, src?: string }} [props.scrubber]
 *   imagepp 0.24: the waveform as data drawn on a canvas above the player; click / drag on it to jump. colours
 *   are CSS colours (played default "#4f46e5"); src = a ready (signed) fl_waveform,f_json URL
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
    scrubber,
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
  const audioRef = useRef(null);
  const url = (o) => imageUrl(base, id, { transformation: txText(o), version });
  const trim = { startOffset, duration };
  const player = src
    ? h("audio", { ref: audioRef, controls, preload, src, ...rest })
    : formats?.length
      ? h(
          "audio",
          { ref: audioRef, controls, preload, ...rest },
          formats.map((f) => {
            const s = url({ ...trim, format: f, bitRate });
            return h("source", { key: s, src: s, type: MIME[f] ?? `audio/${f}` });
          }),
        )
      : h("audio", { ref: audioRef, controls, preload, src: url(trim), ...rest });
  if (scrubber) {
    const o = typeof scrubber === "object" ? scrubber : {};
    const dataUrl = o.src ?? waveformDataUrl(base, id, o.points ? { points: o.points } : {}, version);
    return h(
      "div",
      { className, style },
      h(WaveScrubber, { audio: audioRef, url: dataUrl, height: o.height, color: o.color, played: o.played }),
      player,
    );
  }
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

/**
 * The waveform (fl_waveform,f_json) on a canvas that follows an <audio> and moves it (imagepp 0.24):
 * the played part in `played`, the rest in `color`; click, drag or the arrow keys jump.
 * @param {Object} props
 * @param {{ current: HTMLMediaElement | null }} props.audio
 * @param {string} props.url the waveform data URL
 * @param {number} [props.height] px (default 72)
 * @param {string} [props.color] default "rgba(120,128,150,.45)"
 * @param {string} [props.played] default "#4f46e5"
 */
export function WaveScrubber({ audio, url, height = 72, color = "rgba(120,128,150,.45)", played = "#4f46e5" }) {
  const canvas = useRef(null);
  const [peaks, setPeaks] = useState(null);
  const [, tick] = useState(0);
  useEffect(() => {
    let off = false;
    const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    (async () => {
      for (let i = 0; i < 120 && !off; i++) {
        let res;
        try {
          res = await fetch(url, { signal: ctrl?.signal });
        } catch {
          return;
        }
        if (res.status === 202) {
          await new Promise((r) => setTimeout(r, 1000));
          continue;
        }
        if (res.ok && !off) setPeaks(readWaveform(await res.json()));
        return;
      }
    })();
    return () => {
      off = true;
      ctrl?.abort();
    };
  }, [url]);
  useEffect(() => {
    const a = audio.current;
    if (!a) return;
    const on = () => tick((n) => n + 1);
    a.addEventListener("timeupdate", on);
    a.addEventListener("loadedmetadata", on);
    a.addEventListener("seeked", on);
    return () => {
      a.removeEventListener("timeupdate", on);
      a.removeEventListener("loadedmetadata", on);
      a.removeEventListener("seeked", on);
    };
  }, [audio]);
  const a = audio.current;
  const frac = a && a.duration ? a.currentTime / a.duration : 0;
  useEffect(() => {
    const c = canvas.current;
    if (!c || !c.getContext) return;
    const dpr = (typeof window !== "undefined" && window.devicePixelRatio) || 1;
    const w = c.clientWidth || 600;
    c.width = Math.round(w * dpr);
    c.height = Math.round(height * dpr);
    const g = c.getContext("2d");
    if (!g) return;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, height);
    const n = Math.max(1, Math.floor(w / 4));
    const b = waveformBars(peaks, n);
    for (let i = 0; i < n; i++) {
      const bh = Math.max(2, (peaks ? Math.max(0.04, b[i]) : 0.08) * (height - 4));
      g.fillStyle = (i + 0.5) / n <= frac ? played : color;
      g.fillRect(i * 4, height / 2 - bh / 2, 3, bh);
    }
  });
  const seek = useCallback(
    (clientX) => {
      const el = audio.current;
      const c = canvas.current;
      if (!el || !c || !el.duration) return;
      const r = c.getBoundingClientRect();
      el.currentTime = Math.max(0, Math.min(1, (clientX - r.left) / r.width)) * el.duration;
    },
    [audio],
  );
  return h("canvas", {
    ref: canvas,
    role: "slider",
    tabIndex: 0,
    "aria-label": "Position",
    "aria-valuemin": 0,
    "aria-valuemax": a && a.duration ? Math.round(a.duration) : 0,
    "aria-valuenow": a ? Math.round(a.currentTime) : 0,
    "data-peaks": peaks ? "ready" : "loading",
    style: { display: "block", width: "100%", height: `${height}px`, cursor: "pointer", touchAction: "none" },
    onPointerDown: (e) => {
      e.currentTarget.setPointerCapture?.(e.pointerId);
      seek(e.clientX);
    },
    onPointerMove: (e) => {
      if (e.buttons) seek(e.clientX);
    },
    onKeyDown: (e) => {
      const el = audio.current;
      if (!el || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
      e.preventDefault();
      el.currentTime = Math.max(0, el.currentTime + (e.key === "ArrowRight" ? 5 : -5));
    },
  });
}
