import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ImageppProvider, Image, Avatar } from "../src/index.js";

const B = "https://img.example.com";
const render = (el) => renderToStaticMarkup(h(ImageppProvider, { baseUrl: B }, el));
const attr = (html, name) => (html.match(new RegExp(`${name}="([^"]*)"`)) ?? [])[1];

test("<Image> fixed size: f_auto, fill, 1x/2x/3x, lazy", () => {
  const html = render(h(Image, { id: "abc", width: 96, height: 96, alt: "me" }));
  assert.equal(attr(html, "src"), `${B}/img/w_96,h_96,c_fill,f_auto/abc`);
  assert.equal(
    attr(html, "srcSet") ?? attr(html, "srcset"),
    `${B}/img/w_96,h_96,c_fill,f_auto/abc 1x, ${B}/img/w_96,h_96,c_fill,dpr_2.0,f_auto/abc 2x, ${B}/img/w_96,h_96,c_fill,dpr_3.0,f_auto/abc 3x`,
  );
  assert.equal(attr(html, "loading"), "lazy");
  assert.equal(attr(html, "alt"), "me");
});

test("<Image> responsive widths + placeholder + version", () => {
  const html = render(
    h(Image, {
      id: "abc",
      width: 600,
      height: 300,
      widths: [300, 600],
      sizes: "100vw",
      placeholder: "data:image/webp;base64,AAA",
      version: 2,
      gravity: "face",
    }),
  );
  assert.equal(attr(html, "src"), `${B}/img/v2/w_600,h_300,c_fill,g_face,f_auto/abc`);
  assert.match(attr(html, "srcSet") ?? attr(html, "srcset"), /w_300,h_150,c_fill,g_face,f_auto\/abc 300w, .*w_600,h_300.* 600w/);
  assert.match(attr(html, "style"), /background-image:url\(&quot;data:image\/webp;base64,AAA&quot;\)/);
  assert.equal(attr(html, "sizes"), "100vw");
});

test("<Avatar>: face crop circle, or initials without an id", () => {
  const withId = render(h(Avatar, { id: "abc", name: "Ada Lovelace", size: 48 }));
  assert.equal(attr(withId, "src"), `${B}/img/w_48,h_48,c_thumb,g_face,r_max,f_auto/abc`);
  assert.equal(attr(withId, "alt"), "Ada Lovelace");
  const noId = render(h(Avatar, { id: null, name: "Ada Lovelace", size: 40, border: { width: 2, color: "ff8800" } }));
  assert.equal(attr(noId, "src"), `${B}/img/w_40,h_40,r_max,bo_2_ff8800,f_auto/initials:Ada%20Lovelace`);
  assert.match(attr(noId, "srcSet") ?? attr(noId, "srcset"), /dpr_2\.0,f_auto\/initials:Ada%20Lovelace 2x/);
  const square = render(h(Avatar, { id: "abc", name: "x", round: 8 }));
  assert.match(attr(square, "src"), /r_8/);
});

test("without a provider or baseUrl it says what to do", () => {
  assert.throws(() => renderToStaticMarkup(h(Image, { id: "abc" })), /ImageppProvider/);
  assert.match(renderToStaticMarkup(h(Image, { id: "abc", baseUrl: B })), /src="https:\/\/img\.example\.com\/img\/f_auto\/abc"/);
});

// ------------------------------------------------------------------ upload widget (server render)
import { UploadWidget, AvatarUploader } from "../src/index.js";

test("<UploadWidget> renders an accessible drop zone, file + camera inputs", () => {
  const html = render(h(UploadWidget, { signUrl: "/api/sign", maxBytes: "5mb", crop: true }));
  assert.match(html, /class="ipp-root ipp-widget"/);
  assert.match(html, /role="button" tabindex="0" aria-label="Upload photos: press Enter to choose files, or drop them here"/);
  assert.match(html, /JPEG, PNG, WebP, up to 5 MB/);
  assert.match(html, /<input type="file" accept="image\/jpeg,image\/png,image\/webp" multiple="" hidden=""/);
  assert.match(html, /capture="environment"/);
  assert.match(html, /aria-live="polite"/);
  assert.doesNotMatch(html, /ipp-modal/, "no cropper until a photo is chosen");
});

test("<UploadWidget> labels can be changed (Hindi), camera and multiple can be turned off", () => {
  const html = render(
    h(UploadWidget, {
      preset: "public-uploads",
      multiple: false,
      camera: false,
      accept: ["image/png"],
      labels: { drop: "फ़ोटो यहाँ छोड़ें", browseOne: "फ़ोटो चुनें" },
    }),
  );
  assert.match(html, /फ़ोटो यहाँ छोड़ें/);
  assert.match(html, /फ़ोटो चुनें/);
  assert.doesNotMatch(html, /capture=/);
  assert.doesNotMatch(html, /multiple=""/);
  assert.match(html, /accept="image\/png"/);
});

test("<AvatarUploader> shows the current avatar (or initials) and a change button", () => {
  const withPhoto = render(h(AvatarUploader, { id: "abc", name: "Ada Lovelace", size: 80, signUrl: "/api/sign" }));
  assert.match(withPhoto, /src="https:\/\/img\.example\.com\/img\/w_80,h_80,c_thumb,g_face,r_max,f_auto\/abc"/);
  assert.match(withPhoto, />Change photo</);
  const none = render(h(AvatarUploader, { name: "Ada Lovelace", signUrl: "/api/sign" }));
  assert.match(none, /initials:Ada%20Lovelace/);
  assert.match(none, />Upload photo</);
});

test("upload settings are checked early", () => {
  assert.throws(() => render(h(UploadWidget, {})), /getSignature, signUrl or preset/);
});
