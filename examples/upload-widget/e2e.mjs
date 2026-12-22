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
const isPen = (p) => p[0] > 200 && p[1] < 110 && p[2] < 110 && p[3] > 200; // #ef4444

/** numbers about a part of an image (fractions x0,y0,x1,y1): luminance spread, alpha, pen-red pixels */
async function stats(page, bytes, [x0, y0, x1, y1]) {
  return page.evaluate(
    async ({ b64, x0, y0, x1, y1 }) => {
      const blob = await (await fetch(`data:application/octet-stream;base64,${b64}`)).blob();
      const bmp = await createImageBitmap(blob, { premultiplyAlpha: "none", colorSpaceConversion: "none" });
      const c = new OffscreenCanvas(bmp.width, bmp.height);
      const g = c.getContext("2d");
      g.drawImage(bmp, 0, 0);
      const X = Math.floor(bmp.width * x0),
        Y = Math.floor(bmp.height * y0);
      const W = Math.max(1, Math.floor(bmp.width * (x1 - x0))),
        H = Math.max(1, Math.floor(bmp.height * (y1 - y0)));
      const d = g.getImageData(X, Y, W, H).data;
      let n = 0,
        sum = 0,
        sq = 0,
        aMin = 255,
        aMax = 0,
        red = 0,
        nb = 0;
      for (let i = 0; i < d.length; i += 4) {
        const l = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
        n++;
        sum += l;
        sq += l * l;
        aMin = Math.min(aMin, d[i + 3]);
        aMax = Math.max(aMax, d[i + 3]);
        if (d[i] > 200 && d[i + 1] < 110 && d[i + 2] < 110 && d[i + 3] > 200) red++;
        // neighbour difference (texture): pixelated blocks are flat inside
        if (i + 4 < d.length && (i / 4) % W !== W - 1) nb += Math.abs(d[i] - d[i + 4]) + Math.abs(d[i + 1] - d[i + 5]);
      }
      const mean = sum / n;
      return { w: bmp.width, h: bmp.height, std: Math.sqrt(Math.max(0, sq / n - mean * mean)), aMin, aMax, red, rough: nb / n };
    },
    { b64: bytes.toString("base64"), x0, y0, x1, y1 },
  );
}

/** screen point of a spot (fractions) of the photo as the cropper / editor shows it */
async function spot(page, fx, fy) {
  return page.evaluate(
    ([fx, fy]) => {
      const st = document.querySelector(".ipp-stage");
      const r = st.getBoundingClientRect();
      const [W, H] = st.dataset.size.split("x").map(Number);
      const s = Math.min((st.clientWidth - 32) / W, (st.clientHeight - 32) / H);
      const ox = (st.clientWidth - W * s) / 2;
      const oy = (st.clientHeight - H * s) / 2;
      return { x: r.left + ox + fx * W * s, y: r.top + oy + fy * H * s };
    },
    [fx, fy],
  );
}

