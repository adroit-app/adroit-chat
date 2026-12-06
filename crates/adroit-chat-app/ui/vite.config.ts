import { resolve } from "node:path";
import { defineConfig } from "vite";

// The app's own pages: the start form a window opens on when no session was
// named. Relative paths, so they are served from the app's own scheme.
export default defineConfig({
  root: import.meta.dirname,
  base: "./",
  build: {
    outDir: "dist",
    emptyOutDir: true,
    target: "es2022",
    rollupOptions: {
      input: { start: resolve(import.meta.dirname, "start.html") },
    },
  },
});
