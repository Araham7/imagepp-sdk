// AI on the server (imagepp 0.18), against a real server with the real models.
// Set IMAGEPP_BIN, IMAGEPP_FIXTURES and IMAGEPP_MODELS (imagepp's tools/fetch-models.sh) - otherwise skipped.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { Imagepp, ImageppError } from "../src/index.js";

const BIN = process.env.IMAGEPP_BIN;
const FIX = process.env.IMAGEPP_FIXTURES;
const MODELS = process.env.IMAGEPP_MODELS;
const skip = !BIN || !FIX || !MODELS ? "set IMAGEPP_BIN, IMAGEPP_FIXTURES and IMAGEPP_MODELS to run" : false;
let proc, dir, root;

before(async () => {
  if (skip) return;
  dir = mkdtempSync(join(tmpdir(), "imagepp-sdk-ai-"));
  const port = 5400 + Math.floor(Math.random() * 400);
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
      AI_MODELS_DIR: MODELS,
      AI_TAGGING: "true",
      AI_OCR: "true",
      MODERATION: "auto",
      MODERATION_FOLDERS: "ugc",
      // tiny thresholds: safe test pictures give every outcome (cat ~0.0001, sign ~0.007, coffee ~0.013)
      AI_MODERATION_REVIEW: "0.002",
      AI_MODERATION_REJECT: "0.0105",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  root = new Imagepp({ baseUrl: `http://127.0.0.1:${port}`, apiKey });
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

const until = async (fn) => {
  for (let i = 0; i < 100; i++) {
    const v = await fn();
    if (v) return v;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error("timed out");
};

test("ai(): every feature available", { skip }, async () => {
  const r = await root.ai();
  assert.equal(r.built, true);
  for (const k of ["tagging", "ocr", "moderation", "backgroundRemoval", "enhance", "objectRemoval"]) assert.equal(r.features[k].available, true, k);
  assert.equal(r.features.moderation.auto, true);
  assert.deepEqual(r.missing, []);
});

test("tags + text after upload, ocr search, analyze()", { skip }, async () => {
  const cat = await root.upload(join(FIX, "cat.jpg"), { id: "sdk-cat" });
  await root.upload(join(FIX, "sign.png"), { id: "sdk-sign" });
  const tagged = await until(async () => {
    const r = await root.get("sdk-cat");
    return r.analysis?.tags ? r : null;
  });
  assert.ok(tagged.tags.includes("cat") && tagged.tags.includes("animal"));
  assert.ok(tagged.analysis.addedTags.includes("cat"));
  await until(async () => (await root.get("sdk-sign")).analysis?.text);
  const found = await root.list({ ocr: "grand opening" });
  assert.deepEqual(
    found.images.map((i) => i.id),
    ["sdk-sign"],
  );
  const a = await root.analyze(cat.id, { tasks: ["moderation"], apply: false });
  assert.equal(a.analysis.moderation.decision, "approved");
  assert.equal(a.analysis.tags, undefined);
  const b = await root.analyze(cat.id);
  assert.ok(b.analysis.tags && b.analysis.text && b.analysis.moderation);
  assert.ok(b.image.analysis.moderation);
  await assert.rejects(root.analyze("nope"), (e) => e instanceof ImageppError && e.status === 404);
  await assert.rejects(root.analyze(cat.id, { tasks: ["faces"] }), (e) => e.status === 400);
});

test("MODERATION=auto: approved / pending / rejected by ai", { skip }, async () => {
  const ok = await root.upload(join(FIX, "cat.jpg"), { folder: "ugc" });
  assert.equal(ok.moderation.status, "approved");
  assert.equal(ok.moderation.by, "ai");
  const wait = await root.upload(join(FIX, "sign.png"), { folder: "ugc" });
  assert.equal(wait.moderation.status, "pending");
  const no = await root.upload(join(FIX, "coffee.jpg"), { folder: "ugc" });
  assert.equal(no.moderation.status, "rejected");
  assert.match(no.moderation.reason, /AI moderation: score/);
});

test("removeObject(): preview bytes, saved version, mask file", { skip }, async () => {
  await root.upload(join(FIX, "spot.jpg"), { id: "sdk-spot" });
  const preview = await root.removeObject("sdk-spot", { boxes: [[0.4, 0.37, 0.2, 0.27]] });
  assert.ok(preview.bytes instanceof Uint8Array && preview.bytes.length > 1000);
  assert.equal(preview.contentType, "image/jpeg");
  assert.equal((await root.get("sdk-spot")).version, 1);
  const saved = await root.removeObject("sdk-spot", { boxes: [[0.4, 0.37, 0.2, 0.27]], save: true, ifVersion: 1 });
  assert.equal(saved.version, 2);
  await assert.rejects(root.removeObject("sdk-spot", { boxes: [[0.4, 0.37, 0.2, 0.27]], save: true, ifVersion: 1 }), (e) => e.status === 409);
  // a mask: the same picture with the spot white, the rest black (made from the fixture's size)
  const mask = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAAAAACoWZBhAAAAIklEQVQIHT3BsQEAMAzDIPT/0W0mQyaTyeQ8IecJmUwm8wFxxwILHc5iZAAAAABJRU5ErkJggg==",
    "base64",
  ); // 10x10, white 2x2 in the middle
  const m = join(dir, "mask.png");
  writeFileSync(m, mask);
  const viaMask = await root.removeObject("sdk-spot", { mask: m });
  assert.ok(viaMask.bytes.length > 1000);
  await assert.rejects(root.removeObject("sdk-spot", {}), TypeError);
  await assert.rejects(root.removeObject("sdk-spot", { boxes: [[0, 0, 1, 1]] }), (e) => e.status === 400);
});

test("aiEdit(): steps in order, nothing kept; URL effects", { skip }, async () => {
  const r = await root.aiEdit("sdk-cat", [{ improve: 60 }, { backgroundRemoval: true }], { maxSide: 200 });
  assert.equal(r.contentType, "image/png");
  assert.equal(r.version, 1);
  assert.equal(r.bytes[1], 0x50); // "PNG"
  const mask = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAAAAACoWZBhAAAAIklEQVQIHT3BsQEAMAzDIPT/0W0mQyaTyeQ8IecJmUwm8wFxxwILHc5iZAAAAABJRU5ErkJggg==",
    "base64",
  );
  const r2 = await root.aiEdit("sdk-cat", [{ removeObject: { mask } }]);
  assert.equal(r2.contentType, "image/jpeg");
  await assert.rejects(root.aiEdit("sdk-cat", []), TypeError);
  await assert.rejects(root.aiEdit("sdk-cat", [{ sharpen: 3 }]), (e) => e.status === 400);
  // e_improve / e_background_removal through the URL builder
  const u1 = root.url("sdk-cat", { transformation: { width: 200, effects: [{ improve: 50 }] } });
  assert.match(u1, /e_improve:50/);
  const res1 = await fetch(u1);
  assert.equal(res1.status, 200);
  const u2 = root.url("sdk-cat", { transformation: { width: 120, effects: ["backgroundRemoval"], format: "png" } });
  assert.match(u2, /e_background_removal/);
  const res2 = await fetch(u2);
  assert.equal(res2.status, 200);
  assert.equal(res2.headers.get("content-type"), "image/png");
  assert.equal((await root.get("sdk-cat")).version, 1);
});

test("read the fixture so the paths are right", { skip }, () => {
  assert.ok(readFileSync(join(FIX, "cat.jpg")).length > 1000);
});
