# next/image with imagepp

A Next.js (App Router) page whose `<Image>`s are made by an imagepp server, through the loader in
`@imagepp/js/next`. Next asks for one URL per width; imagepp resizes, picks AVIF / WebP and caches.

```bash
cd examples/nextjs
npm install
NEXT_PUBLIC_IMAGEPP_URL=http://localhost:4000 NEXT_PUBLIC_IMAGEPP_ID=<an image id> npm run dev
```

The two files that matter:

- `next.config.mjs`: `images: { loader: "custom", loaderFile: "./imagepp-loader.js" }`
- `imagepp-loader.js`: `export default imageppLoader({ baseUrl: process.env.NEXT_PUBLIC_IMAGEPP_URL })`

Then `src` is an image id (or `v3/<id>`, `<transformation>/<id>`, `@mapping/<path>`, `initials:<name>`,
or a full imagepp URL). See `@imagepp/js`'s README, "Next.js".
