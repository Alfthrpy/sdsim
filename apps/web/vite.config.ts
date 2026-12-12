import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Static build for any static host (Cloudflare Pages: output apps/web/dist). Hash routes, so no rewrites needed.
export default defineConfig({
  base: "./",
  plugins: [react()],
  worker: { format: "es" },
  build: { target: "es2022", sourcemap: false, chunkSizeWarningLimit: 900 },
  server: { port: 5175, strictPort: true, host: true },
  preview: { port: 5175, strictPort: true, host: true },
});