async function drag(page, from, to, steps = 8) {
  const a = await spot(page, ...from);
  const b = await spot(page, ...to);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps });
  await page.mouse.up();
}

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
  // (headless Chrome now and then drops the first keyboard-opened chooser: try up to 3 times)
  let chooser;
  for (let i = 0; i < 3 && !chooser; i++) {
    await gallery.locator(".ipp-drop").focus();
    [chooser] = await Promise.all([
      page.waitForEvent("filechooser", { timeout: 5000 }).catch(() => null),
      page.keyboard.press("Enter"),
    ]);
  }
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

  // ---- editor: marks, blur, pixelate, remove, undo / redo, text (on a noisy PNG, so changes are measurable)
  {
    const EDIT = process.env.EDIT_SHOTS ?? SHOTS;
    mkdirSync(EDIT, { recursive: true });
    const before = await page.evaluate(() => window.__uploads.length);
    await gallery.locator('input[data-ipp="file"]').setInputFiles([f("edit-noise.png")]);
    await dialog.waitFor();
    ok((await dialog.getByRole("tab").count()) === 2, "cropper has Crop and Edit tabs");
    await dialog.getByRole("tab", { name: /Edit/ }).click();
    ok((await stage.getAttribute("data-mode")) === "edit", "Edit tab switches the stage to drawing");
    const tools = await dialog.locator("[data-tool]").evaluateAll((els) => els.map((e) => e.dataset.tool));
    ok(tools.join(",") === "pen,highlighter,arrow,rect,ellipse,text,blur,pixelate,erase", "all 9 tools offered", tools.join(","));
    await page.screenshot({ path: `${EDIT}/20-editor-tools.png` });
    const edits = async () => Number(await stage.getAttribute("data-edits"));

    // pen (red), arrow
    await dialog.locator('[data-tool="pen"]').click();
    await drag(page, [0.05, 0.08], [0.45, 0.08]);
    await dialog.locator('[data-tool="arrow"]').click();
    await drag(page, [0.05, 0.2], [0.4, 0.3]);
    ok((await edits()) === 2, "pen and arrow add 2 edits");

    // undo / redo with keys and buttons
    await dialog.locator('[data-tool="pen"]').click();
    await drag(page, [0.6, 0.9], [0.9, 0.9]);
    ok((await edits()) === 3, "a third stroke");
    await page.keyboard.press("Control+z");
    ok((await edits()) === 2, "Ctrl+Z undoes it");
    await page.keyboard.press("Control+Shift+z");
    ok((await edits()) === 3, "Ctrl+Shift+Z brings it back");
    await dialog.locator('[data-ipp="undo"]').click();
    ok((await edits()) === 2 && !(await dialog.locator('[data-ipp="redo"]').isDisabled()), "Undo button, Redo now possible");

    // text
    await dialog.locator('[data-tool="text"]').click();
    const tp = await spot(page, 0.55, 0.05);
    await page.mouse.click(tp.x, tp.y);
    await page.locator(".ipp-textbox").fill("Hi Araham");
    await page.keyboard.press("Enter");
    ok((await edits()) === 3 && (await page.locator(".ipp-textbox").count()) === 0, "text typed on the photo");

    // blur brush (big, strong) on the left middle
    await dialog.locator('[data-tool="blur"]').click();
    await dialog.locator('[data-ipp="size"]').fill("20");
    await dialog.locator('[data-ipp="strength"]').fill("10");
    await drag(page, [0.1, 0.55], [0.3, 0.55], 12);
    await drag(page, [0.1, 0.62], [0.3, 0.62], 12);
    // pixelate a box on the right middle
    await dialog.locator('[data-tool="pixelate"]').click();
    await dialog.getByRole("radio", { name: "Box" }).click();
    await dialog.locator('[data-ipp="strength"]').fill("6");
    await drag(page, [0.55, 0.45], [0.85, 0.75]);
    await page.screenshot({ path: `${EDIT}/21-blur-pixelate.png` });
    // remove (transparent) a box at the bottom left
    await dialog.locator('[data-tool="erase"]').click();
    await dialog.getByRole("radio", { name: "Box" }).click();
    await drag(page, [0.05, 0.8], [0.3, 0.95]);
    ok((await edits()) === 7, "blur (2 strokes), pixelate and remove added", String(await edits()));
    await page.screenshot({ path: `${EDIT}/22-remove.png` });
    await dialog.getByRole("button", { name: "Use photo" }).click();
    await waitFor(async () => (await page.evaluate(() => window.__uploads.length)) === before + 1, 30000, "edited upload");
    const ups = await page.evaluate(() => window.__uploads);
    const up = ups[before];
    const se = await serverImage(up.id);
    const orig = readFileSync(f("edit-noise.png"));
    ok(
      se.width === 1000 && se.height === 800 && se.format === "png",
      "edited photo arrived full size as PNG",
      `${se.width}×${se.height} ${se.format}`,
    );
    const penO = await stats(page, se.bytes, [0.1, 0.07, 0.4, 0.09]);
    ok(penO.red > penO.w * 0.1, "pen colour is where the pen went", `${penO.red} red px`);
    const arrowMid = await stats(page, se.bytes, [0.2, 0.23, 0.26, 0.27]);
    ok(arrowMid.red > 20, "arrow drawn", `${arrowMid.red} red px`);
    const textO = await stats(page, se.bytes, [0.55, 0.04, 0.9, 0.12]);
    ok(textO.red > 30, "text drawn in the chosen colour", `${textO.red} red px`);
    const blurO = await stats(page, orig, [0.12, 0.56, 0.28, 0.61]);
    const blurE = await stats(page, se.bytes, [0.12, 0.56, 0.28, 0.61]);
    ok(
      blurE.rough < blurO.rough * 0.25,
      "blurred area lost its detail",
      `rough ${blurO.rough.toFixed(1)} -> ${blurE.rough.toFixed(1)}`,
    );
    const pixO = await stats(page, orig, [0.6, 0.5, 0.8, 0.7]);
    const pixE = await stats(page, se.bytes, [0.6, 0.5, 0.8, 0.7]);
    ok(
      pixE.rough < pixO.rough * 0.2,
      "pixelated box is made of flat blocks",
      `rough ${pixO.rough.toFixed(1)} -> ${pixE.rough.toFixed(1)}`,
    );
    const holeE = await stats(page, se.bytes, [0.07, 0.82, 0.28, 0.93]);
    ok(holeE.aMax === 0, "removed box is transparent (alpha 0)", `alpha ${holeE.aMin}..${holeE.aMax}`);
    const keepO = await stats(page, orig, [0.9, 0.3, 0.99, 0.4]);
    const keepE = await stats(page, se.bytes, [0.9, 0.3, 0.99, 0.4]);
    ok(
      Math.abs(keepO.std - keepE.std) < 0.5 && Math.abs(keepO.rough - keepE.rough) < 0.5 && keepE.aMin === 255,
      "untouched part is unchanged",
      `std ${keepO.std.toFixed(2)}/${keepE.std.toFixed(2)}`,
    );

    // turn, then edit: a JPEG with a removed box comes out as PNG, the hole where it was drawn
    await gallery.locator('input[data-ipp="file"]').setInputFiles([f("photo3.jpg")]);
    await dialog.waitFor();
    await dialog.getByRole("tab", { name: /Edit/ }).click();
    await dialog.locator('[data-ipp="turn"]').click();
    ok((await stage.getAttribute("data-size")) === "900x1200", "turned in the editor (900 × 1200)");
    await dialog.locator('[data-tool="erase"]').click();
    await dialog.getByRole("radio", { name: "Box" }).click();
    await drag(page, [0.1, 0.1], [0.4, 0.3]);
    const note = await dialog.locator(".ipp-note").innerText();
    ok(/saved as PNG/.test(note), "says the JPEG will become a PNG", note);
    await dialog.locator('[data-tool="pen"]').click();
    await drag(page, [0.5, 0.9], [0.9, 0.9]);
    await page.screenshot({ path: `${EDIT}/23-turned-edit.png` });
    await dialog.getByRole("button", { name: "Use photo" }).click();
    await waitFor(async () => (await page.evaluate(() => window.__uploads.length)) === before + 2, 30000, "turned edit upload");
    const up2 = (await page.evaluate(() => window.__uploads))[before + 1];
    const st2 = await serverImage(up2.id);
    const hole2 = await stats(page, st2.bytes, [0.13, 0.13, 0.37, 0.27]);
    const solid2 = await stats(page, st2.bytes, [0.6, 0.4, 0.9, 0.6]);
    const pen2 = await stats(page, st2.bytes, [0.55, 0.88, 0.85, 0.92]);
    ok(
      st2.width === 900 && st2.height === 1200 && st2.format === "png" && hole2.aMax === 0 && solid2.aMin === 255,
      "after turning, the hole is exactly where it was drawn (PNG)",
      `${st2.width}×${st2.height} ${st2.format} hole a=${hole2.aMax} rest a=${solid2.aMin}`,
    );
    ok(pen2.red > 50, "pen after turning lands where it was drawn", `${pen2.red} red px`);
    await gallery.screenshot({ path: `${EDIT}/24-edited-uploads.png` });
  }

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
    const items = await gallery
      .locator("li[data-status]")
      .evaluateAll((els) => els.map((el) => `${el.dataset.status}: ${el.innerText.replace(/\s+/g, " ")}`));
    console.log("mobile state:", JSON.stringify({ dialogs: await page.locator(".ipp-modal").count(), items }));
    await page.screenshot({ path: `${SHOTS}/mobile-timeout.png` });
    throw e;
  }
  const up = (await page.evaluate(() => window.__uploads))[0];
  const sm = await serverImage(up.id);
  ok(Math.abs(sm.width / sm.height - 4 / 3) < 0.02, "mobile: 4:3 crop arrived", `${sm.width}×${sm.height}`);
  await page.screenshot({ path: `${SHOTS}/13-mobile-done.png`, fullPage: true });

  // editor with a finger
  {
    const EDIT = process.env.EDIT_SHOTS ?? SHOTS;
    await gallery.locator('input[data-ipp="file"]').setInputFiles([f("edit-noise.png")]);
    await stage.waitFor();
    await page.getByRole("tab", { name: /Edit/ }).tap();
    await page.locator('[data-tool="pen"]').tap();
    const a = await spot(page, 0.2, 0.5);
    const z = await spot(page, 0.8, 0.5);
    await touch("touchStart", [[a.x, a.y]]);
    for (let i = 1; i <= 10; i++) await touch("touchMove", [[a.x + ((z.x - a.x) * i) / 10, a.y]]);
    await touch("touchEnd", []);
    await sleep(600); // a real finger needs a moment between lifting and the next tap (Chrome's tap detection)
    await page.locator('[data-tool="pixelate"]').tap();
    await sleep(100);
    const tapState = await page
      .locator("[data-tool]")
      .evaluateAll((els) => els.map((e) => `${e.dataset.tool}=${e.getAttribute("aria-checked")}`).join(" "));
    ok(
      (await page.locator('[data-tool="pixelate"]').getAttribute("aria-checked")) === "true",
      "mobile: tapping a tool selects it",
      tapState,
    );
    const p0 = await spot(page, 0.3, 0.7);
    const p1 = await spot(page, 0.5, 0.75);
    await touch("touchStart", [[p0.x, p0.y]]);
    for (let i = 1; i <= 6; i++) await touch("touchMove", [[p0.x + ((p1.x - p0.x) * i) / 6, p0.y + ((p1.y - p0.y) * i) / 6]]);
    await touch("touchEnd", []);
    await sleep(600);
    ok((await stage.getAttribute("data-edits")) === "2", "mobile: finger draws and pixelates");
    await page.screenshot({ path: `${EDIT}/25-mobile-editor.png` });
    await page.getByRole("button", { name: "Use photo" }).tap();
    await waitFor(async () => (await page.evaluate(() => window.__uploads.length)) === 2, 20000, "mobile edited upload");
    const m = await serverImage((await page.evaluate(() => window.__uploads))[1].id);
    const line = await stats(page, m.bytes, [0.25, 0.48, 0.75, 0.52]);
    ok(m.width === 1000 && line.red > 100, "mobile: the finger line arrived", `${m.width}×${m.height}, ${line.red} red px`);
    const pxO = await stats(page, readFileSync(f("edit-noise.png")), [0.33, 0.71, 0.47, 0.74]);
    const pxE = await stats(page, m.bytes, [0.33, 0.71, 0.47, 0.74]);
    ok(
      pxE.rough < pxO.rough * 0.3,
      "mobile: the finger pixelated where it went",
      `rough ${pxO.rough.toFixed(1)} -> ${pxE.rough.toFixed(1)}`,
    );
  }
  await ctx.close();
}

