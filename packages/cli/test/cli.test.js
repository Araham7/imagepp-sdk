// The CLI against a real imagepp server (IMAGEPP_BIN + IMAGEPP_FIXTURES), plus offline checks.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn, execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";

const CLI = new URL("../src/cli.js", import.meta.url).pathname;
const BIN = process.env.IMAGEPP_BIN,
  FIX = process.env.IMAGEPP_FIXTURES;
const skip = !BIN || !FIX ? "set IMAGEPP_BIN and IMAGEPP_FIXTURES to run" : false;
let proc, dir, env;

function run(args, extraEnv = {}) {
  const r = spawnSync(process.execPath, [CLI, ...args], { env: { ...process.env, ...env, ...extraEnv }, encoding: "utf8" });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

test("offline: help, version, bad usage", () => {
  const { version } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  assert.ok(run(["--help"]).out.startsWith(`imagepp ${version} `));
  assert.equal(run(["--version"]).out.trim(), version);
  assert.match(run(["--help"]).out, /moderation approve/);
  assert.match(run(["--help"]).out, /webhooks add/);
  const bad = run(["frobnicate"], { IMAGEPP_URL: "imagepp://root:x@localhost:1" });
  assert.equal(bad.code, 2);
  assert.match(bad.err, /unknown command/);
  assert.match(run(["list"], { IMAGEPP_URL: "" }).err, /IMAGEPP_URL/);
  assert.equal(
    run(["url", "abc", "-t", "w_96"], { IMAGEPP_URL: "imagepp://root:x@img.example.com?secure=true" }).out.trim(),
    "https://img.example.com/img/w_96/abc",
  );
  // imagepp 0.18 AI commands: usage errors before any request
  assert.match(run(["--help"]).out, /remove-object <id>/);
  const u = { IMAGEPP_URL: "imagepp://root:x@localhost:1" };
  assert.equal(run(["remove-object", "abc", "--box", "0.1,0.1,0.2,0.2"], u).code, 2);
  assert.match(run(["remove-object", "abc", "--box", "0.1,0.1,2", "--out", "x.jpg"], u).err, /four fractions/);
  assert.match(run(["ai-edit", "abc", "--out", "x.png"], u).err, /at least one of/);
});

test("offline: upload names the extra copies past duplicateOf (imagepp 0.27+ duplicateCount)", async () => {
  const { createServer } = await import("node:http");
  const { writeFileSync } = await import("node:fs");
  const answers = [
    { duplicateOf: ["a", "b"], duplicateCount: 15 },
    { duplicateOf: ["a", "b"], duplicateCount: 2 },
    { duplicateOf: ["a"] }, // a server before 0.27.0: no duplicateCount
  ];
  let n = 0;
  const server = createServer((req, res) => {
    req.resume();
    req.on("end", () => {
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ id: `up${n}`, url: `http://x/img/up${n}`, ...answers[n++] }));
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const tmp = mkdtempSync(join(tmpdir(), "imagepp-cli-dup-"));
  const file = join(tmp, "a.jpg");
  writeFileSync(file, "x");
  const cli = (args) =>
    new Promise((resolve) => {
      const p = spawn(process.execPath, [CLI, ...args], {
        env: { ...process.env, IMAGEPP_URL: `imagepp://root:x@127.0.0.1:${server.address().port}` },
      });
      let out = "";
      p.stdout.on("data", (d) => (out += d));
      p.on("close", () => resolve(out));
    });
  try {
    assert.match(await cli(["upload", file]), /same as a, b and 13 more \(15 copies\)/);
    const exact = await cli(["upload", file]);
    assert.match(exact, /\(same as a, b\)/);
    assert.doesNotMatch(exact, /more/);
    assert.match(await cli(["upload", file]), /\(same as a\)/);
  } finally {
    server.close();
    rmSync(tmp, { recursive: true, force: true });
  }
});

before(async () => {
  if (skip) return;
  dir = mkdtempSync(join(tmpdir(), "imagepp-cli-"));
  const port = 4800 + Math.floor(Math.random() * 500),
    key = randomBytes(32).toString("hex");
  proc = spawn(BIN, [], {
    cwd: dir,
    stdio: "ignore",
    env: {
      ...process.env,
      PORT: String(port),
      API_KEY: key,
      MASTER_SECRET: randomBytes(32).toString("hex"),
      STORAGE_ROOT: join(dir, "s"),
      DB_PATH: join(dir, "db"),
      TMP_DIR: join(dir, "t"),
    },
  });
  env = { IMAGEPP_URL: `imagepp://root:${key}@127.0.0.1:${port}` };
  for (let i = 0; i < 50; i++) {
    if (run(["health"]).code === 0) break;
    await new Promise((r) => setTimeout(r, 200));
  }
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

test("upload a folder, list, tag, move, delete, restore, backup", { skip }, () => {
  // the fixtures folder has one fake.jpg (not an image): it fails, the rest go up, exit code 1
  const up = run(["upload", FIX, "--folder", "fixtures", "--tags", "test", "--on-duplicate", "allow"]);
  assert.equal(up.code, 1);
  assert.match(up.err, /fake\.jpg: Unsupported file/);
  assert.match(up.out, /\d+ uploaded, 1 failed/);
  const list = JSON.parse(run(["list", "--folder", "fixtures", "--limit", "100", "--json"]).out);
  assert.ok(list.total >= 5);
  const id = list.images[0].id;
  assert.equal(run(["tag", id, "--add", "picked"]).code, 0);
  assert.equal(JSON.parse(run(["search", "--tag", "picked", "--json"]).out).total, 1);
  assert.equal(run(["move", id, "--folder", "moved/here"]).code, 0);
  assert.match(run(["folders"]).out, /here\//);
  assert.match(run(["delete", id]).out, /trash/);
  assert.match(run(["trash"]).out, /1 in the trash/);
  assert.equal(run(["restore", id]).code, 0);
  assert.match(run(["whoami"]).out, /root/);
  assert.equal(run(["info", "does-not-exist"]).code, 1);
  const b = join(dir, "backup");
  const bk = run(["backup", b]);
  assert.equal(bk.code, 0, bk.err);
  assert.equal(readdirSync(join(b, "originals")).length, list.total);
  assert.equal(JSON.parse(readFileSync(join(b, "metadata.json"), "utf8")).images.length, list.total);
  assert.match(run(["backup", b]).out, /0 downloaded/);
});

test("ai, remove-object, ai-edit, list --ocr (imagepp 0.18, a server without models)", { skip }, () => {
  const info = run(["ai"]);
  assert.equal(info.code, 0);
  assert.match(info.out, /enhance\s+yes/);
  assert.match(info.out, /missing: /);
  const id = JSON.parse(run(["upload", join(FIX, "spot.jpg"), "--json"]).out)[0].id;
  const out = join(dir, "removed.jpg");
  const r = run(["remove-object", id, "--box", "0.4,0.37,0.2,0.27", "--out", out]);
  assert.equal(r.code, 0, r.err);
  assert.ok(readFileSync(out).length > 1000);
  const saved = run(["remove-object", id, "--box", "0.4,0.37,0.2,0.27", "--save", "--image-version", "1"]);
  assert.match(saved.out, /saved as version 2/);
  const ed = join(dir, "edit.jpg");
  const e = run(["ai-edit", id, "--improve", "50", "--max-side", "100", "--out", ed]);
  assert.equal(e.code, 0, e.err);
  assert.match(e.out, /from version 2/);
  const tags = run(["analyze", id, "--tasks", "tags"]);
  assert.notEqual(tags.code, 0);
  assert.match(tags.err, /tagging needs|model/);
  assert.match(run(["list", "--ocr", "nothing-like-this"]).out, /0 of 0/);
});

test("system, stats, usage, tags rename/delete, bulk by filters, validate, events (imagepp 0.15)", { skip }, async () => {
  assert.match(run(["system"]).out, /^imagepp \d+\.\d+\.\d+/);
  assert.equal(run(["upload", join(FIX, "photo.png"), "--folder", "cli15", "--tags", "a1,b1"]).code, 0);
  assert.equal(run(["upload", join(FIX, "photo.jpg"), "--folder", "cli15", "--tags", "a1"]).code, 0);
  assert.match(run(["stats"]).out, /^images\s+\d+/);
  assert.match(run(["tags", "rename", "a1", "a2"]).out, /on 2 image/);
  assert.match(run(["tags", "delete", "b1"]).out, /from 1 image/);
  assert.match(run(["bulk", "--folder", "cli15", "--dry-run"]).out, /2 image\(s\) match/);
  assert.match(run(["bulk", "--folder", "cli15", "--add", "z", "--move-to", "cli16"]).out, /2 of 2 updated/);
  assert.equal(run(["bulk", "--add", "z"]).code, 2, "bulk needs a filter");
  assert.match(run(["validate", "w_100,c_fill"]).out, /^ok: /);
  const bad = run(["validate", "w_abc"]);
  assert.equal(bad.code, 1);
  assert.match(bad.out, /^invalid: /);
  assert.match(run(["usage", "--days", "3"]).out, /uploads/);
  // events: start listening, upload, the line arrives
  const child = spawn(process.execPath, [CLI, "events", "--json", "--types", "image.uploaded"], {
    env: { ...process.env, ...env },
  });
  let text = "";
  child.stdout.on("data", (d) => (text += d));
  await new Promise((r) => setTimeout(r, 1200));
  assert.equal(run(["upload", join(FIX, "photo.png"), "--folder", "cli17"]).code, 0);
  for (let i = 0; i < 50 && !text.includes("image.uploaded"); i++) await new Promise((r) => setTimeout(r, 100));
  child.kill("SIGINT");
  assert.match(text, /"type":"image.uploaded"/);
});

test("videos and sounds: upload (resumable), list --kind, prepare, jobs (imagepp 0.19)", { skip }, () => {
  const up = run(["upload", join(FIX, "clip.mp4"), "--id", "cliclip", "--resumable", "--folder", "clivid"]);
  assert.equal(up.code, 0, up.err);
  assert.match(up.out, /cliclip/);
  assert.equal(run(["upload", join(FIX, "tone.mp3"), "--id", "clitone", "--folder", "clivid"]).code, 0);
  const vids = run(["list", "--kind", "video", "--folder", "clivid"]).out;
  assert.match(vids, /cliclip\s+320x240\s+mp4.*0:03/);
  assert.doesNotMatch(vids, /clitone/);
  assert.match(run(["list", "--kind", "audio", "--folder", "clivid"]).out, /clitone\s+sound\s+mp3/);
  const p = run(["prepare", "cliclip", "h_120,f_webm", "f_jpg"]);
  assert.equal(p.code, 0, p.err);
  assert.match(p.out, /^queued\s+h_120,f_webm/m);
  assert.match(p.out, /^on request\s+f_jpg/m);
  assert.equal(run(["prepare", "cliclip", "w_99999"]).code, 1);
  assert.match(run(["jobs"]).out, /^queue: memory/);
  assert.match(run(["--help"]).out, /prepare <id> <transformation>/);
});
