import { test } from "node:test";
import assert from "node:assert/strict";
import {
  UploadQueue,
  checkDimensions,
  checkFile,
  describeAccept,
  formatBytes,
  matchesAccept,
  needsRender,
  parseBytes,
  roomFor,
  sniffType,
  typeOf,
  validateFile,
} from "../src/upload.js";
import { defaultLabels, mergeLabels } from "../src/labels.js";

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
const JPG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46]);
const WEBP = new TextEncoder().encode("RIFF\0\0\0\0WEBPVP8 ");
const file = (bytes, name, type, size) => {
  const b = new Blob([bytes], { type });
  Object.defineProperty(b, "name", { value: name });
  if (size) Object.defineProperty(b, "size", { value: size });
  return b;
};

test("bytes, types and accept lists", () => {
  assert.equal(formatBytes(512), "512 B");
  assert.equal(formatBytes(1536), "1.5 KB");
  assert.equal(formatBytes(5 * 1024 * 1024), "5 MB");
  assert.equal(parseBytes("5mb"), 5 * 1024 * 1024);
  assert.equal(parseBytes("500 KB"), 500 * 1024);
  assert.equal(parseBytes(1000), 1000);
  assert.equal(parseBytes(undefined), 0);
  assert.throws(() => parseBytes("five"), RangeError);
  assert.equal(describeAccept(["image/jpeg", "image/png", "image/webp"]), "JPEG, PNG, WebP");
  assert.equal(typeOf({ name: "a.JPG" }), "image/jpeg");
  assert.equal(typeOf({ type: "image/png", name: "x.jpg" }), "image/png");
  assert.ok(matchesAccept({ type: "image/webp" }, ["image/*"]));
  assert.ok(matchesAccept({ name: "a.png", type: "" }, [".png"]));
  assert.ok(!matchesAccept({ type: "application/pdf", name: "a.pdf" }, ["image/*"]));
  assert.equal(roomFor(2, 5, { maxFiles: 3 }), 1);
  assert.equal(roomFor(9, 5, {}), 5);
});

test("sniffType reads the real format", async () => {
  assert.equal(await sniffType(new Blob([PNG])), "image/png");
  assert.equal(await sniffType(new Blob([JPG])), "image/jpeg");
  assert.equal(await sniffType(new Blob([WEBP])), "image/webp");
  assert.equal(await sniffType(new Blob(["hello, not a picture"])), null);
});

test("checkFile / checkDimensions give clear messages", () => {
  const pdf = file("x", "cv.pdf", "application/pdf");
  assert.equal(checkFile(pdf).code, "type");
  assert.match(checkFile(pdf).message, /cv\.pdf: this kind of file is not allowed \(allowed: JPEG, PNG, WebP\)/);
  const big = file(PNG, "big.png", "image/png", 6 * 1024 * 1024);
  assert.match(checkFile(big, { maxBytes: "5mb" }).message, /big\.png: the file is too big \(max 5 MB\)/);
  assert.equal(checkFile(file(PNG, "ok.png", "image/png"), { maxBytes: "5mb" }), null);
  assert.match(
    checkDimensions({ width: 50, height: 50 }, { minWidth: 100, minHeight: 100 }, defaultLabels, "a.png").message,
    /at least 100 × 100/,
  );
  assert.equal(checkDimensions({ width: 5000, height: 50 }, { maxWidth: 4000 }).code, "tooLarge");
  // labels can be changed (e.g. Hindi)
  const hi = mergeLabels({ tooBig: (n, m) => `${n}: फ़ाइल बहुत बड़ी है (अधिकतम ${m})` });
  assert.equal(checkFile(big, { maxBytes: "5mb" }, hi).message, "big.png: फ़ाइल बहुत बड़ी है (अधिकतम 5 MB)");
});

test("validateFile: renamed text, real image, pixel limits", async () => {
  const decode = async () => ({ source: {}, width: 640, height: 480, close() {} });
  const fake = file("just text", "photo.jpg", "image/jpeg");
  const r1 = await validateFile(fake, {}, defaultLabels, { decode });
  assert.equal(r1.ok, false);
  assert.equal(r1.rejection.code, "notImage");
  const good = await validateFile(file(PNG, "a.png", "image/png"), { minWidth: 100 }, defaultLabels, { decode });
  assert.equal(good.ok, true);
  assert.equal(good.image.width, 640);
  const small = await validateFile(file(PNG, "a.png", "image/png"), { minWidth: 1000 }, defaultLabels, { decode });
  assert.equal(small.rejection.code, "tooSmall");
  const gifAsPng = await validateFile(file(new TextEncoder().encode("GIF89a......"), "a.png", "image/png"), {}, defaultLabels, {
    decode,
  });
  assert.equal(gifAsPng.rejection.code, "type");
  const broken = await validateFile(file(PNG, "b.png", "image/png"), {}, defaultLabels, {
    decode: async () => {
      throw new Error("bad");
    },
  });
  assert.equal(broken.rejection.code, "notImage");
});