// ======================================================================== animated GIF + PDF (0.7.0)
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(PAGE);
  const files = page.locator("section", { has: page.locator("#files-h") });
  const before = await page.evaluate(() => (window.__uploads ?? []).length);
  await files.locator('input[data-ipp="file"]').setInputFiles([f("animated.gif"), f("doc.pdf")]);
  await sleep(500);
  ok((await page.locator(".ipp-stage").count()) === 0, "animation / PDF: no crop dialog (they go up as they are)");
  await waitFor(async () => (await page.evaluate(() => (window.__uploads ?? []).length)) === before + 2, 30000, "GIF + PDF uploads");
  const ups = (await page.evaluate(() => window.__uploads)).slice(before);
  const gifUp = ups.find((u) => u.format === "gif");
  const pdfUp = ups.find((u) => u.format === "pdf");
  ok((await files.locator('[data-ipp="animated-thumb"]').count()) === 1, "animated GIF: animated preview in the list");
  ok(/every frame/.test(await files.locator(".ipp-item").first().innerText()), "animated GIF: list says it is uploaded as it is");
  const gs = gifUp && (await admin.get(gifUp.id));
  ok(gs && gs.pages === 6 && gs.animated === true, "animated GIF arrived with all 6 frames", gs ? `${gs.pages} frames` : "missing");
  const ps = pdfUp && (await admin.get(pdfUp.id));
  ok(ps && ps.pages === 2, "PDF arrived with 2 pages", ps ? `${ps.pages} pages` : "missing");
  await waitFor(
    async () => files.locator('img[data-ipp="pdf-thumb"]').evaluate((i) => i.complete && i.naturalWidth > 0).catch(() => false),
    20000,
    "PDF thumbnail",
  );
  const thumb = await files.locator('img[data-ipp="pdf-thumb"]').getAttribute("src");
  ok(/\/img\/pg_1,w_120\//.test(thumb ?? ""), "PDF: page-1 thumbnail from the server after upload", thumb ?? "");
  ok(/2 pages/.test(await files.locator(".ipp-item", { has: page.locator('img[data-ipp="pdf-thumb"]') }).innerText()), "PDF: list shows the page count");
  const gifBytes = gifUp && (await serverImage(gifUp.id)).bytes;
  ok(gifBytes && gifBytes.subarray(0, 6).toString() === "GIF89a", "the delivered GIF is still a GIF");
  if (process.env.MEDIA_SHOTS) {
    mkdirSync(process.env.MEDIA_SHOTS, { recursive: true });
    await files.screenshot({ path: `${process.env.MEDIA_SHOTS}/gif-and-pdf-uploaded.png` });
  }
  ok(errors.length === 0, "animation / PDF: no page errors", errors.join(" | "));
  await ctx.close();
}

