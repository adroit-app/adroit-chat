import { resolve } from "node:path";
import { defineConfig } from "vite";

// The window's pages: the Chat's, the start form a window opens on when no
// session was named, the Preferences page, and the window an image opens
// in. Relative paths, so they are served from the app's own scheme.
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
        start: resolve(import.meta.dirname, "start.html"),
        preferences: resolve(import.meta.dirname, "preferences.html"),
        viewer: resolve(import.meta.dirname, "viewer.html"),
      },
    },
  },
});
