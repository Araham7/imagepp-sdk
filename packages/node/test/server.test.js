// Against a real imagepp server. Set IMAGEPP_BIN=/path/to/imagepp (started here on a free port,
// with a fresh data dir) - otherwise these tests are skipped.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { Imagepp, ImageppError } from "../src/index.js";

const BIN = process.env.IMAGEPP_BIN;
const FIX = process.env.IMAGEPP_FIXTURES; // imagepp/tests/fixtures
const skip = !BIN || !FIX ? "set IMAGEPP_BIN and IMAGEPP_FIXTURES to run" : false;
let proc, dir, root, app, base;

before(async () => {
  if (skip) return;
  dir = mkdtempSync(join(tmpdir(), "imagepp-sdk-"));
  const port = 4300 + Math.floor(Math.random() * 500);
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
      REMOTE_UPLOAD_ALLOW_PRIVATE: "true",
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
  const made = await root.createApp("sdk-test", ["upload", "read", "write"]);
  app = new Imagepp({ url: made.connectionString.replace("localhost", "127.0.0.1") });
});

after(async () => {
  // wait until the server has really exited (it may still be writing derived files)
  if (proc && proc.exitCode === null) {
    const exited = new Promise((r) => proc.once("exit", r));
    proc.kill();
    await exited;
  }
  if (dir) rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

test("upload, get, list, update, search", { skip }, async () => {
  const img = await app.upload(join(FIX, "photo.jpg"), {
    folder: "users/42",
    tags: ["avatar", "staff"],
    context: { userId: "42" },
  });
  assert.equal(img.folder, "users/42");
  assert.deepEqual(img.tags, ["avatar", "staff"]);
  assert.equal(img.context.userId, "42");
  assert.ok(img.placeholder?.startsWith("data:image/webp;base64,"));
  assert.equal((await app.get(img.id)).id, img.id);
  const bytes = readFileSync(join(FIX, "photo.png"));
  const b = await app.upload(bytes, { filename: "b.png", id: "sdk-b" });
  assert.equal(b.id, "sdk-b");
  assert.equal(b.originalName, "b.png");
  const found = await app.list({ folder: "users", recursive: true, tags: ["staff"], context: { userId: "42" } });
  assert.deepEqual(
    found.images.map((i) => i.id),
    [img.id],
  );
  const upd = await app.update(img.id, { tags: ["avatar"], folder: "people" });
  assert.deepEqual(upd.tags, ["avatar"]);
  const all = [];
  for await (const i of app.all()) all.push(i.id);
  assert.equal(all.length, 2);
  const res = await fetch(
    app.url(img.id, { transformation: { width: 32, height: 32, crop: "fill", radius: "max", format: "png" } }),
  );
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("content-type"), "image/png");
});

test("signed URLs and signed browser uploads work on the server", { skip }, async () => {
  const img = await app.upload(join(FIX, "photo.jpg"), { access: "private", id: "sdk-private" });
  assert.equal((await fetch(app.url(img.id))).status, 401);
  assert.equal((await fetch(app.signedUrl(img.id, { transformation: "w_20", expiresIn: 60 }))).status, 200);
  assert.equal((await fetch(app.signedUrl(img.id, { transformation: "w_20" }).replace("w_20", "w_21"))).status, 401);
  // a "browser": plain fetch with the signed fields, no key
  const s = app.signUpload({ id: "from-browser", folder: "signed" });
  const form = new FormData();
  for (const [k, v] of Object.entries(s.fields)) form.append(k, v);
  form.append("file", new Blob([readFileSync(join(FIX, "photo.png"))]), "me.png");
  const r = await fetch(s.uploadUrl, { method: "POST", body: form });
  assert.equal(r.status, 201);
  assert.equal((await r.json()).folder, "signed");
  const bad = new FormData();
  for (const [k, v] of Object.entries({ ...s.fields, folder: "hacked" })) bad.append(k, v);
  bad.append("file", new Blob([readFileSync(join(FIX, "photo.png"))]), "me.png");
  assert.equal((await fetch(s.uploadUrl, { method: "POST", body: bad })).status, 401);
});

test("trash, versions, rename, duplicates, folders, tags", { skip }, async () => {
  const img = await app.upload(join(FIX, "photo.jpg"), { id: "sdk-life" });
  await app.delete(img.id);
  await assert.rejects(app.get(img.id), (e) => e instanceof ImageppError && e.status === 404);
  assert.ok((await app.trash()).images.some((i) => i.id === img.id));
  await app.restore(img.id);
  const v2 = await app.replace(img.id, join(FIX, "photo.png"));
  assert.equal(v2.version, 2);
  assert.equal((await app.versions(img.id)).versions.length, 2);
  assert.equal((await app.restoreVersion(img.id, 1)).version, 3);
  const renamed = await app.rename(img.id, "sdk-life-2");
  assert.equal(renamed.id, "sdk-life-2");
  const dup = await app.upload(join(FIX, "photo.jpg"), { onDuplicate: "reuse" });
  assert.ok(dup.reused);
  assert.ok((await app.folders()).folders.length >= 1);
  assert.ok((await app.tags()).length >= 1);
  await app.delete("sdk-life-2", { permanent: true });
});

test("permissions and admin calls", { skip }, async () => {
  await assert.rejects(app.emptyTrash(), (e) => e.status === 403);
  await assert.rejects(app.apps(), (e) => e.status === 403);
  assert.deepEqual((await app.me()).permissions, ["upload", "read", "write"]);
  await root.saveTransform("tiny", { width: 16, height: 16, crop: "fill" });
  await root.savePreset("sdk", { folder: "preset-folder", eager: ["t_tiny"], unsigned: true });
  const viaPreset = await new Imagepp({ baseUrl: base }).upload(join(FIX, "photo.jpg"), {
    preset: "sdk",
    onDuplicate: undefined,
  });
  assert.equal(viaPreset.folder, "preset-folder");
  assert.ok((await root.audit({ action: "image.upload" })).total >= 1);
  const bad = new Imagepp({ baseUrl: base, appId: "ak_nope", secret: "x" });
  await assert.rejects(bad.list(), (e) => e.status === 401 && /Invalid/.test(e.message));
});
