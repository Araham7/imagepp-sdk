// Against a real imagepp server. Set IMAGEPP_BIN=/path/to/imagepp (started here on a free port,
// with a fresh data dir) - otherwise these tests are skipped.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { Imagepp, ImageppError, verifyWebhook } from "../src/index.js";
import { imageppLoader } from "@imagepp/js/next";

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
      ALLOW_PDF: "true",
      WEBHOOK_ALLOW_PRIVATE: "true",
      WEBHOOK_RETRY_DELAYS: "1",
      MODERATION: "manual",
      MODERATION_FOLDERS: "review",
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
  const copy = await app.upload(join(FIX, "photo.jpg"), { onDuplicate: "allow" }); // imagepp 0.27+: duplicateCount
  assert.ok(copy.duplicateOf.length >= 1 && copy.duplicateCount >= copy.duplicateOf.length);
  assert.equal((await app.duplicates(copy.id, { limit: 1 })).length, 1);
  await app.delete(copy.id, { permanent: true });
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

test("overlays and automatic watermarks (imagepp 0.9)", { skip }, async () => {
  const scene = readFileSync(join(FIX, "scene.jpg"));
  const shoe = await app.upload(scene, { filename: "shoe.jpg", folder: "products/shoes", onDuplicate: "allow" });
  await app.upload(readFileSync(join(FIX, "logo.png")), { filename: "logo.png", id: "sdk-logo", onDuplicate: "allow" });
  const bytes = async (url) => {
    const r = await fetch(url);
    assert.equal(r.status, 200, `${url} -> ${r.status} ${r.status === 200 ? "" : await r.text()}`);
    return Buffer.from(await r.arrayBuffer());
  };
  // URL layers built by the SDK are accepted by the server
  const logoUrl = app.url(shoe.id, {
    transformation: { width: 200, overlay: { image: "sdk-logo", gravity: "south_east", opacity: 80 } },
  });
  assert.notDeepEqual(await bytes(logoUrl), await bytes(app.url(shoe.id, { transformation: { width: 200 } })));
  const textUrl = app.url(shoe.id, {
    transformation: { overlay: { text: "© Araham, 50% + more/less", size: 24, color: "white", shadow: true, gravity: "south" } },
  });
  await bytes(textUrl);
  // a signed URL with awkward text (spaces, comma, slash, plus, percent) verifies on the server
  await bytes(app.signedUrl(shoe.id, { transformation: { overlay: { text: "a b,c/d+e%f", tiled: true, angle: -30 } } }));
  // automatic watermark: the plain URL stops being the upload
  assert.deepEqual(await bytes(app.url(shoe.id)), scene);
  const saved = await root.saveWatermark(
    "sdk-shop",
    { image: "sdk-logo", gravity: "south_east", relativeWidth: 0.2 },
    { folders: ["products"] },
  );
  assert.equal(saved.layer, "l_sdk-logo,g_south_east,w_0.2");
  assert.ok((await root.watermarks()).some((w) => w.name === "sdk-shop"));
  assert.equal((await root.getWatermark("sdk-shop")).folders[0], "products");
  assert.notDeepEqual(await bytes(app.url(shoe.id)), scene);
  // the clean picture: only in a URL signed by an admin app
  assert.equal((await fetch(app.url(shoe.id, { transformation: { noWatermark: true } }))).status, 403);
  assert.equal((await fetch(app.signedUrl(shoe.id, { transformation: { noWatermark: true } }))).status, 403);
  const made = await root.createApp("sdk-admin", ["admin"]);
  const admin = new Imagepp({ url: made.connectionString.replace("localhost", "127.0.0.1") });
  await bytes(admin.signedUrl(shoe.id, { transformation: { noWatermark: true } }));
  await assert.rejects(app.saveWatermark("nope", "l_sdk-logo", { all: true }), (e) => e.status === 403);
  await assert.rejects(root.saveWatermark("bad", "l_sdk-logo", {}), (e) => e.status === 400);
  await root.deleteWatermark("sdk-shop");
  assert.deepEqual(await bytes(app.url(shoe.id)), scene);
});

