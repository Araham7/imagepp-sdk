"use client";
// Every next/image in this app asks imagepp for its pictures: one URL per width, made by the server.
import { imageppLoader } from "@imagepp/js/next";

export default imageppLoader({
  baseUrl: process.env.NEXT_PUBLIC_IMAGEPP_URL || "http://localhost:4000",
  // behind a CDN that can't split its cache by the Accept header, use format: "webp"
});
