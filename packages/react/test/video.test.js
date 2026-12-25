import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ImageppProvider, Video, Audio, videoSources, trackElements, sniffType, validateFile, mediaKind, UploadQueue } from "../src/index.js";
import { mediaThumb } from "../src/widget.js";
import { defaultLabels } from "../src/labels.js";

const B = "https://img.example.com";
const render = (el) => renderToStaticMarkup(h(ImageppProvider, { baseUrl: B }, el));

test("<Video>: a <source> per format, poster at the same size", () => {
  const html = render(h(Video, { id: "clip", width: 640, height: 360, formats: ["webm", "mp4"], quality: 60 }));
  assert.match(
    html,
    /^<video width="640" height="360" controls="" playsInline="" preload="metadata" poster="https:\/\/img\.example\.com\/img\/w_640,h_360,c_fill,f_jpg\/clip">/,
  );
  assert.ok(html.includes(`<source src="${B}/img/w_640,h_360,c_fill,f_webm,q_60/clip" type="video/webm"/>`), html);
  assert.ok(html.includes(`<source src="${B}/img/w_640,h_360,c_fill,f_mp4,q_60/clip" type="video/mp4"/>`), html);
});

test("<Video>: trim, poster second, no poster, streaming, src", () => {
  const s = videoSources(B, { id: "clip", width: 320, startOffset: 2, duration: 5, poster: 3 });
  assert.equal(s.sources[0].src, `${B}/img/w_320,so_2,du_5,f_mp4/clip`);
  assert.equal(s.poster, `${B}/img/w_320,so_3,f_jpg/clip`);
  assert.doesNotMatch(render(h(Video, { id: "clip", poster: false })), /poster=/);
  assert.match(render(h(Video, { id: "clip", streaming: "hls" })), /src="https:\/\/img\.example\.com\/img\/sp_hls\/clip"/);
  assert.match(
    render(h(Video, { id: "clip", src: "https://x/signed.mp4", autoPlay: true, muted: true })),
    /src="https:\/\/x\/signed\.mp4"/,
  );
  const wm = videoSources(B, { id: "clip", transformation: { overlay: { image: "logo", gravity: "south_east" } } });
  assert.equal(wm.sources[0].src, `${B}/img/f_mp4/l_logo,g_south_east/clip`);
  assert.equal(wm.poster, `${B}/img/f_jpg/l_logo,g_south_east/clip`);
  // a stream gets only what sp_ takes (trim, overlay): imagepp answers 400 to a size, mute, effects ...
  const st = videoSources(B, {
    id: "clip",
    streaming: "hls",
    width: 640,
    startOffset: 1,
    duration: 2,
    transformation: { mute: true, quality: 70, overlay: { image: "logo", gravity: "south_east" } },
  });
  assert.equal(st.stream, `${B}/img/so_1,du_2,sp_hls/l_logo,g_south_east/clip`);
});

test("<Audio>: the stored file, formats, waveform", () => {
  assert.equal(render(h(Audio, { id: "song" })), `<div><audio controls="" preload="metadata" src="${B}/img/song"></audio></div>`);
  const html = render(
    h(Audio, { id: "song", formats: ["opus", "mp3"], bitRate: "128k", waveform: { width: 600, height: 80, color: "4f46e5" } }),
  );
  assert.ok(html.includes(`src="${B}/img/fl_waveform,w_600,h_80,co_4f46e5,f_png/song"`), html);
  assert.ok(html.includes(`<source src="${B}/img/br_128k,f_opus/song" type="audio/ogg; codecs=opus"/>`), html);
  assert.ok(html.includes(`<source src="${B}/img/br_128k,f_mp3/song"`), html);
});

test("<Video> subtitles + chapters, <Audio scrubber> (imagepp 0.24)", () => {
  const html = render(
    h(Video, { id: "clip", subtitles: [{ track: "en", lang: "en", label: "English", default: true }, { track: "hi", lang: "hi", kind: "captions" }], chapters: true }),
  );
  assert.match(html, /crossorigin="anonymous"/i, html);
  assert.ok(html.includes(`<track kind="subtitles" src="${B}/img/fl_subtitles:en/clip" srcLang="en" label="English" default=""/>`), html);
  assert.ok(html.includes(`<track kind="captions" src="${B}/img/fl_subtitles:hi/clip" srcLang="hi" label="hi"/>`), html);
  assert.ok(html.includes(`<track kind="chapters" src="${B}/img/fl_chapters/clip"/>`), html);
  assert.doesNotMatch(render(h(Video, { id: "clip" })), /crossorigin|<track/i);
  const t = trackElements(B, "clip", [{ src: "https://x/signed.vtt", lang: "fr" }], "https://x/ch.vtt");
  assert.deepEqual(t.map((x) => [x.kind, x.src]), [
    ["subtitles", "https://x/signed.vtt"],
    ["chapters", "https://x/ch.vtt"],
  ]);
  const a = render(h(Audio, { id: "song", scrubber: { points: 600, height: 60 } }));
  assert.match(a, /^<div><canvas role="slider" tabindex="0" aria-label="Position"/i, a);
  assert.match(a, /data-peaks="loading"/, a);
  assert.ok(a.includes(`<audio controls="" preload="metadata" src="${B}/img/song"></audio>`), a);
});

const blob = (bytes) => new Blob([new Uint8Array(bytes)]);
const ascii = (s) => [...s].map((c) => c.charCodeAt(0));

