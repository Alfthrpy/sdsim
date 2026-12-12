import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// `base: "./"` keeps every asset path relative, so the same build works at a GitHub Pages sub-path
// (https://<owner>.github.io/sdsim/) and from any other static host.
export default defineConfig({
  base: "./",
  plugins: [react()],
  worker: { format: "es" },
  server: { port: 5175, strictPort: true, host: true },
  preview: { port: 5175, strictPort: true, host: true },
});
