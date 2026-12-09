/**
 * Signatures, byte-for-byte the same as imagepp's server (src/security/signing.cc).
 * Checked against test-vectors/signing.json, which the server's own code generates.
 *
 *   URL:    mac = base64url(HMAC-SHA256(secret, "url:" + (expires || "") + ":" + rest)).slice(0, 24)
 *           token = "s--" + appId + "." + (expires ? expires + "." : "") + mac + "--"
 *   upload: hex(HMAC-SHA256(secret, "upload:" + canonical(fields)))
 *           canonical = fields except file/key/signature, sorted by name, "a=1&b=2"
 */
import { createHmac } from "node:crypto";

/**
 * @param {string} secret
 * @param {string} rest
 * @param {*} [expires=0]
 * @returns {string}
 */
export function urlMac(secret, rest, expires = 0) {
  const exp = expires > 0 ? String(expires) : "";
  return createHmac("sha256", secret).update(`url:${exp}:${rest}`, "utf8").digest("base64url").slice(0, 24);
}

/**
 * @param {string} appId
 * @param {string} secret
 * @param {string} rest
 * @param {*} [expires=0]
 * @returns {string}
 */
export function urlToken(appId, secret, rest, expires = 0) {
  if (!/^[A-Za-z0-9_-]+$/.test(appId)) throw new RangeError("appId: letters, digits, - and _");
  return `s--${appId}.${expires > 0 ? `${expires}.` : ""}${urlMac(secret, rest, expires)}--`;
}

/** Byte order, like the server's std::map<std::string, ...> (not localeCompare). */
function byteOrder(a, b) {
  const ba = Buffer.from(a, "utf8");
  const bb = Buffer.from(b, "utf8");
  return Buffer.compare(ba, bb);
}

/**
 * @param {Record<string, string>} fields
 * @returns {string}
 */
export function canonicalParams(fields) {
  return Object.keys(fields)
    .filter((k) => k !== "file" && k !== "key" && k !== "signature")
    .sort(byteOrder)
    .map((k) => `${k}=${fields[k]}`)
    .join("&");
}

/**
 * @param {string} secret
 * @param {Record<string, string>} fields
 * @returns {string}
 */
export function uploadSignature(secret, fields) {
  return createHmac("sha256", secret)
    .update(`upload:${canonicalParams(fields)}`, "utf8")
    .digest("hex");
}
