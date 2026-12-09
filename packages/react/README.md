# @imagepp/react

[imagepp](https://github.com/Araham7/imagepp) images in React 18+. Plain JavaScript, works with
Vite, Next.js (`"use client"` included) and CRA. Depends on `@imagepp/js`.

```bash
npm install @imagepp/react
```

```jsx
import { ImageppProvider, Image, Avatar } from "@imagepp/react";

export default function App({ user, post }) {
  return (
    <ImageppProvider baseUrl="https://img.example.com">
      {/* face-centred circle; initials ("AL", colour from the name) when there's no photo or it fails */}
      <Avatar id={user.avatarId} name={user.name} size={48} border={{ width: 2, color: "ff8800" }} />

      {/* responsive: widths in the srcset, blurred placeholder until loaded */}
      <Image id={post.imageId} width={800} height={450} widths={[400, 800, 1200]}
             sizes="(max-width: 800px) 100vw, 800px" placeholder={post.placeholder} alt={post.title} />

      {/* fixed size: 1x / 2x / 3x */}
      <Image id={post.imageId} width={120} height={120} crop="thumb" gravity="face" radius="max" />
    </ImageppProvider>
  );
}
```

Every image gets `f_auto` (AVIF / WebP when the browser supports them), `loading="lazy"` and
`decoding="async"` (override with props). Other props (`alt`, `className`, `style`, `onClick`, …) go
to the `<img>`. Note: `id` is the **imagepp image id**, not an HTML id.

`<Image>` props: `id`, `width`, `height`, `crop`, `gravity`, `radius`, `transformation` (more options),
`format`, `quality`, `widths` (+ `sizes`), `dprs`, `version`, `placeholder`, `baseUrl`.
`<Avatar>` props: `id`, `name`, `size` (48), `round` (true or a radius), `gravity` ("face"),
`border`, `placeholder`, `baseUrl`. Hook: `useImageppUrl()`. MIT.
