#!/usr/bin/env node
/**
 * imagepp — the imagepp server from your terminal.
 *
 *   export IMAGEPP_URL=imagepp://ak_...:<secret>@img.example.com?secure=true
 *   imagepp upload ./photos/*.jpg --folder avatars --tags user
 *   imagepp list --folder avatars --tag user
 *   imagepp url <id> -t w_96,h_96,c_thumb,g_face,r_max --sign --expires 600
 *   imagepp backup ./backup
 */
import { mkdir, readdir, stat, writeFile, access } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { join, extname } from "node:path";
import { parseArgs } from "node:util";

import { Imagepp, ImageppError } from "@imagepp/node";

const VERSION = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version;

const HELP = `imagepp ${VERSION} — talk to an imagepp server

Usage: imagepp <command> [options]

Images
  upload <file|dir|url>...   upload files (dirs: every .jpg/.jpeg/.png/.webp inside; --media: videos and sounds too)
       --folder f --tags a,b --access private --preset p --id x --eager t_avatar --on-duplicate reuse
       files over 8 MB (or --resumable) go up in pieces and resume after a dropped connection (imagepp 0.19)
  list | search              --folder f --recursive --tag a,b --any-tag a,b --format png --kind video --q text
                             --ocr "text in the picture" --sort bytes --order asc --limit 20 --offset 0
  info <id>                  details of one image
  update <id>                --folder f --tags a,b --access public|private
  move <id>... --folder f    move images (bulk)
  tag <id>... --add a,b --remove c
  delete <id>... [--permanent]
  restore <id>               take it out of the trash
  trash                      list the trash
  rename <id> <new-id>
  versions <id>
  url <id>                   -t <transformation> [--image-version n] [--sign] [--expires seconds]
  initials <name>            -t <transformation>   (letters avatar URL)

Videos and sounds (imagepp 0.19)
  prepare <id> <transformation>...   make video results ahead (queued): "h_720,f_mp4" "sp_hls"
  jobs                       the server's video job queue

Organize
  folders [--prefix p]       folder tree with counts
  move-folder <from> <to>
  tags                       tags with counts
  tags rename <from> <to>    on every image (merges into an existing tag)
  tags delete <tag>          remove from every image
  bulk                       change every image matching filters (up to 1000; imagepp 0.15)
       filters: --folder f --recursive --tag a,b --any-tag a,b --format png --access private --status pending --q text --ocr text
       change:  --move-to f --add a,b --remove c --set-access public|private --delete   (--dry-run: only count)

AI on the server's CPU (imagepp 0.18)
  ai                         which AI features the server has, what is missing
  analyze <id>...            tags, text in the picture, safety score   [--tasks tags,ocr,moderation] [--dry-run: don't keep]
  remove-object <id>         --box left,top,width,height (fractions 0..1; repeat with ;) | --mask mask.png (white = remove)
                             --out result.jpg (a preview), or --save [--image-version n] (a new version)
  ai-edit <id> --out file    --improve 70 --remove-background --box ... --mask m.png [--max-side 1600] (in this order)

Moderation (imagepp 0.13; needs the moderate or admin permission)
  moderation list            images waiting [--status pending|approved|rejected] [--folder f]
  moderation approve <id>...
  moderation reject <id>... [--reason text]

Webhooks (admin)
  webhooks list
  webhooks add <url> [--events image.uploaded,image.deleted] [--description text]   (prints the secret once)
  webhooks remove <id>
  webhooks test <id>         send a webhook.ping
  webhooks deliveries <id>   the delivery log
  webhooks redeliver <delivery-id>

Server
  system                     version, features and limits of the server
  stats                      library numbers (images, storage, pending, trash, uploads per day)
  usage [--days 30]          API calls, uploads, deliveries per day and per key (admin)
  events [--types a,b]       print live events as they happen (Ctrl-C to stop)
  validate <transformation>  is it valid? (nothing is rendered)
  purge [id]                 clear cached transformations (all: admin)
  whoami                     the key you are using
  health
  backup <dir>               download every original + metadata.json (skips files already there)

Global options
  --url imagepp://...        instead of IMAGEPP_URL
  --json                     raw JSON output
  -h, --help   -v, --version
`;

