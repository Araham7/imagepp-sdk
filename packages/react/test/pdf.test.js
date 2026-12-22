import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ImageppProvider, PdfPreview, pdfPageTransformation } from "../src/index.js";

const B = "https://img.example.com";
const render = (el) => renderToStaticMarkup(h(ImageppProvider, { baseUrl: B }, el));

test("pdfPageTransformation", () => {
  assert.equal(pdfPageTransformation(3, 720), "w_720,c_scale,pg_3,f_auto");
  assert.equal(pdfPageTransformation(1, 72, { dpr: 2, format: "webp" }), "w_72,c_scale,dpr_2.0,pg_1,f_webp");
});

test("<PdfPreview> pages, thumbnails, buttons, initial page", () => {
  const html = render(h(PdfPreview, { id: "doc1", pages: 4, width: 600, initialPage: 2, title: "Invoice" }));
  assert.match(html, new RegExp(`src="${B}/img/w_600,c_scale,pg_2,f_auto/doc1"`));
  assert.match(html, /alt="Invoice, page 2 of 4"/);
  assert.equal((html.match(/data-page="/g) ?? []).length, 4);
  assert.match(html, /data-page="2" aria-label="Page 2" aria-current="page"/);
  assert.match(html, /w_72,c_scale,dpr_2.0,pg_4,f_auto\/doc1/);
  assert.match(html, /2 \/ 4/);
  assert.doesNotMatch(html, /aria-label="Previous page" disabled/);
});

test("<PdfPreview> one page: no strip, no buttons; page clamped; custom url", () => {
  const one = render(h(PdfPreview, { id: "d", pages: 1 }));
  assert.doesNotMatch(one, /data-page=/);
  assert.doesNotMatch(one, /Next page/);
  const signed = renderToStaticMarkup(
    h(PdfPreview, { id: "d", pages: 3, page: 9, url: (id, t) => `https://cdn.test/s--x--/${t}/${id}` }),
  );
  assert.match(signed, /src="https:\/\/cdn.test\/s--x--\/w_720,c_scale,pg_3,f_auto\/d"/);
  assert.match(signed, /aria-label="Next page" disabled/);
  assert.throws(() => renderToStaticMarkup(h(PdfPreview, { id: "d" })), /ImageppProvider/);
});

test("<ImageEditor> needs a sign route and a server; exported", async () => {
  const { ImageEditor } = await import("../src/index.js");
  assert.throws(() => renderToStaticMarkup(h(ImageEditor, { id: "a" })), /ImageppProvider|baseUrl|src/);
  assert.throws(() => render(h(ImageEditor, { id: "a" })), /signUrl or getSignature/);
  const html = render(h(ImageEditor, { id: "a", version: 3, signUrl: "/sign" }));
  assert.match(html, /class="ipp-root"/);
  assert.match(html, /Opening the image/);
});
