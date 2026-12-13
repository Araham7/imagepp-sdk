# Upload widget example

`@imagepp/react`'s `<UploadWidget>` and `<AvatarUploader>` on one page, with a tiny Node server that
signs uploads with `@imagepp/node` (`signUploadHandler`). The browser uploads straight to imagepp;
the app secret never leaves the server.

```bash
# 1. an imagepp server with MASTER_SECRET set, and an app key for this example:
curl -H "Authorization: Bearer $API_KEY" -H 'Content-Type: application/json' \
     -d '{"name":"upload-example","permissions":["upload","read"]}' http://localhost:4000/api/v1/apps
#    -> "connectionString": "imagepp://ak_...:<secret>@localhost:4000"

# 2. from the repository root
npm install

# 3. build the page and start the example server
cd examples/upload-widget
npm run build
IMAGEPP_URL="imagepp://ak_...:<secret>@localhost:4000" npm start   # http://127.0.0.1:5199
```

While changing the page: run `npm start` in one terminal and `npm run dev` (Vite, http://localhost:5173,
`/api` proxied to the server) in another.

The page and imagepp are on different origins, like in production: imagepp's `CLIENT_URL` must allow
the page (default `*`). Set the widget's `maxBytes` to the server's `MAX_UPLOAD_SIZE` (5 MB by default):
bigger uploads are cut off by the server before it can answer, and the browser only sees a network error.

What to try: drop several photos, crop them (drag, corners, wheel / pinch, + −, arrow keys, R to turn),
open the Edit tab (pen, arrow, text, blur or pixelate a face, remove a part, undo / redo), paste a
screenshot with Ctrl+V, cancel and retry uploads, change the profile photo, switch to Hindi.

`e2e.mjs` checks all of this in Chromium (desktop and phone size) and then looks at the pixels that
arrived on the imagepp server.