test("effects, rotation, new crops, blurred pad and logo colour (imagepp 0.10)", { skip }, async () => {
  const face = await app.upload(readFileSync(join(FIX, "face.jpg")), { filename: "face.jpg", onDuplicate: "allow" });
  await app.upload(readFileSync(join(FIX, "logo.png")), { filename: "logo.png", id: "sdk-logo10", onDuplicate: "allow" });
  const get = async (t) => {
    const url = app.url(face.id, { transformation: t });
    const r = await fetch(url);
    return { url, status: r.status, body: Buffer.from(await r.arrayBuffer()) };
  };
  const ok = async (t) => {
    const r = await get(t);
    assert.ok(r.status === 200, `${r.url} -> ${r.status} ${r.body}`);
    return r.body;
  };
  const plain = await ok({ width: 120 });
  for (const t of [
    { width: 120, effects: ["sepia", { vignette: 60 }, { brightness: -10 }] },
    { width: 120, effects: [{ tint: { amount: 40, color: "ff8800" } }, "autoContrast", { sharpen: 300 }] },
    { width: 120, effects: [{ hue: 90 }, { gamma: 20 }, { saturation: 50 }, { contrast: 30 }, "negate"] },
    { width: 120, effects: [{ pixelate: 8 }, { median: 5 }, "trim"] },
    { width: 120, angle: 30 },
    { width: 120, height: 120, crop: "lfill" },
    { width: 120, height: 200, crop: "pad", background: { blurred: 200 } },
    { width: 120, overlay: { image: "sdk-logo10", color: "white", gravity: "south_east" } },
  ])
    assert.notDeepEqual(await ok(t), plain, JSON.stringify(t));
  // face.jpg is bigger than 120 px: limit shrinks like scale, mfit keeps it at least 120
  assert.deepEqual(await ok({ width: 120, crop: "limit" }), plain);
  await ok({ width: 120, crop: "mfit" });
  // face effects: 200 with a detector, 501 when the server was built without one
  const faces = await get({ width: 200, effects: ["pixelateFaces"] });
  assert.ok([200, 501].includes(faces.status), `${faces.url} -> ${faces.status}`);
  // the server agrees with the SDK on what is wrong
  const bad = await fetch(app.url(face.id, { transformation: { raw: "e_sepia,e_sepia" } }));
  assert.equal(bad.status, 400);
});

test("animated GIF / WebP and PDF pages (imagepp 0.11)", { skip }, async () => {
  const anim = await app.upload(readFileSync(join(FIX, "anim.gif")), { filename: "anim.gif", onDuplicate: "allow" });
  assert.equal(anim.format, "gif");
  assert.equal(anim.pages, 4);
  assert.equal(anim.animated, true);
  assert.equal(anim.duration, 1000);
  assert.equal(anim.loop, 0);
  const fetchT = async (id, t, accept) => {
    const r = await fetch(app.url(id, { transformation: t }), accept ? { headers: { Accept: accept } } : {});
    return { status: r.status, type: r.headers.get("content-type"), body: Buffer.from(await r.arrayBuffer()) };
  };
  // GIF frame count: graphic control extensions (one per frame)
  const frames = (b) => b.toString("latin1").split("\x21\xf9\x04").length - 1;
  const gif = await fetchT(anim.id, { width: 24, format: "gif", animated: true });
  assert.equal(gif.status, 200);
  assert.equal(gif.type, "image/gif");
  assert.equal(frames(gif.body), 4);
  const webp = await fetchT(anim.id, { width: 24, format: "auto" }, "image/webp,*/*");
  assert.equal(webp.type, "image/webp");
  assert.ok(webp.body.includes(Buffer.from("ANMF")), "animated webp frames");
  const one = await fetchT(anim.id, { page: 3, format: "png" });
  assert.equal(one.status, 200);
  assert.equal(one.type, "image/png");
  assert.equal((await fetchT(anim.id, { page: 9 })).status, 400);

  const pdf = await app.upload(readFileSync(join(FIX, "pages.pdf")), { filename: "pages.pdf", onDuplicate: "allow" });
  assert.equal(pdf.format, "pdf");
  assert.equal(pdf.pages, 2);
  assert.deepEqual([pdf.width, pdf.height], [300, 200]);
  const raw = await fetch(app.url(pdf.id));
  assert.equal(raw.headers.get("content-type"), "application/pdf");
  assert.equal(raw.headers.get("x-content-type-options"), "nosniff");
  const p2 = await fetchT(pdf.id, { page: 2, density: 72, format: "png" });
  assert.equal(p2.status, 200);
  assert.deepEqual([p2.body.readUInt32BE(16), p2.body.readUInt32BE(20)], [200, 300]);
  assert.equal((await fetchT(pdf.id, { page: 3 })).status, 400);
});