// ------------------------------------------------------------ <ImageEditor> and <PdfPreview> (imagepp 0.17)
for (const vp of [{ width: 1280, height: 900, name: "laptop" }, { width: 390, height: 844, name: "phone" }]) {
  const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, hasTouch: vp.name === "phone" });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(PAGE);
  const quick = page.locator("section", { has: page.locator("#quick-h") });
  await quick.locator('input[data-ipp="file"]').setInputFiles([f("photo1.jpg")]);
  await waitFor(async () => (await page.evaluate(() => (window.__uploads ?? []).length)) >= 1, 30000, "upload to edit");
  const up = (await page.evaluate(() => window.__uploads)).at(-1);
  const fig = page.locator(`figure[data-id="${up.id}"]`);
  await fig.locator("button.edit").click();
  await page.locator(".ipp-stage").waitFor({ timeout: 20000 });
  ok(true, `${vp.name}: Edit opens the server image in the editor`);
  if (vp.name === "laptop") await page.screenshot({ path: `${SHOTS}/editor-open-${vp.name}.png` });
  await page.getByRole("button", { name: /Turn 90/ }).click();
  await page.locator('[data-ipp="confirm"]').click();
  await waitFor(async () => (await page.evaluate(() => (window.__edits ?? []).length)) >= 1, 30000, "edit saved");
  const saved = (await page.evaluate(() => window.__edits)).at(-1);
  const now = await admin.get(up.id);
  ok(saved.id === up.id && now.version === up.version + 1, `${vp.name}: saved as the next version, same id`, `v${up.version} -> v${now.version}`);
  ok(now.width === up.height && now.height === up.width, `${vp.name}: the turn is in the new version`, `${now.width}x${now.height}`);
  ok(now.folder === up.folder, `${vp.name}: folder kept`);
  const versions = await admin.versions(up.id);
  ok(versions.versions.some((v) => v.version === up.version), `${vp.name}: the old version is kept`);
  await waitFor(async () => /v2/.test(await fig.innerText()), 5000, "grid shows v2");
  ok(true, `${vp.name}: the page shows the new version`);

  // a stale editor: someone else saves first -> 409, nothing lost
  await fig.locator("button.edit").click();
  await page.locator(".ipp-stage").waitFor({ timeout: 20000 });
  await admin.replace(up.id, f("photo2.jpg"));
  await page.getByRole("button", { name: /Turn 90/ }).click();
  await page.locator('[data-ipp="confirm"]').click();
  await waitFor(async () => (await page.evaluate(() => (window.__editErrors ?? []).length)) >= 1, 30000, "409");
  const err = (await page.evaluate(() => window.__editErrors)).at(-1);
  ok(err.status === 409, `${vp.name}: saving over a newer version is refused (409)`);
  ok(/newer version/.test(await page.locator(".ipp-editor-status").innerText()), `${vp.name}: the editor says why`);
  ok((await admin.get(up.id)).version === up.version + 2, `${vp.name}: the other person's version stays current`);
  await page.keyboard.press("Escape");
  await sleep(300);
  if ((await page.locator(".ipp-stage").count()) > 0) await page.locator(".ipp-dialog").getByRole("button", { name: /Cancel/ }).first().click();

  // PdfPreview
  const files = page.locator("section", { has: page.locator("#files-h") });
  const n = await page.evaluate(() => (window.__uploads ?? []).length);
  await files.locator('input[data-ipp="file"]').setInputFiles([f("doc.pdf")]);
  await waitFor(async () => (await page.evaluate(() => (window.__uploads ?? []).length)) > n, 30000, "PDF upload");
  const pdf = (await page.evaluate(() => window.__uploads)).at(-1);
  const pv = page.locator(`figure[data-id="${pdf.id}"] .ipp-pdf`);
  const big = pv.locator(".ipp-pdf-page img");
  const loaded = () => big.evaluate((i) => i.complete && i.naturalWidth > 0).catch(() => false);
  await waitFor(loaded, 20000, "PDF page 1");
  ok(/pg_1/.test(await big.getAttribute("src")), `${vp.name}: PdfPreview shows page 1`);
  ok((await pv.locator("[data-page]").count()) === pdf.pages, `${vp.name}: a thumbnail per page`, `${pdf.pages}`);
  await pv.getByRole("button", { name: "Next page" }).click();
  await waitFor(async () => /pg_2/.test(await big.getAttribute("src")) && (await loaded()), 20000, "PDF page 2");
  ok(true, `${vp.name}: Next shows page 2 (rendered by the server)`);
  ok(await pv.getByRole("button", { name: "Next page" }).isDisabled(), `${vp.name}: Next is off on the last page`);
  await pv.locator(".ipp-pdf-page").focus();
  await page.keyboard.press("ArrowLeft");
  await waitFor(async () => /pg_1/.test(await big.getAttribute("src")), 5000, "ArrowLeft");
  ok(true, `${vp.name}: arrow keys turn pages`);
  await pv.locator('[data-page="2"]').click();
  await waitFor(async () => /pg_2/.test(await big.getAttribute("src")), 5000, "thumbnail click");
  ok(true, `${vp.name}: a thumbnail opens its page`);
  const box = await pv.boundingBox();
  ok(box && box.x + box.width <= vp.width + 1, `${vp.name}: the preview fits the screen`, box ? `${Math.round(box.width)} px` : "");
  await page.locator(`figure[data-id="${pdf.id}"]`).screenshot({ path: `${SHOTS}/pdf-preview-${vp.name}.png` });
  ok(errors.length === 0, `${vp.name}: editor / PDF preview: no page errors`, errors.join(" | "));
  await ctx.close();
}

await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length} passed, ${failed.length} failed`);
process.exit(failed.length ? 1 : 0);
