import { defineConfig } from "vite";

// JSX without a plugin; /api goes to server.js while developing (npm run dev)
export default defineConfig({
  esbuild: { jsx: "automatic" },
  server: { port: 5173, proxy: { "/api": `http://127.0.0.1:${process.env.PORT ?? 5199}` } },
});
