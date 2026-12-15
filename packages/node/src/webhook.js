/**
 * Check that a webhook really comes from your imagepp server (imagepp 0.13+).
 *
 * imagepp signs every delivery:  Imagepp-Signature: t=<unix seconds>,v1=<hex>
 *   v1 = hex(HMAC-SHA256(endpoint secret, `${t}.${raw body}`))
 * The signature is made again on every retry with the current time, so refusing anything older
 * than a few minutes (replay protection) never refuses a genuine late retry.
 *
 *   app.post("/hooks/imagepp", express.raw({ type: "application/json" }), (req, res) => {
 *     const event = verifyWebhook(req.body, req.get("Imagepp-Signature"), process.env.IMAGEPP_WEBHOOK_SECRET);
 *     // event.type, event.data.image ...
 *     res.sendStatus(204);
 *   });
 *
 * Use the raw body (Buffer or string) exactly as received: parsing and re-serialising JSON changes it.
 */
import { createHmac, timingSafeEqual } from "node:crypto";

/** Thrown when a webhook is not genuine (bad / missing / old signature). */
export class WebhookVerificationError extends Error {
  constructor(message) {
    super(message);
    this.name = "WebhookVerificationError";
  }
}

/**
 * The signature header for a body (what imagepp sends). Handy for tests.
 * @param {string | Buffer} rawBody
 * @param {string} secret
 * @param {number} [timestamp] unix seconds (default now)
 * @returns {string}
 */
export function webhookSignature(rawBody, secret, timestamp = Math.floor(Date.now() / 1000)) {
  const body = typeof rawBody === "string" ? Buffer.from(rawBody, "utf8") : Buffer.from(rawBody);
  const mac = createHmac("sha256", secret).update(`${timestamp}.`, "utf8").update(body).digest("hex");
  return `t=${timestamp},v1=${mac}`;
}

/**
 * Verify and parse a webhook. Throws WebhookVerificationError if it is not genuine.
 * @template [T=WebhookEvent]
 * @param {string | Buffer | Uint8Array} rawBody the request body exactly as received
 * @param {string | null | undefined} header the Imagepp-Signature header
 * @param {string | string[]} secret the endpoint's secret (whsec_...); several while rotating
 * @param {{ toleranceSec?: number, now?: number }} [o] toleranceSec: 300 by default (0 = no time check)
 * @returns {T}
 */
export function verifyWebhook(rawBody, header, secret, o = {}) {
  if (rawBody == null) throw new WebhookVerificationError("No body (use the raw body, e.g. express.raw())");
  if (typeof rawBody === "object" && !(rawBody instanceof Uint8Array))
    throw new WebhookVerificationError("Pass the raw body (Buffer or string), not parsed JSON");
  if (!header || typeof header !== "string") throw new WebhookVerificationError("Missing Imagepp-Signature header");
  const secrets = (Array.isArray(secret) ? secret : [secret]).filter(Boolean);
  if (!secrets.length) throw new WebhookVerificationError("No webhook secret given");

  let t = "";
  const sigs = [];
  for (const part of header.split(",")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    const k = part.slice(0, i).trim();
    const v = part.slice(i + 1).trim();
    if (k === "t") t = v;
    else if (k === "v1") sigs.push(v);
  }
  if (!/^\d{1,12}$/.test(t) || !sigs.length) throw new WebhookVerificationError("Malformed Imagepp-Signature header");

  const tolerance = o.toleranceSec ?? 300;
  const now = o.now ?? Math.floor(Date.now() / 1000);
  if (tolerance > 0 && Math.abs(now - Number(t)) > tolerance)
    throw new WebhookVerificationError("Webhook timestamp is outside the tolerance (replayed or clock skew)");

  const body = typeof rawBody === "string" ? Buffer.from(rawBody, "utf8") : Buffer.from(rawBody);
  let ok = false;
  for (const s of secrets) {
    const expected = Buffer.from(createHmac("sha256", s).update(`${t}.`, "utf8").update(body).digest("hex"), "utf8");
    for (const sig of sigs) {
      const got = Buffer.from(sig, "utf8");
      if (got.length === expected.length && timingSafeEqual(got, expected)) ok = true;
    }
  }
  if (!ok) throw new WebhookVerificationError("Webhook signature does not match");
  try {
    return JSON.parse(body.toString("utf8"));
  } catch {
    throw new WebhookVerificationError("Webhook body is not JSON");
  }
}

/**
 * @typedef {"image.uploaded" | "image.updated" | "image.deleted" | "image.restored" | "image.purged"
 *   | "image.version_created" | "moderation.pending" | "moderation.approved" | "moderation.rejected"
 *   | "webhook.ping"} WebhookEventType
 */
/**
 * @typedef {object} WebhookEvent
 * @property {string} id         evt_... (the same for every endpoint and every retry: use it to drop duplicates)
 * @property {WebhookEventType} type
 * @property {number} created    unix seconds
 * @property {{ image?: import("./client.js").ImageRecord & { id: string }, previousId?: string, reason?: string, webhook?: string, message?: string }} data
 */
