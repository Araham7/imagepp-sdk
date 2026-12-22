// signUploadHandler: Express-style and plain Node http, authorize, per-request options, limits.
import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { readFileSync } from "node:fs";
import { Imagepp, signUploadHandler, uploadSignature } from "../src/index.js";

const V = JSON.parse(readFileSync(new URL("../../../test-vectors/signing.json", import.meta.url), "utf8"));
const imagepp = new Imagepp({ baseUrl: "https://img.example.com", appId: V.appId, secret: V.secret });

function expressRes() {
  const r = { code: 0, body: null };
  r.status = (c) => ((r.code = c), r);
  r.json = (b) => (r.body = b);
  return r;
}

test("Express style: signs what the server decides, not what the browser asks", async () => {
  const handler = signUploadHandler(imagepp, {
    authorize: (req) => Boolean(req.user),
    upload: (req, file) => ({ folder: `users/${req.user.id}`, tags: ["web"], context: { name: file.name } }),
  });
  const res = expressRes();
  await handler(
    { method: "POST", user: { id: 42 }, body: { name: "me.jpg", size: 1000, type: "image/jpeg", folder: "admin" } },
    res,
  );
  assert.equal(res.code, 200);
  assert.equal(res.body.uploadUrl, "https://img.example.com/api/v1/upload");
  const f = res.body.fields;
  assert.equal(f.folder, "users/42");
  assert.equal(f.tags, "web");
  assert.equal(f.key, V.appId);
  const { key, signature, ...signed } = f;
  assert.equal(signature, uploadSignature(V.secret, signed), "the signature covers every field");
  assert.ok(res.body.expiresAt > Date.now() / 1000);

  const anon = expressRes();
  await handler({ method: "POST", body: {} }, anon);
  assert.equal(anon.code, 401);
  assert.deepEqual(anon.body, { error: "Sign in to upload" });
});

test("limits and errors", async () => {
  const h = signUploadHandler(imagepp, { maxBytes: 1000 });
  const big = expressRes();
  await h({ method: "POST", body: { size: 5000 } }, big);
  assert.equal(big.code, 413);
  const get = expressRes();
  await h({ method: "GET", body: {} }, get);
  assert.equal(get.code, 405);
  let passed;
  const boom = signUploadHandler(imagepp, {
    upload: () => {
      throw new Error("db down");
    },
  });
  await boom({ method: "POST", body: {} }, expressRes(), (e) => (passed = e));
  assert.equal(passed.message, "db down", "errors go to next() in Express");
  assert.throws(() => signUploadHandler(new Imagepp({ baseUrl: "https://x.test", apiKey: "k" })), /app key/);
});

test("plain Node http server (no Express)", async () => {
  const handler = signUploadHandler(imagepp, { upload: { folder: "uploads" } });
  const server = http.createServer((req, res) => handler(req, res));
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address();
  try {
    const ok = await fetch(`http://127.0.0.1:${port}/`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "a.png" }),
    });
    assert.equal(ok.status, 200);
    assert.equal(ok.headers.get("cache-control"), "no-store");
    const body = await ok.json();
    assert.equal(body.fields.folder, "uploads");
    const bad = await fetch(`http://127.0.0.1:${port}/`, { method: "POST", body: "{not json" });
    assert.equal(bad.status, 400);
  } finally {
    server.close();
  }
});

test("replace (imagepp 0.17): refused unless options.replace allows that image", async () => {
  const plain = signUploadHandler(imagepp, { authorize: () => true });
  const r1 = expressRes();
  await plain({ method: "POST", body: { name: "a.png", replace: { id: "photo1", version: 2 } } }, r1);
  assert.equal(r1.code, 403, "no replace option: every replace refused");

  const seen = [];
  const h = signUploadHandler(imagepp, {
    authorize: () => true,
    upload: () => ({ folder: "never-used-for-replace" }),
    replace: (req, t) => (seen.push(t), t.id === "photo1"),
  });
  const ok = expressRes();
  await h({ method: "POST", body: { name: "a.png", replace: { id: "photo1", version: 2 } } }, ok);
  assert.equal(ok.code, 200);
  assert.deepEqual(seen[0], { id: "photo1", version: 2 });
  const { key, signature, ...signed } = ok.body.fields;
  assert.deepEqual(Object.keys(signed).sort(), ["id", "replace", "timestamp", "version"]);
  assert.equal(signed.replace, "true");
  assert.equal(signature, uploadSignature(V.secret, signed));

  const other = expressRes();
  await h({ method: "POST", body: { replace: { id: "someone-elses" } } }, other);
  assert.equal(other.code, 403);
  const bad = expressRes();
  await h({ method: "POST", body: { replace: "photo1" } }, bad);
  assert.equal(bad.code, 400);
  const badV = expressRes();
  await h({ method: "POST", body: { replace: { id: "photo1", version: 0 } } }, badV);
  assert.equal(badV.code, 400);
  assert.throws(() => imagepp.signUpload({ replace: true }), /signReplace/);
});
