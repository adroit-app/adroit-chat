import { defineConfig } from "vite";

// The Chat's page as the `adroit-chat` crate embeds it: relative paths, so it
// is served from the plugin's own scheme.
export default defineConfig({
  root: import.meta.dirname,
  base: "./",
  build: { outDir: "dist", emptyOutDir: true, target: "es2022" },
});