const IMAGE_EXT = new Set([".jpg", ".jpeg", ".png", ".webp"]);
const MEDIA_EXT = new Set([".mp4", ".m4v", ".mov", ".webm", ".mkv", ".mp3", ".m4a", ".wav", ".ogg", ".oga", ".opus", ".flac"]);
const BIG = 8 * 1024 * 1024;

function csv(v) {
  return typeof v === "string" && v
    ? v
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
    : undefined;
}

function num(v, name) {
  if (v === undefined) return undefined;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) throw new UsageError(`--${name} must be a number`);
  return n;
}

class UsageError extends Error {}

// "0.4,0.4,0.2,0.2;0.1,0.1,0.1,0.1" -> [[0.4, 0.4, 0.2, 0.2], [0.1, 0.1, 0.1, 0.1]]
function boxesOf(v) {
  return v.split(";").map((b) => {
    const n = b.split(",").map(Number);
    if (n.length !== 4 || n.some((x) => !Number.isFinite(x) || x < 0 || x > 1))
      throw new UsageError(`--box: four fractions 0..1 "left,top,width,height" ("${b}")`);
    return n;
  });
}

// "same as a, b" or, past the 10 ids imagepp 0.27+ lists, "same as a, b, … and 5 more (15 copies)"
function sameAs(img) {
  const ids = img.duplicateOf ?? [];
  const all = Math.max(img.duplicateCount ?? 0, ids.length);
  return all > ids.length ? `same as ${ids.join(", ")} and ${all - ids.length} more (${all} copies)` : `same as ${ids.join(", ")}`;
}