test("sniffType / mediaKind: videos and sounds", async () => {
  const ftyp = (brand) => blob([0, 0, 0, 0x20, ...ascii("ftyp"), ...ascii(brand), 0, 0, 0, 0]);
  assert.equal(await sniffType(ftyp("isom")), "video/mp4");
  assert.equal(await sniffType(ftyp("qt  ")), "video/quicktime");
  assert.equal(await sniffType(ftyp("M4A ")), "audio/mp4");
  assert.equal(await sniffType(ftyp("avif")), "image/avif");
  assert.equal(await sniffType(ftyp("heic")), null);
  assert.equal(
    await sniffType(blob([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x82, 0x84, ...ascii("webm"), 0, 0, 0, 0])),
    "video/webm",
  );
  assert.equal(
    await sniffType(blob([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x82, 0x88, ...ascii("matroska"), 0, 0, 0, 0])),
    "video/x-matroska",
  );
  assert.equal(await sniffType(blob([...ascii("ID3"), 4, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])), "audio/mpeg");
  assert.equal(await sniffType(blob([0xff, 0xfb, 0x90, 0x64, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])), "audio/mpeg");
  assert.equal(await sniffType(blob([...ascii("RIFF"), 0, 0, 0, 0, ...ascii("WAVE"), 0, 0, 0, 0])), "audio/wav");
  assert.equal(await sniffType(blob([...ascii("OggS"), 0, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])), "audio/ogg");
  assert.equal(await sniffType(blob([...ascii("fLaC"), 0, 0, 0, 0x22, 0, 0, 0, 0, 0, 0, 0, 0])), "audio/flac");
  assert.equal(mediaKind("video/webm"), "video");
  assert.equal(mediaKind("audio/mpeg"), "audio");
  assert.equal(mediaKind("image/png"), null);
});

test("validateFile: a video needs video/* in accept, and is not decoded", async () => {
  const f = Object.assign(blob([0, 0, 0, 0x20, ...ascii("ftypisom"), 0, 0, 0, 0]), { name: "clip.mp4" });
  Object.defineProperty(f, "type", { value: "video/mp4" });
  const no = await validateFile(f, {}, defaultLabels);
  assert.equal(no.ok, false);
  assert.equal(no.rejection.code, "type");
  const yes = await validateFile(f, { accept: ["image/*", "video/*"] }, defaultLabels, { decode: () => assert.fail("decoded") });
  assert.deepEqual(yes, { ok: true, image: null, kind: "video" });
});

test("mediaThumb: poster / waveform of an uploaded video / sound", () => {
  assert.equal(mediaThumb({ kind: "video", url: `${B}/img/clip` }, 120), `${B}/img/w_120,f_jpg/clip`);
  assert.equal(mediaThumb({ kind: "audio", url: `${B}/img/song` }, 120), `${B}/img/fl_waveform,w_120,h_60,f_png/song`);
});

// a fake server for the resumable path: POST /uploads, PATCH pieces, POST /upload
test("UploadQueue: big files go up in pieces (resumable)", async () => {
  const log = [];
  let offset = 0;
  const file = Object.assign(new Blob([new Uint8Array(200 * 1024)]), { name: "big.mp4" });
  class FakeXhr {
    constructor() {
      this.upload = {};
      this.headers = {};
    }
    open(m, url) {
      this.method = m;
      this.url = url;
    }
    setRequestHeader(k, v) {
      this.headers[k] = v;
    }
    getResponseHeader(k) {
      return k === "Upload-Offset" ? String(offset) : null;
    }
    send(body) {
      log.push(`${this.method} ${this.url} @${this.headers["Upload-Offset"]} +${body.size}`);
      offset += body.size;
      this.status = 204;
      setTimeout(() => {
        this.upload.onprogress?.({ lengthComputable: true, loaded: body.size, total: body.size });
        this.onload();
      }, 0);
    }
    abort() {}
  }
  const fetchFake = async (url, init) => {
    log.push(`${init.method} ${url}${init.headers?.["Upload-Metadata"] ? " " + init.headers["Upload-Metadata"] : ""}`);
    if (url.endsWith("/uploads")) return new Response(null, { status: 201, headers: { Location: "/api/v1/uploads/S1" } });
    assert.equal(init.body.get("upload"), "S1");
    return new Response(JSON.stringify({ id: "big", kind: "video" }), { status: 201 });
  };
  const done = new Promise((resolve, reject) => {
    const q = new UploadQueue({
      getSignature: () => ({ uploadUrl: "https://img.example.com/api/v1/upload", fields: { signature: "x", timestamp: "1" } }),
      resumableAbove: 100 * 1024,
      chunkSize: 128 * 1024,
      createXhr: () => new FakeXhr(),
      fetch: fetchFake,
      onUpload: (r) => resolve(r),
      onError: reject,
    });
    q.add([{ file }]);
  });
  const r = await done;
  assert.equal(r.id, "big");
  const b64 = (s) => Buffer.from(s).toString("base64");
  assert.deepEqual(log, [
    `POST https://img.example.com/api/v1/uploads filename ${b64("big.mp4")},signature ${b64("x")},timestamp ${b64("1")}`,
    "PATCH https://img.example.com/api/v1/uploads/S1 @0 +131072",
    "PATCH https://img.example.com/api/v1/uploads/S1 @131072 +73728",
    "POST https://img.example.com/api/v1/upload",
  ]);
});
