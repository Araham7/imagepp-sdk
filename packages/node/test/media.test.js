// Videos and sounds (imagepp 0.19) against a real server (needs ffmpeg on the server's machine).
// Set IMAGEPP_BIN and IMAGEPP_FIXTURES - otherwise skipped.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import {
  Imagepp,
  ImageppError,
  spriteUrl,
  spriteVttUrl,
  parseSpriteVtt,
  spriteCueAt,
  waveformDataUrl,
  readWaveform,
  subtitlesUrl,
  chaptersUrl,
  parseVtt,
  readChapters,
} from "../src/index.js";

const BIN = process.env.IMAGEPP_BIN;
const FIX = process.env.IMAGEPP_FIXTURES;
const skip = !BIN || !FIX ? "set IMAGEPP_BIN and IMAGEPP_FIXTURES to run" : false;
let proc, dir, root, base;

before(async () => {
  if (skip) return;
  dir = mkdtempSync(join(tmpdir(), "imagepp-sdk-media-"));
  const port = 5800 + Math.floor(Math.random() * 400);
  const apiKey = randomBytes(32).toString("hex");
  proc = spawn(BIN, [], {
    cwd: dir,
    env: {
      ...process.env,
      PORT: String(port),
      API_KEY: apiKey,
      MASTER_SECRET: randomBytes(32).toString("hex"),
      STORAGE_ROOT: join(dir, "s"),
      DB_PATH: join(dir, "db"),
      TMP_DIR: join(dir, "t"),
      ADMIN_ENABLED: "false",
      MAX_UPLOAD_SIZE: "64kb",
      UPLOAD_CHUNK_SIZE: "64kb",
      MEDIA_WAIT: "60",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  base = `http://127.0.0.1:${port}`;
  root = new Imagepp({ baseUrl: base, apiKey });
  for (let i = 0; i < 50; i++) {
    try {
      await root.health();
      break;
    } catch {
      await new Promise((r) => setTimeout(r, 200));
    }
  }
});

after(async () => {
  if (proc && proc.exitCode === null) {
    const exited = new Promise((r) => proc.once("exit", r));
    proc.kill();
    await exited;
  }
  if (dir) rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

const get = async (url) => {
  const res = await fetch(url);
  return { status: res.status, type: res.headers.get("content-type"), bytes: new Uint8Array(await res.arrayBuffer()) };
};

test("uploadLarge: a video in pieces, with progress, from a path", { skip }, async () => {
  const seen = [];
  let session = "";
  const v = await root.uploadLarge(join(FIX, "clip.mp4"), {
    id: "clip",
    folder: "videos",
    tags: ["big"],
    chunkSize: 64 * 1024,
    onProgress: (sent, total) => seen.push([sent, total]),
    onSession: (u) => (session = u),
  });
  assert.equal(v.kind, "video");
  assert.equal(v.folder, "videos");
  assert.deepEqual(v.tags, ["big"]);
  assert.equal(v.duration, 3000);
  assert.equal(v.media.videoCodec, "h264");
  assert.match(session, /\/api\/v1\/uploads\/[A-Za-z0-9_-]+$/);
  assert.ok(seen.length >= 3, JSON.stringify(seen));
  assert.equal(seen.at(-1)[0], seen.at(-1)[1]);
});

test("uploadLarge: bytes, resumed after a stop (resumeUrl)", { skip }, async () => {
  const bytes = readFileSync(join(FIX, "clip.webm"));
  let url = "";
  const ctrl = new AbortController();
  await assert.rejects(
    root.uploadLarge(bytes, {
      filename: "clip.webm",
      chunkSize: 16 * 1024,
      signal: ctrl.signal,
      onSession: (u) => (url = u),
      onProgress: (sent) => sent >= 16 * 1024 && ctrl.abort(),
    }),
    ImageppError,
  );
  assert.ok(url);
  const v = await root.uploadLarge(bytes, { filename: "clip.webm", resumeUrl: url, id: "resumed" });
  assert.equal(v.id, "resumed");
  assert.equal(v.format, "webm");
  assert.equal(v.originalName, "clip.webm");
});

test("upload({ resumable }) and a plain multipart sound", { skip }, async () => {
  const a = await root.upload(join(FIX, "tone.mp3"), { id: "tone" });
  assert.equal(a.kind, "audio");
  const b = await root.upload(join(FIX, "tone.wav"), { id: "wav", resumable: true, chunkSize: 64 * 1024 });
  assert.equal(b.format, "wav");
  const sounds = await root.list({ kind: "audio" });
  assert.deepEqual(sounds.images.map((i) => i.id).sort(), ["tone", "wav"]);
  const videos = await root.list({ kind: "video" });
  assert.ok(videos.images.every((i) => i.kind === "video"));
});

test("URLs: transcode, poster, waveform, HLS", { skip }, async () => {
  const mp4 = await get(root.url("clip", { transformation: { width: 160, duration: 1, format: "mp4" } }));
  assert.equal(mp4.status, 200);
  assert.equal(mp4.type, "video/mp4");
  const poster = await get(root.url("clip", { transformation: { width: 200, startOffset: 1, format: "jpg" } }));
  assert.equal(poster.type, "image/jpeg");
  const wave = await get(root.url("tone", { transformation: { waveform: true, width: 300, height: 60, format: "png" } }));
  assert.equal(wave.type, "image/png");
  const hls = await get(root.url("clip", { transformation: { streaming: "hls" } }));
  assert.equal(hls.status, 200);
  assert.match(new TextDecoder().decode(hls.bytes), /#EXT-X-STREAM-INF/);
  const app = await root.createApp("site", ["read"]);
  const signer = new Imagepp({ baseUrl: base, appId: app.id, secret: app.secret });
  const signed = await get(signer.signedUrl("clip", { transformation: { width: 120, format: "webm" }, expiresIn: 600 }));
  assert.equal(signed.type, "video/webm");
});

test("timeline pictures: sprite sheet + WebVTT (imagepp 0.22)", { skip }, async () => {
  const vttRes = await fetch(spriteVttUrl(base, "clip"));
  assert.equal(vttRes.status, 200);
  assert.match(vttRes.headers.get("content-type"), /text\/vtt/);
  const s = parseSpriteVtt(await vttRes.text(), vttRes.url);
  assert.ok(s && s.cues.length >= 3, "cues");
  assert.equal(s.url, `${base}/img/v1/fl_sprite/clip`);
  const sheet = await get(s.url);
  assert.equal(sheet.status, 200);
  assert.equal(sheet.type, "image/jpeg");
  assert.equal(spriteCueAt(s, 1.5).x, 160);
  const small = await fetch(spriteUrl(base, "clip", { width: 80, format: "webp" }));
  assert.equal(small.status, 200);
  assert.match(small.headers.get("x-sprite"), /width=80;height=60/);
});

test("waveform data, subtitles, chapters (imagepp 0.24)", { skip }, async () => {
  let res;
  for (let i = 0; i < 60; i++) {
    res = await fetch(waveformDataUrl(base, "clip", { points: 120 }));
    if (res.status !== 202) break;
    await new Promise((r) => setTimeout(r, 500));
  }
  assert.equal(res.status, 200);
  const json = await res.json();
  assert.equal(json.version, 2);
  assert.equal(json.length, 120);
  assert.equal(readWaveform(json).length, 120);

  const en = await root.saveSubtitles("clip", "en", "WEBVTT\n\n00:00.000 --> 00:01.500\nHello <b>SDK</b>\n", { lang: "en", label: "English" });
  assert.equal(en.default, true);
  const hi = await root.saveSubtitles("clip", "hi", "1\n00:00:00,000 --> 00:00:01,000\nNamaste\n", { lang: "hi", label: "Hindi", kind: "captions" });
  assert.equal(hi.kind, "captions");
  assert.equal(hi.default, false);
  const ch = await root.saveChapters("clip", [{ start: 0, title: "Start" }, { start: "0:01.5", title: "End part" }]);
  assert.equal(ch.cues, 2);
  assert.deepEqual(
    (await root.tracks("clip")).map((t) => [t.id, t.kind]),
    [
      ["en", "subtitles"],
      ["hi", "captions"],
      ["chapters", "chapters"],
    ],
  );
  const one = await root.getTrack("clip", "chapters");
  assert.deepEqual(one.chapters.map((c) => [c.start, c.title]), [
    [0, "Start"],
    [1.5, "End part"],
  ]);
  const vtt = await (await fetch(subtitlesUrl(base, "clip"))).text();
  assert.equal(parseVtt(vtt)[0].text, "Hello SDK");
  assert.equal(parseVtt(await (await fetch(subtitlesUrl(base, "clip", "hi"))).text())[0].text, "Namaste");
  const chs = readChapters(await (await fetch(chaptersUrl(base, "clip", { format: "json" }))).json());
  assert.equal(chs[1].end, 3);
  await assert.rejects(root.saveSubtitles("clip", "bad", "nothing"), (e) => e instanceof ImageppError && e.status === 400);
  await assert.rejects(root.saveChapters("clip", [{ start: 1, title: "x" }], { track: "more" }), (e) => e instanceof ImageppError && e.status === 409);
  await root.deleteTrack("clip", "hi");
  assert.equal((await fetch(subtitlesUrl(base, "clip", "hi"))).status, 404);
});

test("prepare + mediaJobs", { skip }, async () => {
  const r = await root.prepare("clip", ["h_120,f_webm", { format: "jpg" }, "w_99999"]);
  assert.deepEqual(
    r.results.map((x) => x.status),
    ["queued", "on request", "failed"],
  );
  for (let i = 0; i < 100; i++) {
    const j = await root.mediaJobs();
    if (j.waiting + j.active === 0) break;
    await new Promise((res) => setTimeout(res, 200));
  }
  const j = await root.mediaJobs();
  assert.equal(j.backend, "memory");
  const res = await fetch(root.url("clip", { transformation: "h_120,f_webm" }));
  assert.equal(res.headers.get("x-cache"), "HIT");
});

test("mediaJobsList, retryMediaJob, cancelMediaJob, embedToken (imagepp 0.21)", { skip }, async () => {
  const jobs = await root.mediaJobsList();
  const done = jobs.find((x) => x.transformation === "h_120,f_webm");
  assert.equal(done.state, "done");
  assert.equal(done.imageId, "clip");
  assert.ok(done.finishedAt >= done.startedAt && done.startedAt > 0);
  await assert.rejects(root.retryMediaJob("nope"), (e) => e instanceof ImageppError && e.status === 404);
  await assert.rejects(root.cancelMediaJob("nope"), (e) => e instanceof ImageppError && e.status === 409);
  // no EMBED_ORIGINS on this server: no token for anyone
  await assert.rejects(root.embedToken("https://shop.example"), (e) => e instanceof ImageppError && e.status === 403);
});

test("cancelUpload frees an unfinished upload", { skip }, async () => {
  let url = "";
  const ctrl = new AbortController();
  await assert.rejects(
    root.uploadLarge(join(FIX, "clip.mp4"), {
      chunkSize: 64 * 1024,
      signal: ctrl.signal,
      onSession: (u) => ((url = u), ctrl.abort()),
    }),
    ImageppError,
  );
  await root.cancelUpload(url);
  const res = await fetch(url, { method: "HEAD" });
  assert.equal(res.status, 404);
});
