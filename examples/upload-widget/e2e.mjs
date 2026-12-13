/* End-to-end check of the example in a real browser (Playwright + Chrome/Chromium):

     IMAGEPP_ADMIN="imagepp://root:<API_KEY>@127.0.0.1:4000" FILES=/path/to/test/images \
     PAGE=http://127.0.0.1:5199 SHOTS=./shots node e2e.mjs

   FILES: made by `python3 make-test-images.py <folder>` (Pillow). Browser: `npx playwright install
   chromium` once, or CHROME=/usr/bin/google-chrome. PLAYWRIGHT=/path/to/playwright/index.js uses
   another installed copy of Playwright. */
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Imagepp } from "@imagepp/node";

const pw = await import(process.env.PLAYWRIGHT ?? "playwright");
const { chromium } = pw.default ?? pw;
const PAGE = process.env.PAGE ?? "http://127.0.0.1:5199";
const FILES = process.env.FILES;
const SHOTS = process.env.SHOTS ?? "./shots";
mkdirSync(SHOTS, { recursive: true });
const admin = new Imagepp({ url: process.env.IMAGEPP_ADMIN });
const f = (name) => join(FILES, name);

const results = [];
const ok = (cond, name, detail = "") => {
  results.push({ ok: Boolean(cond), name, detail });
  console.log(`${cond ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await chromium.launch({ executablePath: process.env.CHROME ?? undefined, args: ["--no-sandbox"] });

async function waitFor(fn, ms = 20000, what = "condition") {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const v = await fn();
    if (v) return v;
    await sleep(100);
  }
  throw new Error(`timed out waiting for ${what}`);
}

// sizes of what really arrived on the server
async function serverImage(id) {
  const img = await admin.get(id);
  const res = await fetch(`${admin.config.baseUrl}/img/${id}`);
  const bytes = Buffer.from(await res.arrayBuffer());
  return { ...img, bytes };
}

/** red-ish pixel at (fx, fy) (fractions) of an image, decoded in the page */
async function pixelAt(page, bytes, fx, fy) {
  return page.evaluate(
    async ({ b64, fx, fy }) => {
      const blob = await (await fetch(`data:application/octet-stream;base64,${b64}`)).blob();
      const bmp = await createImageBitmap(blob);
      const c = new OffscreenCanvas(bmp.width, bmp.height);
      const g = c.getContext("2d");
      g.drawImage(bmp, 0, 0);
      return [...g.getImageData(Math.floor(bmp.width * fx), Math.floor(bmp.height * fy), 1, 1).data];
    },
    { b64: bytes.toString("base64"), fx, fy },
  );
}

const isRed = (p) => p[0] > 200 && p[1] < 60 && p[2] < 60;

// ======================================================================== desktop
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  const consoleErrors = [];
  page.on("pageerror", (e) => consoleErrors.push(String(e)));
  page.on("console", (m) => m.type() === "error" && !/Failed to load resource/.test(m.text()) && consoleErrors.push(m.text()));
  await page.goto(PAGE);
  const gallery = page.locator("section", { has: page.locator("#gallery-h") });
  const quick = page.locator("section", { has: page.locator("#quick-h") });
  const avatar = page.locator("section", { has: page.locator("#avatar-h") });
  await gallery.locator(".ipp-drop").waitFor();
  await page.screenshot({ path: `${SHOTS}/01-desktop-start.png`, fullPage: true });

  // ---- validation before upload
  await gallery
    .locator('input[data-ipp="file"]')
    .setInputFiles([f("not-a-photo.jpg"), f("notes.pdf"), f("huge-noise.png"), f("tiny-50.png")]);
  const errs = await waitFor(
    async () => {
      const t = await gallery.locator(".ipp-errors li").allInnerTexts();
      return t.length === 4 ? t : null;
    },
    10000,
    "4 rejections",
  );
  ok(
    errs.some((t) => /not-a-photo\.jpg: this is not an image/.test(t)),
    "renamed text file refused",
  );
  ok(
    errs.some((t) => /notes\.pdf: this kind of file is not allowed/.test(t)),
    "PDF refused",
  );
  ok(
    errs.some((t) => /huge-noise\.png: the file is too big \(max 5 MB\)/.test(t)),
    "file over 5 MB refused before upload",
  );
  ok(
    errs.some((t) => /tiny-50\.png: the picture is too small \(at least 100 × 100/.test(t)),
    "too small picture refused",
  );
  ok((await page.locator(".ipp-modal").count()) === 0, "nothing refused reaches the cropper");
  await gallery.screenshot({ path: `${SHOTS}/02-validation-errors.png` });
  for (let i = 0; i < 4; i++) await gallery.locator(".ipp-errors li button").first().click();

  // ---- keyboard: Tab to the drop zone, Enter opens the file chooser
  await gallery.locator(".ipp-drop").focus();
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.keyboard.press("Enter")]);
  ok(chooser.isMultiple(), "Enter on the focused drop zone opens a multi-file chooser");
  await chooser.setFiles([f("photo1.jpg"), f("photo2.jpg"), f("big-3000x2000.jpg")]);

  // ---- cropper: 3 photos in a row
  const dialog = page.locator('.ipp-modal [role="dialog"]');
  await dialog.waitFor();
  ok(/Photo 1 of 3/.test(await dialog.innerText()), "cropper says Photo 1 of 3");
  ok(await page.evaluate(() => document.activeElement?.classList.contains("ipp-stage")), "focus moves into the crop area");
  const stage = page.locator(".ipp-stage");
  const cropOf = async () => (await stage.getAttribute("data-crop")).split(",").map(Number);
  // photo1: square, drag to move, wheel + key zoom, drag a corner
  await dialog.getByRole("radio", { name: "1:1" }).click();
  let c = await cropOf();
  ok(c[2] === c[3] && c[2] === 900, "1:1 gives the biggest square (900 × 900)", c.join(","));
  const box = await stage.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, -400);
  await sleep(150);
  const zoomed = await cropOf();
  ok(zoomed[2] < c[2] && zoomed[2] === zoomed[3], "mouse wheel zooms in, keeps the square", zoomed.join(","));
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 - 60, box.y + box.height / 2 - 40, { steps: 5 });
  await page.mouse.up();
  const moved = await cropOf();
  ok(moved[0] < zoomed[0] && moved[1] < zoomed[1], "dragging moves the crop", moved.join(","));
  await stage.focus();
  await page.keyboard.press("+");
  await page.keyboard.press("ArrowRight");
  const keyed = await cropOf();
  ok(keyed[2] < moved[2] && keyed[0] > moved[0], "+ zooms, arrow keys move", keyed.join(","));
  // drag the bottom-right corner outwards
  const scale = await page.evaluate(() => {
    const st = document.querySelector(".ipp-stage");
    const [x, y, w] = st.dataset.crop.split(",").map(Number);
    return { w, x, y, sw: st.clientWidth, sh: st.clientHeight };
  });
  const s = Math.min((scale.sw - 32) / 1200, (scale.sh - 32) / 900);
  const ox = (scale.sw - 1200 * s) / 2;
  const oy = (scale.sh - 900 * s) / 2;
  const seX = box.x + ox + (keyed[0] + keyed[2]) * s;
  const seY = box.y + oy + (keyed[1] + keyed[3]) * s;
  await page.mouse.move(seX, seY);
  await page.mouse.down();
  await page.mouse.move(seX + 40, seY + 10, { steps: 4 });
  await page.mouse.up();
  const resized = await cropOf();
  ok(
    resized[2] > keyed[2] && Math.abs(resized[2] - resized[3]) <= 1,
    "dragging a corner resizes and keeps 1:1",
    resized.join(","),
  );
  await page.screenshot({ path: `${SHOTS}/03-cropper-square.png` });
  const expect1 = resized[2];
  await dialog.getByRole("button", { name: "Use photo" }).click();

  // photo2: 16:9, then turn 90 degrees
  await waitFor(async () => /Photo 2 of 3/.test(await dialog.innerText()), 5000, "photo 2");
  await dialog.getByRole("radio", { name: "16:9" }).click();
  await dialog.getByRole("button", { name: /Turn 90/ }).click();
  ok((await stage.getAttribute("data-rotation")) === "90", "Turn 90° turns the photo");
  const r = await cropOf();
  ok(
    Math.abs(r[2] / r[3] - 16 / 9) < 0.02 && r[2] <= 900 && r[3] <= 1200,
    "16:9 kept after turning (portrait 900 × 1200)",
    r.join(","),
  );
  await page.screenshot({ path: `${SHOTS}/04-cropper-16x9-turned.png` });
  await dialog.getByRole("button", { name: "Use photo" }).click();

  // big photo: no crop, but downscale 2400 applies
  await waitFor(async () => /Photo 3 of 3/.test(await dialog.innerText()), 5000, "photo 3");
  await dialog.getByRole("button", { name: "Skip cropping" }).click();
  await waitFor(async () => (await page.locator(".ipp-modal").count()) === 0, 5000, "cropper closed");

  await waitFor(async () => (await gallery.locator('li[data-status="done"]').count()) === 3, 30000, "3 gallery uploads");
  await gallery.screenshot({ path: `${SHOTS}/05-gallery-done.png` });
  let ups = await page.evaluate(() => window.__uploads);
  const s1 = await serverImage(ups[0].id);
  ok(
    s1.width === s1.height && Math.abs(s1.width - expect1) <= 1 && s1.folder === "examples/gallery",
    "square crop arrived on the server",
    `${s1.width}×${s1.height} in ${s1.folder}`,
  );
  const s2 = await serverImage(ups[1].id);
  ok(Math.abs(s2.width / s2.height - 16 / 9) < 0.02, "turned 16:9 crop arrived", `${s2.width}×${s2.height}`);
  const s3 = await serverImage(ups[2].id);
  ok(s3.width === 2400 && s3.height === 1600, "3000×2000 photo shrunk to 2400×1600 in the browser", `${s3.width}×${s3.height}`);
  ok(s1.bytes.length > 1000 && ups[0].tags?.includes("gallery"), "signed folder + tags applied by the server");

  // ---- drop (simulated) of a phone photo with EXIF orientation 6
  const exifB64 = readFileSync(f("phone-exif6.jpg")).toString("base64");
  await gallery.locator(".ipp-drop").evaluate(async (el, b64) => {
    const blob = await (await fetch(`data:image/jpeg;base64,${b64}`)).blob();
    const dt = new DataTransfer();
    dt.items.add(new File([blob], "phone-exif6.jpg", { type: "image/jpeg" }));
    el.dispatchEvent(new DragEvent("dragenter", { dataTransfer: dt, bubbles: true }));
    el.dispatchEvent(new DragEvent("dragover", { dataTransfer: dt, bubbles: true }));
    el.dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true }));
  }, exifB64);
  await dialog.waitFor();
  await dialog.getByRole("radio", { name: "1:1" }).click();
  const sq = await cropOf();
  ok(sq[2] === 800 && sq[3] === 800, "EXIF 6 photo is shown upright (800 wide portrait)", sq.join(","));
  await stage.focus();
  for (let i = 0; i < 12; i++) await page.keyboard.press("Shift+ArrowUp");
  await dialog.getByRole("button", { name: "Use photo" }).click();
  await waitFor(async () => (await page.evaluate(() => window.__uploads.length)) === 4, 20000, "exif upload");
  ups = await page.evaluate(() => window.__uploads);
  const s4 = await serverImage(ups[3].id);
  const topRight = await pixelAt(page, s4.bytes, 0.95, 0.03);
  const topLeft = await pixelAt(page, s4.bytes, 0.03, 0.03);
  ok(
    s4.width === 800 && s4.height === 800 && isRed(topRight) && !isRed(topLeft),
    "drop works and EXIF orientation is respected in the crop",
    `tr=${topRight} tl=${topLeft}`,
  );

  // ---- paste (Ctrl+V) an image
  const pngB64 = readFileSync(f("transparent.png")).toString("base64");
  await page.evaluate(async (b64) => {
    const blob = await (await fetch(`data:image/png;base64,${b64}`)).blob();
    const dt = new DataTransfer();
    dt.items.add(new File([blob], "pasted.png", { type: "image/png" }));
    document.body.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
  }, pngB64);
  await dialog.waitFor();
  ok(true, "paste opens the cropper");
  await dialog.getByRole("button", { name: "Skip cropping" }).click();
  await waitFor(async () => (await page.evaluate(() => window.__uploads.length)) === 5, 20000, "pasted upload");
  ups = await page.evaluate(() => window.__uploads);
  ok(
    ups[4].format === "png" && ups[4].width === 600,
    "pasted PNG uploaded untouched (still PNG)",
    `${ups[4].format} ${ups[4].width}×${ups[4].height}`,
  );

  // ---- progress, 3 at a time, cancel (slow network)
  const cdp = await ctx.newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Network.emulateNetworkConditions", {
    offline: false,
    latency: 50,
    downloadThroughput: 5e6,
    uploadThroughput: 25 * 1024,
  });
  await quick
    .locator('input[data-ipp="file"]')
    .setInputFiles([f("photo1.jpg"), f("photo2.jpg"), f("photo3.jpg"), f("photo4.jpg"), f("photo5.jpg")]);
  let maxBusy = 0;
  let sawProgress = false;
  let shot = false;
  let canceled = false;
  const t0 = Date.now();
  while (Date.now() - t0 < 60000) {
    const st = await quick
      .locator("li[data-status]")
      .evaluateAll((els) =>
        els.map((e) => [e.dataset.status, Number(e.querySelector('[role="progressbar"]').getAttribute("aria-valuenow"))]),
      );
    const busy = st.filter(([s]) => s === "signing" || s === "uploading").length;
    maxBusy = Math.max(maxBusy, busy);
    if (st.some(([s, v]) => s === "uploading" && v > 0 && v < 100)) {
      sawProgress = true;
      if (!shot) {
        shot = true;
        await quick.screenshot({ path: `${SHOTS}/06-progress.png` });
      }
    }
    if (!canceled && st.length === 5 && st[4][0] === "queued") {
      await quick.locator("li[data-status]").nth(4).getByRole("button", { name: "Cancel" }).click();
      canceled = true;
    }
    if (st.length === 5 && st.every(([s]) => s === "done" || s === "canceled" || s === "error")) break;
    await sleep(100);
  }
  const final = await quick.locator("li[data-status]").evaluateAll((els) => els.map((e) => e.dataset.status));
  ok(maxBusy === 3, "never more than 3 uploads at once", `max ${maxBusy}`);
  ok(sawProgress, "progress bar moves between 0 and 100 %");
  ok(
    final.filter((x) => x === "done").length === 4 && final[4] === "canceled",
    "cancel stops a queued upload; the rest finish",
    final.join(","),
  );
  const live = await quick.locator('[aria-live="polite"]').innerText();
  ok(/uploaded/.test(live) || live === "", "screen-reader live region announces results", live);
  await cdp.send("Network.emulateNetworkConditions", {
    offline: false,
    latency: 0,
    downloadThroughput: -1,
    uploadThroughput: -1,
  });

  // ---- a failed upload, then Retry
  let failNext = true;
  await page.route("**/api/v1/upload", (route) => (failNext ? ((failNext = false), route.abort("failed")) : route.continue()));
  await quick.getByRole("button", { name: "Clear finished" }).click();
  await quick.locator('input[data-ipp="file"]').setInputFiles([f("photo3.jpg")]);
  await waitFor(async () => (await quick.locator('li[data-status="error"]').count()) === 1, 15000, "forced failure");
  const errText = await quick.locator('li[data-status="error"] .ipp-status').innerText();
  ok(/Upload failed: check the connection/.test(errText), "a network failure is shown clearly", errText);
  await quick.screenshot({ path: `${SHOTS}/07-failed.png` });
  await quick.getByRole("button", { name: "Retry" }).click();
  await waitFor(async () => (await quick.locator('li[data-status="done"]').count()) === 1, 15000, "retry done");
  ok(true, "Retry uploads it again");
  await page.unroute("**/api/v1/upload");

  // ---- server error message (bad signature from a broken backend)
  await page.route("**/api/sign?kind=quick", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        uploadUrl: `${admin.config.baseUrl}/api/v1/upload`,
        fields: { key: "ak_nope", timestamp: "1", signature: "00" },
      }),
    }),
  );
  await quick.locator('input[data-ipp="file"]').setInputFiles([f("photo4.jpg")]);
  await waitFor(async () => (await quick.locator('li[data-status="error"]').count()) === 1, 15000, "server refusal");
  const srv = await quick.locator('li[data-status="error"] .ipp-status').innerText();
  ok(/Signed upload/.test(srv), "the server's own error message is shown", srv);
  await page.unroute("**/api/sign?kind=quick");

  // ---- avatar
  await avatar.locator('input[data-ipp="file"]').setInputFiles([f("photo5.jpg")]);
  await dialog.waitFor();
  const radios = await dialog.getByRole("radio").count();
  ok(
    radios === 0 && (await dialog.getByRole("button", { name: "Skip cropping" }).count()) === 0,
    "avatar: circle crop only, cropping required",
  );
  await dialog.getByRole("slider", { name: "Zoom" }).fill("1.5");
  const av = await cropOf();
  ok(av[2] === av[3] && av[2] === 600, "zoom slider sets 1.5× (600 of 900)", av.join(","));
  await page.screenshot({ path: `${SHOTS}/08-avatar-circle-crop.png` });
  await dialog.getByRole("button", { name: "Use photo" }).click();
  await waitFor(
    async () => (await page.evaluate(() => window.__uploads.filter((u) => u.kind === "avatar").length)) === 1,
    20000,
    "avatar upload",
  );
  ups = await page.evaluate(() => window.__uploads);
  const a = ups.find((u) => u.kind === "avatar");
  const src = await avatar.locator("img").getAttribute("src");
  ok(src.includes(a.id) && /c_thumb,g_face,r_max/.test(src), "avatar shows the new photo", src);
  const sa = await serverImage(a.id);
  ok(
    sa.width === 600 && sa.height === 600 && sa.folder === "examples/avatars",
    "avatar arrived square in examples/avatars",
    `${sa.width}×${sa.height} ${sa.folder}`,
  );
  ok(/Change photo/.test(await avatar.innerText()), "button now says Change photo");
  await avatar.screenshot({ path: `${SHOTS}/09-avatar-done.png` });

  // ---- Hindi labels
  await page.getByRole("button", { name: "हिन्दी" }).click();
  ok(/फ़ोटो यहाँ छोड़ें/.test(await gallery.innerText()), "labels switch to Hindi");
  await page.screenshot({ path: `${SHOTS}/10-hindi.png`, fullPage: true });
  await page.getByRole("button", { name: "English" }).click();

  ok(consoleErrors.length === 0, "no JavaScript errors in the page", consoleErrors.join(" | "));
  await ctx.close();
}

// ======================================================================== mobile (touch)
{
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
  });
  const page = await ctx.newPage();
  await page.goto(PAGE);
  const gallery = page.locator("section", { has: page.locator("#gallery-h") });
  await gallery.locator(".ipp-drop").waitFor();
  await page.screenshot({ path: `${SHOTS}/11-mobile-start.png` });
  ok(
    (await gallery.locator('input[data-ipp="camera"]').getAttribute("capture")) === "environment",
    "mobile: camera button opens the back camera",
  );
  await gallery.locator('input[data-ipp="file"]').setInputFiles([f("photo2.jpg")]);
  const stage = page.locator(".ipp-stage");
  await stage.waitFor();
  await page.getByRole("radio", { name: "4:3" }).tap();
  const before = (await stage.getAttribute("data-crop")).split(",").map(Number);
  // pinch out with two fingers
  const b = await stage.boundingBox();
  const cx = b.x + b.width / 2;
  const cy = b.y + b.height / 2;
  const cdp = await ctx.newCDPSession(page);
  const touch = (type, pts) =>
    cdp.send("Input.dispatchTouchEvent", { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) });
  await touch("touchStart", [
    [cx - 30, cy],
    [cx + 30, cy],
  ]);
  for (let i = 1; i <= 8; i++)
    await touch("touchMove", [
      [cx - 30 - i * 10, cy],
      [cx + 30 + i * 10, cy],
    ]);
  await touch("touchEnd", []);
  await sleep(100);
  const after = (await stage.getAttribute("data-crop")).split(",").map(Number);
  ok(
    after[2] < before[2] && Math.abs(after[2] / after[3] - 4 / 3) < 0.02,
    "mobile: pinch zooms in, keeps 4:3",
    `${before.join(",")} -> ${after.join(",")}`,
  );
  // one finger drag
  await touch("touchStart", [[cx, cy]]);
  for (let i = 1; i <= 5; i++) await touch("touchMove", [[cx - i * 8, cy - i * 4]]);
  await touch("touchEnd", []);
  const dragged = (await stage.getAttribute("data-crop")).split(",").map(Number);
  ok(dragged[0] < after[0], "mobile: one finger moves the crop", dragged.join(","));
  await page.screenshot({ path: `${SHOTS}/12-mobile-cropper.png` });
  await page.getByRole("button", { name: "Use photo" }).tap();
  try {
    await waitFor(async () => (await gallery.locator('li[data-status="done"]').count()) === 1, 20000, "mobile upload");
  } catch (e) {
    const items = await gallery.locator("li[data-status]").evaluateAll((els) => els.map((el) => `${el.dataset.status}: ${el.innerText.replace(/\s+/g, " ")}`));
    console.log("mobile state:", JSON.stringify({ dialogs: await page.locator(".ipp-modal").count(), items }));
    await page.screenshot({ path: `${SHOTS}/mobile-timeout.png` });
    throw e;
  }
  const up = (await page.evaluate(() => window.__uploads))[0];
  const sm = await serverImage(up.id);
  ok(Math.abs(sm.width / sm.height - 4 / 3) < 0.02, "mobile: 4:3 crop arrived", `${sm.width}×${sm.height}`);
  await page.screenshot({ path: `${SHOTS}/13-mobile-done.png`, fullPage: true });
  await ctx.close();
}

await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length} passed, ${failed.length} failed`);
process.exit(failed.length ? 1 : 0);
