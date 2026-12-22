/* The example's backend: signs uploads (the app secret stays here) and serves the built page.

     IMAGEPP_URL="imagepp://ak_...:<secret>@img.example.com?secure=true" npm start

   In a real app, check who the user is in `authorize` and choose folder / id per user in `upload`. */
import http from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { Imagepp, signUploadHandler } from "@imagepp/node";

const imagepp = new Imagepp(); // IMAGEPP_URL
const port = Number(process.env.PORT ?? 5199);
const dist = new URL("./dist/", import.meta.url).pathname;

const sign = signUploadHandler(imagepp, {
  authorize: () => true, // demo: everybody. Real app: return Boolean(req.user)
  maxBytes: 5 * 1024 * 1024,
  upload: (req) => {
    const kind = new URL(req.url, "http://x").searchParams.get("kind");
    if (kind === "avatar") return { folder: "examples/avatars", tags: ["avatar"] };
    if (kind === "quick") return { folder: "examples/quick" };
    if (kind === "files") return { folder: "examples/files" };
    return { folder: "examples/gallery", tags: ["gallery"] };
  },
  // <ImageEditor>: who may save a new version of which image. Real app: is it this user's photo?
  replace: async (req, { id }) => {
    try {
      return (await imagepp.get(id)).folder.startsWith("examples/");
    } catch {
      return false;
    }
  },
});

const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml" };

http
  .createServer(async (req, res) => {
    const path = new URL(req.url, "http://x").pathname;
    if (path === "/api/sign") return sign(req, res);
    if (path === "/api/config") {
      res.setHeader("Content-Type", "application/json");
      return res.end(JSON.stringify({ baseUrl: imagepp.config.baseUrl }));
    }
    const file = normalize(join(dist, path === "/" ? "index.html" : path));
    if (!file.startsWith(dist)) return res.writeHead(403).end();
    try {
      const body = await readFile(file);
      res.writeHead(200, { "Content-Type": types[extname(file)] ?? "application/octet-stream" }).end(body);
    } catch {
      res.writeHead(404).end("Not found (run npm run build first)");
    }
  })
  .listen(port, "127.0.0.1", () => console.log(`example on http://127.0.0.1:${port}  (imagepp: ${imagepp.config.baseUrl})`));
