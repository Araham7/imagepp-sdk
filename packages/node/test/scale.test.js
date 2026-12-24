// CDN purges and upload mappings (imagepp 0.20) against a real server. IMAGEPP_BIN + IMAGEPP_FIXTURES.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { Imagepp, mappedUrl } from "../src/index.js";

const BIN = process.env.IMAGEPP_BIN;
const FIX = process.env.IMAGEPP_FIXTURES;
const skip = !BIN || !FIX ? "set IMAGEPP_BIN and IMAGEPP_FIXTURES to run" : false;
let proc, dir, root, base, side, sidePort;
const purges = [];

before(async () => {
  if (skip) return;
  // one small server: the "CDN purge webhook" (POST) and the old site (GET /media/...)
  side = createServer((req, res) => {
    if (req.method === "POST") {
      let b = "";
      req.on("data", (c) => (b += c));
      req.on("end", () => {
        purges.push(JSON.parse(b));
        res.end("{}");
      });
      return;
    }
    if (req.url === "/media/a/photo.png") return res.end(readFileSync(join(FIX, "photo.png")));
    res.statusCode = 404;
    res.end();
  });
  await new Promise((r) => side.listen(0, "127.0.0.1", r));
  sidePort = side.address().port;
  dir = mkdtempSync(join(tmpdir(), "imagepp-sdk-scale-"));
  const port = 6200 + Math.floor(Math.random() * 400);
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
      CDN_PROVIDER: "webhook",
      CDN_PURGE_URL: `http://127.0.0.1:${sidePort}/purge`,
      CDN_API_TOKEN: randomBytes(16).toString("hex"),
      CDN_PURGE_DELAY: "100",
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
});

after(async () => {
  if (proc && proc.exitCode === null) {
    const exited = new Promise((r) => proc.once("exit", r));
    proc.kill();
    await exited;
  }
  side?.close();
  if (dir) rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

test("cdn() and purgeCdn()", { skip }, async () => {
  assert.equal((await root.cdn()).provider, "webhook");
  const r = await root.purgeCdn(["abc", "def"], { wait: true });
  assert.equal(r.purged, true);
  assert.deepEqual(purges.at(-1).ids.sort(), ["abc", "def"]);
  await root.purgeCdn("all", { wait: true });
  assert.equal(purges.at(-1).all, true);
});

test("mappings: save, fetch through /img/@name/..., list, delete", { skip }, async () => {
  await root.saveMapping("old", { origin: `http://127.0.0.1:${sidePort}/media/`, allowPrivate: true });
  assert.deepEqual((await root.mappings()).map((m) => m.name), ["old"]);
  const res = await fetch(mappedUrl(base, "old", "a/photo.png", { width: 4, format: "png" }));
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("content-type"), "image/png");
  const found = await root.list({ folder: "old" });
  assert.equal(found.total, 1);
  assert.match(found.images[0].id, /^old-[0-9a-f]{16}$/);
  assert.equal((await fetch(mappedUrl(base, "old", "a/missing.png"))).status, 404);
  await root.deleteMapping("old");
  assert.deepEqual(await root.mappings(), []);
});
