/**
 * Connection settings. The easiest way is one environment variable, like CLOUDINARY_URL:
 *   IMAGEPP_URL=imagepp://ak_x7Hq2...:<secret>@img.example.com?secure=true   (an app key, from POST /api/v1/apps)
 *   IMAGEPP_URL=imagepp://root:<API_KEY>@localhost:4000                      (the server's root key)
 * @typedef {Object} ImageppConfig
 * @property {string} [url] "imagepp://appId:secret@host" (default: process.env.IMAGEPP_URL)
 * @property {string} [baseUrl] "https://img.example.com" (instead of url)
 * @property {string} [appId] app key id ("ak_...") + secret: can also sign URLs and uploads
 * @property {string} [secret]
 * @property {string} [apiKey] the server's root API_KEY (can't sign: signatures need an app)
 * @property {number} [timeoutMs] per request, ms (default 30000)
 * @property {typeof fetch} [fetch] custom fetch (tests, proxies)
 */

/**
 * @typedef {Object} ResolvedConfig
 * @property {string} baseUrl
 * @property {string} [appId]
 * @property {string} [secret]
 * @property {string} [apiKey]
 * @property {number} timeoutMs
 * @property {typeof fetch} fetch
 */

/**
 * @param {string} url
 * @returns {{ baseUrl: string, appId?: string, secret?: string, apiKey?: string }}
 */
export function parseConnectionString(url) {
  let u;
  try {
    u = new URL(url);
  } catch {
    throw new TypeError("IMAGEPP_URL is not a valid URL (expected imagepp://appId:secret@host)");
  }
  if (u.protocol !== "imagepp:") throw new TypeError(`IMAGEPP_URL must start with imagepp:// (got ${u.protocol}//)`);
  if (!u.hostname) throw new TypeError("IMAGEPP_URL has no host");
  const user = decodeURIComponent(u.username);
  const pass = decodeURIComponent(u.password);
  const secure = u.searchParams.get("secure") === "true" || u.searchParams.get("secure") === "1";
  const baseUrl = `${secure ? "https" : "http"}://${u.host}`;
  if (!user || !pass) return { baseUrl };
  if (user === "root") return { baseUrl, apiKey: pass };
  return { baseUrl, appId: user, secret: pass };
}

/**
 * @param {ImageppConfig} [c={}]
 * @returns {ResolvedConfig}
 */
export function resolveConfig(c = {}) {
  const env = typeof process !== "undefined" ? process.env.IMAGEPP_URL : undefined;
  const fromUrl = c.url ?? (c.baseUrl ? undefined : env);
  const parsed = fromUrl ? parseConnectionString(fromUrl) : { baseUrl: c.baseUrl ?? "" };
  const baseUrl = (c.baseUrl ?? parsed.baseUrl).replace(/\/+$/, "");
  if (!/^https?:\/\//.test(baseUrl)) throw new TypeError("imagepp: set IMAGEPP_URL, or pass { url } or { baseUrl }");
  const f = c.fetch ?? globalThis.fetch;
  if (!f) throw new TypeError("imagepp: no fetch() here (Node 18.17+ has one) - pass { fetch }");
  return {
    baseUrl,
    appId: c.appId ?? parsed.appId,
    secret: c.secret ?? parsed.secret,
    apiKey: c.apiKey ?? parsed.apiKey,
    timeoutMs: c.timeoutMs ?? 30000,
    fetch: f,
  };
}