test("needsRender: originals go up untouched unless cropped, turned or too big", () => {
  const img = { width: 800, height: 600 };
  assert.equal(needsRender(img, null, 0), false);
  assert.equal(needsRender(img, { x: 0, y: 0, w: 800, h: 600 }, 0), false);
  assert.equal(needsRender(img, { x: 100, y: 0, w: 600, h: 600 }, 0), true);
  assert.equal(needsRender(img, null, 90), true);
  assert.equal(needsRender(img, null, 0, { maxWidth: 400 }), true);
  assert.equal(needsRender(img, null, 0, { maxWidth: 1000 }), false);
});

// ------------------------------------------------------------------ the queue, with a fake XHR

class FakeXhr {
  static all = [];
  constructor() {
    this.upload = {};
    this.headers = {};
    this.aborted = false;
    FakeXhr.all.push(this);
  }
  open(method, url) {
    this.method = method;
    this.url = url;
  }
  send(form) {
    this.form = form;
  }
  abort() {
    this.aborted = true;
    this.onabort?.();
  }
  progress(loaded, total) {
    this.upload.onprogress?.({ lengthComputable: true, loaded, total });
  }
  respond(status, body) {
    this.status = status;
    this.responseText = typeof body === "string" ? body : JSON.stringify(body);
    this.onload?.();
  }
  networkError() {
    this.onerror?.();
  }
}
const tick = () => new Promise((r) => setTimeout(r, 0));
const blob = (n = 1000, name = "p.jpg") => ({ file: new Blob([new Uint8Array(n)], { type: "image/jpeg" }), name });

test("queue: 3 at a time, signed fields first, progress, done, onComplete", async () => {
  FakeXhr.all = [];
  const signed = [];
  const uploaded = [];
  let completed = null;
  const q = new UploadQueue({
    getSignature: async (info) => {
      signed.push(info);
      return {
        uploadUrl: "https://img.test/api/v1/upload",
        fields: { key: "ak_1", timestamp: "1", signature: "abc", folder: "users/1" },
      };
    },
    createXhr: () => new FakeXhr(),
    onUpload: (r) => uploaded.push(r.id),
    onComplete: (items) => (completed = items.map((i) => i.status)),
  });
  let changes = 0;
  q.subscribe(() => changes++);
  q.add([blob(1000, "a.jpg"), blob(2000, "b.jpg"), blob(3000, "c.jpg"), blob(4000, "d.jpg"), blob(5000, "e.jpg")]);
  await tick();
  assert.equal(FakeXhr.all.length, 3, "only 3 start");
  assert.deepEqual(
    signed.map((s) => s.name),
    ["a.jpg", "b.jpg", "c.jpg"],
  );
  assert.equal(signed[0].size, 1000);
  const x = FakeXhr.all[0];
  assert.equal(x.method, "POST");
  assert.equal(x.url, "https://img.test/api/v1/upload");
  assert.deepEqual([...x.form.keys()], ["key", "timestamp", "signature", "folder", "file"]);
  assert.equal(x.form.get("file").size, 1000);
  x.progress(550, 1100);
  assert.equal(q.getSnapshot()[0].status, "uploading");
  assert.equal(q.getSnapshot()[0].progress, 0.5);
  assert.equal(q.getSnapshot()[0].loaded, 500);
  assert.ok(q.summary().percent > 0);
  x.respond(201, { id: "img_a" });
  await tick();
  assert.equal(q.getSnapshot()[0].status, "done");
  assert.deepEqual(q.getSnapshot()[0].result, { id: "img_a" });
  assert.equal(FakeXhr.all.length, 4, "the 4th starts when one finishes");
  for (const xhr of FakeXhr.all.slice(1)) xhr.respond(201, { id: "img" });
  await tick();
  FakeXhr.all[4].respond(201, { id: "img_e" });
  await tick();
  assert.deepEqual(uploaded, ["img_a", "img", "img", "img", "img_e"]);
  assert.deepEqual(completed, ["done", "done", "done", "done", "done"]);
  assert.ok(changes > 10);
});

