import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const SITE = "http://localhost:8787";

/** Builds the phone app's pages. */
export default defineConfig({
  root: "src/app",
  base: "./",
  plugins: [react()],
  build: { outDir: "../../dist-app", emptyOutDir: true, target: "safari16" },
  // While working on it, `npm run demo` answers as the website.
  server: { proxy: { "/api": { target: SITE, changeOrigin: true, headers: { origin: SITE } } } },
});