test("webhooks and moderation (imagepp 0.13)", { skip }, async () => {
  // a receiver that checks every signature; the first request fails (retried after 1 s)
  const got = [];
  let secret = "",
    failFirst = true,
    bad = 0;
  const rx = createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      if (failFirst) {
        failFirst = false;
        return res.writeHead(500).end();
      }
      try {
        got.push(verifyWebhook(Buffer.concat(chunks), req.headers["imagepp-signature"], secret));
        res.writeHead(204).end();
      } catch {
        bad++;
        res.writeHead(400).end();
      }
    });
  });
  await new Promise((r) => rx.listen(0, "127.0.0.1", r));
  const wait = async (fn) => {
    for (let i = 0; i < 100; i++) {
      const v = fn();
      if (v) return v;
      await new Promise((r) => setTimeout(r, 100));
    }
    return undefined;
  };
  try {
    const hook = await root.saveWebhook({
      url: `http://127.0.0.1:${rx.address().port}/h`,
      events: ["image.uploaded", "moderation.approved", "moderation.rejected", "moderation.pending"],
    });
    secret = hook.secret;
    assert.match(secret, /^whsec_/);
    assert.deepEqual(
      (await root.webhooks()).map((w) => w.id),
      [hook.id],
    );

    const img = await app.upload(join(FIX, "photo.jpg"), { folder: "review", onDuplicate: "allow" });
    assert.equal(img.moderation.status, "pending");
    assert.ok(
      await wait(() => got.find((e) => e.type === "image.uploaded" && e.data.image.id === img.id)),
      "uploaded event (after a retry)",
    );
    assert.ok(await wait(() => got.find((e) => e.type === "moderation.pending" && e.data.image.id === img.id)));
    assert.equal((await fetch(app.url(img.id))).status, 404, "pending: not public");
    assert.equal((await fetch(app.signedUrl(img.id))).status, 404, "signed without moderate: still hidden");

    const mod = await root.createApp("mod", ["read", "moderate"]);
    const m = new Imagepp({ url: mod.connectionString.replace("localhost", "127.0.0.1") });
    assert.equal((await fetch(m.signedUrl(img.id, { transformation: { width: 50 } }))).status, 200, "moderator sees it");
    assert.equal(
      (await m.moderationQueue()).images.some((i) => i.id === img.id),
      true,
    );
    await assert.rejects(app.approve(img.id), (e) => e instanceof ImageppError && e.status === 403);

    assert.equal((await m.approve(img.id)).moderation.status, "approved");
    assert.equal((await fetch(app.url(img.id))).status, 200);
    assert.ok(await wait(() => got.find((e) => e.type === "moderation.approved")));
    const r = await m.reject(img.id, "blurry");
    assert.deepEqual([r.moderation.status, r.moderation.reason], ["rejected", "blurry"]);
    assert.equal((await fetch(app.url(img.id))).status, 404);
    assert.ok(await wait(() => got.find((e) => e.type === "moderation.rejected" && e.data.reason === "blurry")));
    assert.equal((await root.list({ moderation: "rejected" })).total, 1);

    const log = await root.webhookDeliveries(hook.id);
    assert.ok(
      log.deliveries.some((d) => d.attempts === 2 && d.status === "delivered" && d.log[0].status === 500),
      "retry in the log",
    );
    await root.deleteWebhook(hook.id);
    assert.equal(bad, 0);
  } finally {
    rx.close();
  }
});

