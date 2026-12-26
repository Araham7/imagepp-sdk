/**
 * @imagepp/js — build imagepp image URLs (browser + Node, no dependencies, no secrets).
 *
 *   import { createImagepp } from "@imagepp/js";
 *   const img = createImagepp({ baseUrl: "https://img.example.com" });
 *   img.url("q3ZtV0b-8kLx_2Pa", { transformation: { width: 96, height: 96, crop: "thumb", gravity: "face", radius: "max", format: "auto" } });
 *   img.initials("Ada Lovelace", { width: 64, radius: "max" });
 */
export * from "./transform.js";
export * from "./url.js";
export * from "./sprite.js";
export * from "./tracks.js";
export * from "./next.js";

/** @typedef {import("./types.js").ImageRecord} ImageRecord */
/** @typedef {import("./types.js").ImageList} ImageList */
/** @typedef {import("./transform.js").TransformOptions} TransformOptions */
/** @typedef {import("./url.js").UrlOptions} UrlOptions */
