import { resolve } from "node:path";
import { defineConfig } from "vite";

// The pages the `adroit-chat` crate embeds: the Chat's, the window's
// Preferences, and the window an image opens in. Relative paths, so they are
// served from the plugin's own scheme.
export default defineConfig({
  root: import.meta.dirname,
  base: "./",
  build: {
    outDir: "dist",
    emptyOutDir: true,
    target: "es2022",
    rollupOptions: {
      input: {
        index: resolve(import.meta.dirname, "index.html"),
        preferences: resolve(import.meta.dirname, "preferences.html"),
        viewer: resolve(import.meta.dirname, "viewer.html"),
      },
    },
  },
});
