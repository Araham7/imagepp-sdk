// Webhook signatures must equal the server's: vectors come from imagepp's own C++ code
// (webhooks::signatureHeader, test-vectors/webhooks.json).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { verifyWebhook, webhookSignature, WebhookVerificationError, Imagepp } from "../src/index.js";

const V = JSON.parse(readFileSync(new URL("../../../test-vectors/webhooks.json", import.meta.url), "utf8"));

test("signatures match the server", () => {
  for (const c of V.cases) {
    assert.equal(webhookSignature(c.body, V.secret, c.timestamp), c.header);
    assert.equal(webhookSignature(Buffer.from(c.body, "utf8"), V.secret, c.timestamp), c.header);
  }
});

test("verifyWebhook accepts genuine events (string, Buffer, Uint8Array)", () => {
  for (const c of V.cases) {
    const now = c.timestamp + 10;
    assert.equal(verifyWebhook(c.body, c.header, V.secret, { now }).id, JSON.parse(c.body).id);
    assert.equal(verifyWebhook(Buffer.from(c.body), c.header, V.secret, { now }).type, JSON.parse(c.body).type);
    assert.ok(verifyWebhook(new TextEncoder().encode(c.body), c.header, V.secret, { now }).data);
  }
});

test("verifyWebhook refuses forgeries, replays and parsed bodies", () => {
  const c = V.cases[0];
  const bad = (fn, re) => assert.throws(fn, (e) => e instanceof WebhookVerificationError && re.test(e.message));
  bad(() => verifyWebhook(c.body.replace("cat", "dog"), c.header, V.secret, { now: c.timestamp }), /does not match/);
  bad(() => verifyWebhook(c.body, c.header, "whsec_other", { now: c.timestamp }), /does not match/);
  bad(() => verifyWebhook(c.body, c.header, V.secret, { now: c.timestamp + 301 }), /tolerance/);
  bad(() => verifyWebhook(c.body, c.header, V.secret, { now: c.timestamp - 301 }), /tolerance/);
  bad(() => verifyWebhook(c.body, undefined, V.secret), /Missing/);
  bad(() => verifyWebhook(c.body, "v1=abc", V.secret), /Malformed/);
  bad(() => verifyWebhook(JSON.parse(c.body), c.header, V.secret, { now: c.timestamp }), /raw body/);
  bad(() => verifyWebhook(c.body, c.header, "", { now: c.timestamp }), /secret/);
  // custom tolerance, or none
  assert.ok(verifyWebhook(c.body, c.header, V.secret, { now: c.timestamp + 900, toleranceSec: 1000 }));
  assert.ok(verifyWebhook(c.body, c.header, V.secret, { now: c.timestamp + 1e6, toleranceSec: 0 }));
  // while rotating: either secret
  assert.ok(verifyWebhook(c.body, c.header, ["whsec_new", V.secret], { now: c.timestamp }));
});

test("a fresh signature verifies with the default clock", () => {
  const body = JSON.stringify({ id: "evt_1", type: "webhook.ping", created: 1, data: {} });
  assert.equal(verifyWebhook(body, webhookSignature(body, "s3cr3t"), "s3cr3t").type, "webhook.ping");
});

test("webhook and moderation API calls", async () => {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url: String(url), method: init.method, body: init.body ? JSON.parse(init.body) : undefined });
    const path = new URL(url).pathname;
    const json = path === "/api/v1/webhooks" && init.method === "GET" ? { webhooks: [{ id: "wh_1" }] } : { ok: true };
    return new Response(JSON.stringify(json), { status: 200, headers: { "content-type": "application/json" } });
  };
  const c = new Imagepp({ url: "imagepp://root:key@img.test", fetch });
  assert.deepEqual(await c.webhooks(), [{ id: "wh_1" }]);
  await c.saveWebhook({ url: "https://x.test/h", events: ["image.uploaded"] });
  await c.saveWebhook({ id: "wh_1", enabled: false });
  await c.deleteWebhook("wh_1");
  await c.rotateWebhookSecret("wh_1");
  await c.testWebhook("wh_1");
  await c.webhookDeliveries("wh_1", { limit: 5 });
  await c.redeliver(42);
  await c.moderationQueue({ status: "pending" });
  await c.approve("cat");
  await c.reject("dog", "spam");
  await c.moderate(["a", "b"], "reject", "nope");
  await c.list({ moderation: "rejected" });
  assert.throws(() => c.saveWebhook({ events: ["*"] }), /url is required/);
  const seen = calls.map((x) => `${x.method} ${new URL(x.url).pathname}${new URL(x.url).search}`);
  assert.deepEqual(seen, [
    "GET /api/v1/webhooks",
    "POST /api/v1/webhooks",
    "PATCH /api/v1/webhooks/wh_1",
    "DELETE /api/v1/webhooks/wh_1",
    "POST /api/v1/webhooks/wh_1/rotate",
    "POST /api/v1/webhooks/wh_1/test",
    "GET /api/v1/webhooks/wh_1/deliveries?limit=5",
    "POST /api/v1/webhooks/deliveries/42/redeliver",
    "GET /api/v1/moderation?status=pending",
    "POST /api/v1/images/cat/approve",
    "POST /api/v1/images/dog/reject",
    "POST /api/v1/moderation/bulk",
    "GET /api/v1/images?moderation=rejected",
  ]);
  assert.deepEqual(calls[1].body, { url: "https://x.test/h", events: ["image.uploaded"] });
  assert.deepEqual(calls[2].body, { enabled: false });
  assert.deepEqual(calls[10].body, { reason: "spam" });
  assert.deepEqual(calls[11].body, { ids: ["a", "b"], action: "reject", reason: "nope" });
});