function kb(n) {
  return n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${(n / 1024).toFixed(1)} KB`;
}

function line(img) {
  const where = img.folder ? `${img.folder}/` : "";
  const tags = img.tags?.length ? `  [${img.tags.join(", ")}]` : "";
  const mod = img.moderation && img.moderation.status !== "approved" ? img.moderation.status : "";
  const flags = [img.access === "private" ? "private" : "", img.version > 1 ? `v${img.version}` : "", mod]
    .filter(Boolean)
    .join(" ");
  const size = img.kind === "audio" ? "sound" : img.width + "x" + img.height;
  const len = img.kind === "video" || img.kind === "audio" ? `  ${clock(img.duration)}` : "";
  return `${img.id.padEnd(18)} ${String(size).padEnd(11)} ${img.format.padEnd(5)} ${kb(img.bytes).padStart(9)}  ${where}${img.originalName || ""}${len}${tags}${flags ? "  (" + flags + ")" : ""}`;
}

// 3000 -> "0:03"
function clock(ms) {
  const t = Math.round((ms || 0) / 1000);
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
}

async function expandInputs(inputs, media = false) {
  const out = [];
  for (const i of inputs) {
    if (/^https?:\/\//i.test(i)) {
      out.push(i);
      continue;
    }
    const s = await stat(i).catch(() => null);
    if (!s) throw new UsageError(`not found: ${i}`);
    if (s.isDirectory()) {
      for (const e of await readdir(i, { recursive: true })) {
        const p = join(i, String(e));
        const ext = extname(p).toLowerCase();
        if ((IMAGE_EXT.has(ext) || (media && MEDIA_EXT.has(ext))) && (await stat(p)).isFile()) out.push(p);
      }
    } else out.push(i);
  }
  return out;
}

// run `fn` over items, at most `limit` at once
async function pool(items, limit, fn) {
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) await fn(items[next++]);
  });
  await Promise.all(workers);
}

async function main(argv) {
  const { values: o, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      url: { type: "string" },
      json: { type: "boolean" },
      help: { type: "boolean", short: "h" },
      version: { type: "boolean", short: "v" },
      folder: { type: "string" },
      tags: { type: "string" },
      tag: { type: "string" },
      "any-tag": { type: "string" },
      access: { type: "string" },
      preset: { type: "string" },
      id: { type: "string" },
      eager: { type: "string" },
      "on-duplicate": { type: "string" },
      recursive: { type: "boolean" },
      format: { type: "string" },
      q: { type: "string" },
      sort: { type: "string" },
      order: { type: "string" },
      limit: { type: "string" },
      offset: { type: "string" },
      add: { type: "string" },
      remove: { type: "string" },
      permanent: { type: "boolean" },
      transformation: { type: "string", short: "t" },
      "image-version": { type: "string" },
      sign: { type: "boolean" },
      expires: { type: "string" },
      prefix: { type: "string" },
      concurrency: { type: "string" },
      status: { type: "string" },
      reason: { type: "string" },
      events: { type: "string" },
      description: { type: "string" },
      days: { type: "string" },
      types: { type: "string" },
      "move-to": { type: "string" },
      "set-access": { type: "string" },
      delete: { type: "boolean" },
      "dry-run": { type: "boolean" },
      ocr: { type: "string" },
      tasks: { type: "string" },
      box: { type: "string" },
      mask: { type: "string" },
      out: { type: "string" },
      save: { type: "boolean" },
      improve: { type: "string" },
      "remove-background": { type: "boolean" },
      "max-side": { type: "string" },
      kind: { type: "string" },
      media: { type: "boolean" },
      resumable: { type: "boolean" },
    },
  });
  const [cmd, ...args] = positionals;
  if (o.version && !cmd) {
    console.log(VERSION);
    return 0;
  }
  if (o.help || !cmd) {
    process.stdout.write(HELP);
    return cmd || o.help ? 0 : 1;
  }
  if (o.version || cmd === "version") {
    console.log(VERSION);
    return 0;
  }
  const KNOWN = [
    "upload",
    "list",
    "search",
    "info",
    "update",
    "move",
    "tag",
    "delete",
    "restore",
    "trash",
    "rename",
    "versions",
    "url",
    "initials",
    "folders",
    "move-folder",
    "tags",
    "purge",
    "whoami",
    "health",
    "backup",
    "moderation",
    "webhooks",
    "bulk",
    "system",
    "stats",
    "usage",
    "events",
    "validate",
    "ai",
    "analyze",
    "remove-object",
    "ai-edit",
    "prepare",
    "jobs",
  ];
  if (!KNOWN.includes(cmd)) throw new UsageError(`unknown command "${cmd}" (imagepp --help)`);
  const c = new Imagepp(o.url ? { url: o.url } : {});
  const out = (data, human) => (o.json ? console.log(JSON.stringify(data, null, 2)) : human());
  const need = (n, usage) => {
    if (args.length < n) throw new UsageError(`usage: imagepp ${usage}`);
  };

  switch (cmd) {
    case "upload": {
      need(1, "upload <file|dir|url>...");
      const files = await expandInputs(args, o.media);
      if (o.id && files.length > 1) throw new UsageError("--id works with one file only");
      let failed = 0;
      const results = [];
      await pool(files, Number(o.concurrency ?? 4), async (f) => {
        try {
          const opts = {
            id: o.id,
            folder: o.folder,
            tags: csv(o.tags),
            access: o.access,
            preset: o.preset,
            eager: o.eager ? o.eager.split("|") : undefined,
            onDuplicate: o["on-duplicate"],
          };
          const local = !/^https?:\/\//i.test(f);
          const size = local ? (await stat(f)).size : 0;
          let shown = -1;
          const img =
            local && (o.resumable || size > BIG)
              ? await c.uploadLarge(f, {
                  ...opts,
                  onProgress: (sent, total) => {
                    const pct = Math.floor((sent / total) * 10) * 10;
                    if (!o.json && pct !== shown && process.stderr.isTTY) process.stderr.write(`  ${f}: ${(shown = pct)}%\n`);
                  },
                })
              : await c.upload(f, opts);
          results.push(img);
          if (!o.json)
            console.log(
              `✓ ${f} → ${img.id}  ${img.url}${img.reused ? "  (already there: reused)" : img.duplicateOf ? `  (${sameAs(img)})` : ""}`,
            );
        } catch (e) {
          failed++;
          if (!o.json) console.error(`✗ ${f}: ${e.message}`);
          results.push({ file: f, error: e.message });
        }
      });
      if (o.json) console.log(JSON.stringify(results, null, 2));
      else if (files.length > 1) console.log(`${files.length - failed} uploaded, ${failed} failed`);
      return failed ? 1 : 0;
    }
    case "list":
    case "search": {
      const q = {
        folder: o.folder,
        recursive: o.recursive,
        tags: csv(o.tag),
        anyTags: csv(o["any-tag"]),
        format: o.format,
        kind: o.kind,
        access: o.access,
        q: o.q,
        ocr: o.ocr,
        sort: o.sort,
        order: o.order,
        limit: num(o.limit, "limit"),
        offset: num(o.offset, "offset"),
      };
      const r = await c.list(q);
      out(r, () => {
        for (const img of r.images) console.log(line(img));
        console.log(`${r.count} of ${r.total}`);
      });
      return 0;
    }
    case "prepare": {
      need(2, "prepare <id> <transformation>...");
      const r = await c.prepare(args[0], args.slice(1));
      out(r, () => {
        for (const x of r.results) console.log(`${x.status.padEnd(10)} ${x.transformation}  ${x.error ?? x.url}`);
      });
      return r.results.some((x) => x.status === "failed") ? 1 : 0;
    }
    case "jobs": {
      const r = await c.mediaJobs();
      out(r, () => {
        if (!r.available) return console.log("video / sound: off on this server (no ffmpeg)");
        console.log(`queue: ${r.backend}  waiting ${r.waiting}  active ${r.active}  failed ${r.failed}`);
      });
      return 0;
    }
    case "info": {
      need(1, "info <id>");
      const img = await c.get(args[0]);
      out(img, () => {
        const { placeholder, ...rest } = img;
        console.log(JSON.stringify({ ...rest, placeholder: placeholder ? `${placeholder.slice(0, 40)}…` : undefined }, null, 2));
      });
      return 0;
    }
    case "update": {
      need(1, "update <id> --folder f --tags a,b --access private");
      const img = await c.update(args[0], { folder: o.folder, tags: csv(o.tags), access: o.access });
      out(img, () => console.log(line(img)));
      return 0;
    }
    case "move":
    case "tag": {
      need(1, `${cmd} <id>...`);
      if (cmd === "move" && o.folder === undefined) throw new UsageError("move needs --folder");
      const r = await c.bulk({
        ids: args,
        folder: cmd === "move" ? o.folder : undefined,
        addTags: csv(o.add),
        removeTags: csv(o.remove),
      });
      out(r, () => console.log(`${r.updated} updated${r.missing.length ? `, not found: ${r.missing.join(", ")}` : ""}`));
      return r.missing.length ? 1 : 0;
    }
    case "delete": {
      need(1, "delete <id>... [--permanent]");
      for (const id of args) {
        await c.delete(id, { permanent: o.permanent });
        if (!o.json) console.log(o.permanent ? `deleted ${id} for good` : `${id} moved to the trash (imagepp restore ${id})`);
      }
      return 0;
    }
    case "restore": {
      need(1, "restore <id>");
      const img = await c.restore(args[0]);
      out(img, () => console.log(`restored ${img.id}`));
      return 0;
    }
    case "trash": {
      const r = await c.trash({ limit: num(o.limit, "limit") });
      out(r, () => {
        for (const img of r.images)
          console.log(
            `${line(img)}  deleted ${new Date((img.deletedAt ?? 0) * 1000).toISOString().slice(0, 10)}, gone ${new Date((img.purgeAt ?? 0) * 1000).toISOString().slice(0, 10)}`,
          );
        console.log(`${r.total} in the trash (kept ${r.retentionDays} days)`);
      });
      return 0;
    }
    case "rename": {
      need(2, "rename <id> <new-id>");
      const img = await c.rename(args[0], args[1]);
      out(img, () => console.log(`${args[0]} → ${img.id}`));
      return 0;
    }
    case "versions": {
      need(1, "versions <id>");
      const r = await c.versions(args[0]);
      out(r, () => {
        for (const v of r.versions)
          console.log(
            `v${v.version}${v.current ? " (current)" : ""}  ${v.width}x${v.height} ${v.format} ${kb(v.bytes)}  ${v.url}`,
          );
      });
      return 0;
    }
    case "url": {
      need(1, "url <id> [-t transformation] [--sign] [--expires s]");
      const opts = {
        transformation: o.transformation,
        version: num(o["image-version"], "image-version"),
        expiresIn: num(o.expires, "expires"),
      };
      console.log(o.sign || o.expires ? c.signedUrl(args[0], opts) : c.url(args[0], opts));
      return 0;
    }
    case "initials": {
      need(1, "initials <name> [-t transformation]");
      console.log(c.initialsUrl(args.join(" "), o.transformation));
      return 0;
    }
    case "folders": {
      const r = await c.folders(o.prefix);
      out(r, () => {
        console.log(`(top level)  ${r.topLevelImages}`);
        for (const f of r.folders)
          console.log(
            `${"  ".repeat(f.path.split("/").length - 1)}${f.path.split("/").pop()}/  ${f.images} here, ${f.total} total`,
          );
      });
      return 0;
    }
    case "move-folder": {
      need(2, "move-folder <from> <to>");
      const r = await c.moveFolder(args[0], args[1]);
      out(r, () => console.log(`moved ${r.moved} images: ${r.from} → ${r.to}`));
      return 0;
    }
    case "tags": {
      if (args[0] === "rename") {
        need(3, "tags rename <from> <to>");
        const r = await c.renameTag(args[1], args[2]);
        out(r, () => console.log(`renamed ${r.from} -> ${r.to} on ${r.changed} image(s)`));
        return 0;
      }
      if (args[0] === "delete") {
        need(2, "tags delete <tag>");
        const r = await c.deleteTag(args[1]);
        out(r, () => console.log(`removed ${r.tag} from ${r.changed} image(s)`));
        return 0;
      }
      if (args.length) throw new UsageError("usage: imagepp tags [rename <from> <to> | delete <tag>]");
      const r = await c.tags();
      out(r, () => r.forEach((t) => console.log(`${t.tag.padEnd(24)} ${t.images}`)));
      return 0;
    }
    case "bulk": {
      const query = {};
      if (o.folder !== undefined) query.folder = o.folder;
      if (o.recursive) query.recursive = true;
      if (o.tag) query.tag = csv(o.tag);
      if (o["any-tag"]) query.anyTag = csv(o["any-tag"]);
      if (o.format) query.format = o.format;
      if (o.access) query.access = o.access;
      if (o.status) query.moderation = o.status;
      if (o.q) query.q = o.q;
      if (o.ocr) query.ocr = o.ocr;
      if (!Object.keys(query).length) throw new UsageError("bulk: give at least one filter (--folder, --tag, ...)");
      const body = { query };
      if (o["move-to"] !== undefined) body.folder = o["move-to"];
      if (o.add) body.addTags = csv(o.add);
      if (o.remove) body.removeTags = csv(o.remove);
      if (o["set-access"]) body.access = o["set-access"];
      if (o.delete) body.delete = true;
      if (o["dry-run"]) body.dryRun = true;
      const r = await c.bulk(body);
      out(r, () =>
        console.log(
          r.dryRun
            ? `${r.matched} image(s) match`
            : r.deleted !== undefined
              ? `${r.deleted} moved to the trash`
              : `${r.updated} of ${r.matched} updated`,
        ),
      );
      return 0;
    }
    case "system": {
      const r = await c.system();
      out(r, () => {
        console.log(`imagepp ${r.version} (libvips ${r.libvips}) @ ${c.baseUrl}`);
        console.log(
          `features: ${Object.entries(r.features)
            .filter(([, v]) => v)
            .map(([k]) => k)
            .join(", ")}`,
        );
        console.log(`max upload ${r.limits.maxUploadSize}, max ${r.limits.maxDimension} px, moderation ${r.moderation.mode}`);
      });
      return 0;
    }
    case "stats": {
      const r = await c.stats();
      const mb = (n) => `${(n / 1048576).toFixed(1)} MB`;
      out(r, () => {
        console.log(`images     ${r.images} (${mb(r.bytes)}), ${r.privateImages} private, ${r.folders} folders, ${r.tags} tags`);
        console.log(`moderation ${r.moderation.pending} waiting, ${r.moderation.rejected} rejected`);
        console.log(
          `trash      ${r.trash.images} (${mb(r.trash.bytes)})   old versions ${r.versions.count} (${mb(r.versions.bytes)})`,
        );
        console.log(`formats    ${r.byFormat.map((f) => `${f.format} ${f.images}`).join(", ") || "-"}`);
        console.log(
          `uploads    last 7 days: ${r.uploadsPerDay
            .slice(-7)
            .map((d) => d.count)
            .join(" ")}`,
        );
      });
      return 0;
    }
    case "usage": {
      const r = await c.usage(o.days ? Number(o.days) : 30);
      out(r, () => {
        const t = r.total;
        console.log(
          `${r.from} .. ${r.to}: ${t.apiCalls} API calls, ${t.uploads} uploads, ${t.deliveries} images delivered (${t.renders} rendered, ${t.cacheHits} from cache)`,
        );
        for (const a of r.perActor)
          console.log(`  ${String(a.name).padEnd(24)} api ${a.apiCalls}  uploads ${a.uploads}  delivered ${a.deliveries}`);
      });
      return 0;
    }
    case "events": {
      const types = csv(o.types);
      const ctrl = new AbortController();
      process.once("SIGINT", () => ctrl.abort());
      if (!o.json) console.error("listening for events (Ctrl-C to stop)...");
      for await (const e of c.events({ types, signal: ctrl.signal })) {
        if (o.json) console.log(JSON.stringify(e));
        else
          console.log(
            `${new Date(e.at * 1000).toLocaleTimeString()}  ${e.type.padEnd(22)} ${e.data.id ?? e.data.webhookId ?? ""}`,
          );
      }
      return 0;
    }
    case "ai": {
      const r = await c.ai();
      out(r, () => {
        if (!r.built) console.log("this server was built without the AI features");
        for (const [k, f] of Object.entries(r.features))
          console.log(`${k.padEnd(18)} ${f.available ? "yes" : "no "}${f.onUpload ? "  (on upload)" : ""}${f.auto ? "  (MODERATION=auto)" : ""}`);
        for (const m of r.missing) console.log(`missing: ${m}`);
      });
      return 0;
    }
    case "analyze": {
      need(1, "analyze <id>...");
      const results = [];
      for (const id of args) {
        const r = await c.analyze(id, { tasks: csv(o.tasks), apply: !o["dry-run"] });
        results.push(r);
        if (!o.json) {
          const a = r.analysis;
          console.log(`${id}:`);
          if (a.tags) console.log(`  tags  ${a.tags.map((t) => `${t.tag} ${Math.round(t.score * 100)}%`).join(", ") || "-"}`);
          if (a.text) console.log(`  text  ${a.text.words ? JSON.stringify(a.text.text) : "-"}`);
          if (a.moderation) console.log(`  safety score ${a.moderation.score} -> ${a.moderation.decision}`);
          for (const e of a.errors ?? []) console.log(`  problem: ${e}`);
        }
      }
      if (o.json) console.log(JSON.stringify(results.length === 1 ? results[0] : results, null, 2));
      return 0;
    }
    case "remove-object": {
      need(1, "remove-object <id> --box l,t,w,h | --mask file  (--out file | --save)");
      if (!o.save && !o.out) throw new UsageError("remove-object: --out <file> for a preview, or --save for a new version");
      const boxes = o.box ? boxesOf(o.box) : undefined;
      const r = await c.removeObject(args[0], { boxes, mask: o.mask, save: o.save, ifVersion: num(o["image-version"], "image-version") });
      if (o.save) out(r, () => console.log(`saved as version ${r.version}: ${r.versionUrl}`));
      else {
        await writeFile(o.out, r.bytes);
        if (!o.json) console.log(`wrote ${o.out} (${kb(r.bytes.length)}, ${r.contentType})`);
      }
      return 0;
    }
    case "ai-edit": {
      need(1, "ai-edit <id> --out file [--improve 70] [--remove-background] [--box l,t,w,h] [--mask m.png]");
      if (!o.out) throw new UsageError("ai-edit: --out <file>");
      // the order of the options on the command line is the order of the steps
      const steps = [];
      for (const a of argv) {
        if (a === "--improve" || a.startsWith("--improve=")) steps.push({ improve: Number(o.improve) });
        else if (a === "--remove-background") steps.push({ backgroundRemoval: true });
        else if (a === "--box" || a.startsWith("--box=")) steps.push({ removeObject: { boxes: boxesOf(o.box) } });
        else if (a === "--mask" || a.startsWith("--mask=")) steps.push({ removeObject: { mask: o.mask } });
      }
      if (!steps.length && o.improve) steps.push({ improve: Number(o.improve) });
      if (!steps.length) throw new UsageError("ai-edit: give at least one of --improve, --remove-background, --box, --mask");
      const r = await c.aiEdit(args[0], steps, { maxSide: num(o["max-side"], "max-side") });
      await writeFile(o.out, r.bytes);
      if (!o.json) console.log(`wrote ${o.out} (${kb(r.bytes.length)}, ${r.contentType}, from version ${r.version})`);
      else console.log(JSON.stringify({ file: o.out, bytes: r.bytes.length, contentType: r.contentType, version: r.version }));
      return 0;
    }
    case "validate": {
      need(1, "validate <transformation>");
      const r = await c.validateTransform(args[0]);
      out(r, () => console.log(r.ok ? `ok: ${r.canonical}` : `invalid: ${r.errors.map((e) => e.message).join("; ")}`));
      return r.ok ? 0 : 1;
    }
    case "purge": {
      const r = await c.purgeCache(args[0]);
      out(r, () => console.log(`removed ${r.removed} cached files`));
      return 0;
    }
    case "whoami": {
      const r = await c.me();
      out(r, () =>
        console.log(
          `${r.root ? "root (API_KEY)" : `${r.name} (${r.id})`} @ ${c.baseUrl}  permissions: ${r.permissions.join(", ")}`,
        ),
      );
      return 0;
    }
    case "health": {
      const r = await c.health();
      out(r, () => console.log(JSON.stringify(r, null, 2)));
      return 0;
    }
    case "backup": {
      need(1, "backup <dir>");
      const dir = args[0];
      await mkdir(join(dir, "originals"), { recursive: true });
      const all = [];
      let fetched = 0,
        skipped = 0;
      for await (const img of c.all()) all.push(img);
      await pool(all, Number(o.concurrency ?? 4), async (img) => {
        const ext = img.format === "jpeg" ? "jpg" : img.format;
        const file = join(dir, "originals", `${img.id}.v${img.version}.${ext}`);
        if (
          await access(file).then(
            () => true,
            () => false,
          )
        ) {
          skipped++;
          return;
        }
        // private images need a signature; the original of the exact version
        const u =
          img.access === "private" || (img.moderation && img.moderation.status !== "approved")
            ? c.signedUrl(img.id, { version: img.version, expiresIn: 600 })
            : c.url(img.id, { version: img.version });
        const res = await fetch(u);
        if (!res.ok) throw new ImageppError(`download ${img.id}: HTTP ${res.status}`, res.status);
        await writeFile(file, new Uint8Array(await res.arrayBuffer()));
        fetched++;
      });
      await writeFile(
        join(dir, "metadata.json"),
        JSON.stringify({ server: c.baseUrl, at: new Date().toISOString(), images: all }, null, 2),
      );
      console.log(`backup: ${all.length} images (${fetched} downloaded, ${skipped} already there) → ${dir}`);
      return 0;
    }
    case "moderation": {
      const [sub, ...ids] = args;
      if (sub === "list" || !sub) {
        const r = await c.moderationQueue({
          status: o.status,
          folder: o.folder,
          limit: num(o.limit, "limit"),
          offset: num(o.offset, "offset"),
        });
        out(r, () => {
          for (const img of r.images) console.log(`${line(img)}${img.moderation?.reason ? `  — ${img.moderation.reason}` : ""}`);
          console.log(`${r.total} ${r.status}`);
        });
        return 0;
      }
      if (sub !== "approve" && sub !== "reject") throw new UsageError("usage: imagepp moderation list|approve|reject");
      if (!ids.length) throw new UsageError(`usage: imagepp moderation ${sub} <id>...`);
      if (ids.length === 1) {
        const img = sub === "approve" ? await c.approve(ids[0]) : await c.reject(ids[0], o.reason);
        out(img, () => console.log(`${img.id}: ${img.moderation?.status}`));
        return 0;
      }
      let failed = 0;
      for (let i = 0; i < ids.length; i += 100) {
        const r = await c.moderate(ids.slice(i, i + 100), sub, o.reason);
        failed += r.missing.length;
        out(r, () => {
          for (const id of r.ids) console.log(`${id}: ${r.status}`);
          for (const id of r.missing) console.error(`${id}: not found`);
        });
      }
      return failed ? 1 : 0;
    }
    case "webhooks": {
      const [sub, arg] = args;
      switch (sub ?? "list") {
        case "list": {
          const hooks = await c.webhooks();
          out(hooks, () => {
            for (const h of hooks)
              console.log(
                `${h.id.padEnd(16)} ${h.enabled ? "on " : "off"} ${h.url}  [${h.events.join(", ")}]${h.description ? `  ${h.description}` : ""}`,
              );
            if (!hooks.length) console.log("no webhooks (imagepp webhooks add <url>)");
          });
          return 0;
        }
        case "add": {
          if (!arg) throw new UsageError("usage: imagepp webhooks add <url> [--events a,b] [--description text]");
          const h = await c.saveWebhook({ url: arg, events: csv(o.events) ?? ["*"], description: o.description });
          out(h, () => {
            console.log(`${h.id}  ${h.url}  [${h.events.join(", ")}]`);
            console.log(`secret: ${h.secret}   (shown only now: verifyWebhook(rawBody, header, secret))`);
          });
          return 0;
        }
        case "remove": {
          if (!arg) throw new UsageError("usage: imagepp webhooks remove <id>");
          await c.deleteWebhook(arg);
          if (!o.json) console.log(`removed ${arg}`);
          return 0;
        }
        case "test": {
          if (!arg) throw new UsageError("usage: imagepp webhooks test <id>");
          const r = await c.testWebhook(arg);
          out(r, () => console.log(`ping ${r.eventId} queued (imagepp webhooks deliveries ${arg})`));
          return 0;
        }
        case "deliveries": {
          if (!arg) throw new UsageError("usage: imagepp webhooks deliveries <id>");
          const r = await c.webhookDeliveries(arg, { limit: num(o.limit, "limit"), offset: num(o.offset, "offset") });
          out(r, () => {
            for (const d of r.deliveries)
              console.log(
                `#${String(d.id).padEnd(6)} ${d.type.padEnd(22)} ${d.status.padEnd(9)} ${d.attempts} attempt(s)${d.lastStatus !== undefined ? `, last ${d.lastStatus || "-"}` : ""}${d.lastError ? ` (${d.lastError})` : ""}`,
              );
            console.log(`${r.total} deliveries`);
          });
          return 0;
        }
        case "redeliver": {
          if (!arg) throw new UsageError("usage: imagepp webhooks redeliver <delivery-id>");
          const d = await c.redeliver(Number(arg));
          out(d, () => console.log(`#${d.id} queued again`));
          return 0;
        }
        default:
          throw new UsageError("usage: imagepp webhooks list|add|remove|test|deliveries|redeliver");
      }
    }
    default:
      throw new UsageError(`unknown command "${cmd}" (imagepp --help)`);
  }
}

main(process.argv.slice(2)).then(
  (code) => process.exit(code),
  (e) => {
    if (e instanceof UsageError || e.code === "ERR_PARSE_ARGS_UNKNOWN_OPTION") console.error(`imagepp: ${e.message}`);
    else if (e instanceof ImageppError) console.error(`imagepp: ${e.message}${e.status ? ` (HTTP ${e.status})` : ""}`);
    else console.error(`imagepp: ${e.message ?? e}`);
    process.exit(e instanceof UsageError ? 2 : 1);
  },
);
