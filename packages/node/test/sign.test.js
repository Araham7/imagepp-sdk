// Signatures must equal the server's: vectors come from imagepp's own C++ code (tools/gen-vectors.cc).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHmac } from "node:crypto";
import { urlMac, urlToken, canonicalParams, uploadSignature, parseConnectionString, Imagepp } from "../src/index.js";

const V = JSON.parse(readFileSync(new URL("../../../test-vectors/signing.json", import.meta.url), "utf8"));

test("URL signatures match the server", () => {
  for (const u of V.urls) {
    assert.equal(urlMac(V.secret, u.rest, u.expires), u.mac, u.rest);
    assert.equal(urlToken(V.appId, V.secret, u.rest, u.expires), u.token, u.rest);
  }
});

test("upload signatures match the server", () => {
  for (const u of V.uploads) {
    assert.equal(canonicalParams(u.fields), u.canonical);
    assert.equal(uploadSignature(V.secret, u.fields), u.signature);
  }
});

test("app secret derivation matches (for reference)", () => {
  const d = V.derive[0];
  const s = createHmac("sha256", d.master).update(`imagepp:app:v1:${d.appId}:${d.salt}`).digest("base64url");
  assert.equal(s, d.secret);
});

test("IMAGEPP_URL parsing", () => {
  assert.deepEqual(parseConnectionString("imagepp://ak_abc:s3cr%2Ft@img.example.com?secure=true"), {
    baseUrl: "https://img.example.com",
    appId: "ak_abc",
    secret: "s3cr/t",
  });
  assert.deepEqual(parseConnectionString("imagepp://root:KEY@localhost:4000"), {
    baseUrl: "http://localhost:4000",
    apiKey: "KEY",
  });
  assert.throws(() => parseConnectionString("https://x@y"), TypeError);
  assert.throws(() => parseConnectionString("nonsense"), TypeError);
});

test("client: urls, signed urls and signed uploads are local", () => {
  const c = new Imagepp({
    url: `imagepp://${V.appId}:${V.secret}@img.example.com?secure=true`,
    fetch: () => {
      throw new Error("no network");
    },
  });
  assert.equal(c.url("abc", { transformation: { width: 96 } }), "https://img.example.com/img/w_96/abc");
  const u = c.signedUrl("abc123", { transformation: "w_200,h_200,c_fill" });
  assert.equal(u, `https://img.example.com/img/${V.urls[0].token}/w_200,h_200,c_fill/abc123`);
  const e = c.signedUrl("abc", { expiresIn: 60 });
  assert.match(e, /^https:\/\/img\.example\.com\/img\/s--ak_TeStApP12345\.\d+\.[A-Za-z0-9_-]{24}--\/abc$/);
  const s = c.signUpload({
    id: "user-42",
    access: "private",
    folder: "users/42",
    tags: ["a", "b"],
    eager: ["t_avatar", { width: 64 }],
  });
  assert.equal(s.fields.key, V.appId);
  assert.equal(s.fields.eager, "t_avatar|w_64");
  const { signature, key, ...signed } = s.fields;
  assert.equal(signature, uploadSignature(V.secret, signed));
  const root = new Imagepp({ url: "imagepp://root:K@localhost:4000" });
  assert.throws(() => root.signedUrl("abc"), /app key/);
});

test("needs a base url", () => {
  const saved = process.env.IMAGEPP_URL;
  delete process.env.IMAGEPP_URL;
  assert.throws(() => new Imagepp(), /IMAGEPP_URL/);
  if (saved) process.env.IMAGEPP_URL = saved;
});