test("queue: server error message, cancel, retry", async () => {
  FakeXhr.all = [];
  const errors = [];
  const q = new UploadQueue({
    getSignature: () => ({ uploadUrl: "https://img.test/api/v1/upload", fields: {} }),
    createXhr: () => new FakeXhr(),
    onError: (e, it) => errors.push([e.status, e.message, it.name]),
  });
  const [a, b] = q.add([blob(10, "a.jpg"), blob(10, "b.jpg")]);
  await tick();
  FakeXhr.all[0].respond(422, { error: "Unsupported file: only JPEG, PNG and WebP" });
  await tick();
  assert.equal(q.get(a).status, "error");
  assert.equal(q.get(a).error, "Unsupported file: only JPEG, PNG and WebP");
  assert.deepEqual(errors[0], [422, "Unsupported file: only JPEG, PNG and WebP", "a.jpg"]);
  // cancel a running one: aborted, never reported as an error
  q.cancel(b);
  assert.equal(FakeXhr.all[1].aborted, true);
  assert.equal(q.get(b).status, "canceled");
  FakeXhr.all[1].respond(201, { id: "late" }); // a late answer is ignored
  assert.equal(q.get(b).status, "canceled");
  // retry both
  q.retry(a);
  q.retry(b);
  await tick();
  assert.equal(FakeXhr.all.length, 4);
  FakeXhr.all[2].networkError();
  FakeXhr.all[3].respond(201, { id: "b" });
  await tick();
  assert.equal(q.get(a).error, defaultLabels.network);
  assert.equal(q.get(b).status, "done");
  q.clear();
  assert.equal(q.getSnapshot().length, 0);
});

test("queue: signUrl asks your server; failures are reported; preset needs no signature", async () => {
  FakeXhr.all = [];
  const calls = [];
  const fakeFetch = async (url, init) => {
    calls.push([url, init.method, JSON.parse(init.body), init.headers["Content-Type"], init.credentials]);
    if (JSON.parse(init.body).name === "no.jpg")
      return { ok: false, status: 401, text: async () => JSON.stringify({ error: "Sign in to upload" }) };
    return {
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ uploadUrl: "https://img.test/api/v1/upload", fields: { key: "k" } }),
    };
  };
  const errs = [];
  const q = new UploadQueue({
    signUrl: "/api/sign",
    fetch: fakeFetch,
    createXhr: () => new FakeXhr(),
    onError: (e) => errs.push(e.message),
  });
  q.add([{ ...blob(10, "yes.jpg"), width: 10, height: 20 }, blob(10, "no.jpg")]);
  await tick();
  await tick();
  assert.deepEqual(calls[0], [
    "/api/sign",
    "POST",
    { name: "yes.jpg", size: 10, type: "image/jpeg", width: 10, height: 20 },
    "application/json",
    "same-origin",
  ]);
  assert.equal(FakeXhr.all.length, 1);
  assert.deepEqual(errs, ["Sign in to upload"]);
  assert.equal(q.getSnapshot()[1].status, "error");

  FakeXhr.all = [];
  const p = new UploadQueue({ preset: "avatars", baseUrl: "https://img.test/", createXhr: () => new FakeXhr() });
  p.add([blob(10)]);
  await tick();
  assert.equal(FakeXhr.all[0].url, "https://img.test/api/v1/upload");
  assert.deepEqual([...FakeXhr.all[0].form.keys()], ["preset", "file"]);
  assert.throws(() => new UploadQueue({}), /getSignature, signUrl or preset/);
  assert.throws(() => new UploadQueue({ preset: "x" }), /baseUrl/);

  // a big file with only an unsigned preset: one multipart request, never the resumable endpoint (which
  // needs a signature: it would answer 401)
  FakeXhr.all = [];
  const fetched = [];
  const big = new UploadQueue({
    preset: "avatars",
    baseUrl: "https://img.test/",
    resumableAbove: 1024, // a real 4 KB file is "big" here (Node 18 can't send a Blob with a faked size)
    createXhr: () => new FakeXhr(),
    fetch: async (url) => (fetched.push(url), new Response("{}", { status: 500 })),
  });
  big.add([blob(4096, "big.jpg")]);
  await tick();
  assert.deepEqual(fetched, []);
  assert.equal(FakeXhr.all.length, 1);
  assert.equal(FakeXhr.all[0].url, "https://img.test/api/v1/upload");
  assert.deepEqual([...FakeXhr.all[0].form.keys()], ["preset", "file"]);
});

test("queue: a bad signature answer is an error, not a crash", async () => {
  FakeXhr.all = [];
  const q = new UploadQueue({ getSignature: () => ({ nope: true }), createXhr: () => new FakeXhr() });
  const [id] = q.add([blob()]);
  await tick();
  assert.equal(q.get(id).status, "error");
  assert.match(q.get(id).error, /uploadUrl, fields/);
});