test(
  "dashboard API: system, stats, usage, tags, bulk by query, validate, thumbnails, live events (imagepp 0.15)",
  { skip },
  async () => {
    const sys = await root.system();
    assert.equal(sys.name, "imagepp");
    assert.ok(sys.limits.maxUploadBytes > 0 && sys.features.pdf === true);

    const a = await app.upload(join(FIX, "photo.png"), { folder: "dash", tags: ["old-tag", "x"] });
    const b = await app.upload(join(FIX, "photo.jpg"), { folder: "dash", tags: ["old-tag"], access: "private" });

    const stats = await root.stats();
    assert.ok(stats.images >= 2 && stats.uploadsPerDay.length === 30 && Array.isArray(stats.byFormat));

    // thumbnails: plain URL for public images, signed for private ones; both load
    const list = await root.list({ folder: "dash", thumb: "w_32,h_32,c_fill", sort: "id" });
    const ta = list.images.find((i) => i.id === a.id).thumbnailUrl;
    const tb = list.images.find((i) => i.id === b.id).thumbnailUrl;
    assert.match(ta, /\/img\/v1\/w_32,h_32,c_fill\//);
    assert.match(tb, /\/img\/s--_sys\./);
    for (const u of [ta, tb]) assert.equal((await fetch(u)).status, 200);

    // tags everywhere
    assert.equal((await app.renameTag("old-tag", "new-tag")).changed, 2);
    assert.deepEqual((await app.get(a.id)).tags.sort(), ["new-tag", "x"]);
    assert.equal((await app.deleteTag("x")).changed, 1);

    // bulk by query
    const dry = await app.bulk({ query: { folder: "dash", tag: ["new-tag"] }, dryRun: true });
    assert.equal(dry.matched, 2);
    const moved = await app.bulk({ query: { folder: "dash" }, folder: "dash2", addTags: ["moved"] });
    assert.equal(moved.updated, 2);
    assert.throws(() => app.bulk({ folder: "x" }), /either ids or query/);

    // validate
    assert.equal((await app.validateTransform({ width: 200, crop: "fill" })).ok, true);
    const bad = await app.validateTransform("w_abc");
    assert.equal(bad.ok, false);
    assert.ok(bad.errors[0].message.length > 0);

    // live events: an upload elsewhere arrives through events()
    const ctrl = new AbortController();
    const seen = (async () => {
      for await (const e of root.events({ types: ["image.uploaded"], signal: ctrl.signal })) return e;
    })();
    await new Promise((r) => setTimeout(r, 300));
    const c = await app.upload(join(FIX, "photo.png"), { folder: "dash3" });
    const e = await seen;
    ctrl.abort();
    assert.equal(e.type, "image.uploaded");
    assert.equal(e.data.id, c.id);

    // usage (admin); counters are written once a minute, reading flushes them
    const u = await root.usage(7);
    assert.equal(u.perDay.length, 7);
    assert.ok(u.total.uploads >= 3);
    await assert.rejects(app.usage(), (err) => err instanceof ImageppError && err.status === 403);
  },
);

test("editing an uploaded image: signReplace + ifVersion (imagepp 0.17)", { skip }, async () => {
  const img = await app.upload(join(FIX, "photo.jpg"), { folder: "edit", tags: ["t"] });
  // what the browser does with the signed fields
  const post = async (sig, file) => {
    const form = new FormData();
    for (const [k, v] of Object.entries(sig.fields)) form.append(k, v);
    form.append("file", new Blob([readFileSync(join(FIX, file))]), file);
    const r = await fetch(sig.uploadUrl, { method: "POST", body: form });
    return { status: r.status, body: await r.json() };
  };
  // the test app has upload + read + write
  const sig = app.signReplace(img.id, { version: 1 });
  const r = await post(sig, "photo.png");
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.version, 2);
  assert.equal(r.body.folder, "edit");
  assert.equal(r.body.format, "png");
  const stale = await post(sig, "photo.jpg");
  assert.equal(stale.status, 409);
  await assert.rejects(app.replace(img.id, join(FIX, "photo.jpg"), { ifVersion: 1 }), (e) => e.status === 409);
  assert.equal((await app.replace(img.id, join(FIX, "photo.jpg"), { ifVersion: 2 })).version, 3);
  assert.equal((await app.replace(img.id, join(FIX, "photo.jpg"))).version, 4, "old call style still works");
});

test("Next.js loader URLs are what the server takes (SDK 0.16)", { skip }, async () => {
  const face = await app.upload(readFileSync(join(FIX, "face.jpg")), { filename: "face.jpg", onDuplicate: "allow" });
  await app.upload(readFileSync(join(FIX, "logo.png")), { filename: "logo.png", id: "sdk-logo-next", onDuplicate: "allow" });
  const load = imageppLoader({ baseUrl: base });
  const webp = imageppLoader({ baseUrl: base, format: "webp", quality: 70 });
  for (const [url, type] of [
    [load({ src: face.id, width: 640 }), /^image\/(avif|webp)$/],
    [load({ src: `v1/${face.id}`, width: 96, quality: 60 }), /^image\/(avif|webp)$/],
    [load({ src: `c_fill,w_300,h_300,g_face,e_grayscale/${face.id}`, width: 128 }), /^image\/(avif|webp)$/],
    [load({ src: `w_400/l_sdk-logo-next,g_south_east/${face.id}`, width: 256 }), /^image\/(avif|webp)$/],
    [load({ src: app.url(face.id, { transformation: { width: 50, effect: "sepia" } }), width: 64 }), /^image\/(avif|webp)$/],
    [load({ src: "initials:Ana Roy", width: 96 }), null],
    [webp({ src: face.id, width: 320 }), /^image\/webp$/],
  ]) {
    const r = await fetch(url, { headers: { Accept: "image/avif,image/webp,*/*" } });
    const body = Buffer.from(await r.arrayBuffer());
    assert.equal(r.status, 200, `${url} -> ${r.status} ${body}`);
    if (type) assert.match(r.headers.get("content-type"), type, url);
  }
});
