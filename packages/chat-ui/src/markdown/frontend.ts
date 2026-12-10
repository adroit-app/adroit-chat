import embedStyles from "@arto-app/markdown/bundles/embed.css?inline";
import { addCopyButtons } from "@arto-app/markdown/code-copy";
import { renderHtmlEmbeds } from "@arto-app/markdown/html-embed-renderer";
import {
  provideHljs,
  provideHtml2Canvas,
  provideKatex,
  provideMermaid,
} from "@arto-app/markdown/libraries";
import { renderMath } from "@arto-app/markdown/math-renderer";
import { renderDiagrams } from "@arto-app/markdown/mermaid-renderer";
import { applyPictureTheme } from "@arto-app/markdown/picture-theme";
import { highlightCodeBlocks } from "@arto-app/markdown/syntax-highlighter";
import * as wasm from "@arto-app/markdown/wasm";
import wasmData from "@arto-app/markdown/wasm/arto_markdown_wasm_bg.wasm?url&inline";
import hljsAll from "@arto-app/markdown/bundles/page-hljs-all.iife.js?url";
import hljsCommon from "@arto-app/markdown/bundles/page-hljs-common.iife.js?url";
import math from "@arto-app/markdown/bundles/page-math.iife.js?url";
import mermaid from "@arto-app/markdown/bundles/page-mermaid.iife.js?url";
import type { Library } from "@arto-app/markdown/wasm";
import {
  type MarkdownHost,
  type MarkdownPolicy,
  type MarkdownRendering,
  type Rendered,
  renderMarkdown,
} from "./render.ts";

let ready = false;

/**
 * The renderer, started from the WebAssembly the bundle carries, so it runs
 * where nothing can be fetched: a page opened from disk, or a webview.
 */
function arto(): typeof wasm {
  if (!ready) {
    const base64 = wasmData.slice(wasmData.indexOf(",") + 1);
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    wasm.initSync({ module: bytes });
    ready = true;
  }
  return wasm;
}

export function render(
  markdown: string,
  policy: MarkdownPolicy,
  host: MarkdownHost,
  rendering: MarkdownRendering = {},
): Rendered {
  const rendered = renderMarkdown(arto(), markdown, policy, host, rendering);
  // A diagram is drawn by whichever Chat loaded the library first; one whose
  // policy leaves diagrams out keeps the fence as code.
  return policy.mermaid
    ? rendered
    : { ...rendered, html: rendered.html.replaceAll("preprocessed-mermaid", "mermaid-source") };
}

let sheet: CSSStyleSheet | null = null;

/** Arto's stylesheet, one sheet for every Chat on the page. */
export function markdownSheet(): CSSStyleSheet {
  if (!sheet) {
    sheet = new CSSStyleSheet();
    sheet.replaceSync(embedStyles);
  }
  return sheet;
}

const BUNDLES: Record<Library, string> = {
  mermaid,
  math,
  "hljs-all": hljsAll,
  "hljs-common": hljsCommon,
};

const loading = new Map<Library, Promise<void>>();

/** Loads the bundle of `library`, which hands what it carries to the renderers. */
function load(library: Library): Promise<void> {
  let known = loading.get(library);
  if (!known) {
    // The bundles find the renderers through the global the page runtime publishes.
    window.ArtoRenderer ??= { provideMermaid, provideKatex, provideHtml2Canvas, provideHljs };
    known = new Promise<void>((resolve, reject) => {
      // A classic script, as the bundles are written to be: imported as a
      // module, a bundler may wrap what they do on load in code nothing runs.
      const script = document.createElement("script");
      script.src = BUNDLES[library];
      script.onload = () => resolve();
      script.onerror = () => reject(new Error(`could not load ${library}`));
      document.head.append(script);
    });
    loading.set(library, known);
  }
  return known;
}

/**
 * Draws what the rendered HTML in `viewer` leaves to script — code colours,
 * diagrams, formulas, embeds and copy buttons — once the libraries the
 * policy allows have loaded.
 */
/** The latest draw of each viewer, by count. */
const drawing = new WeakMap<HTMLElement, number>();

export async function draw(
  viewer: HTMLElement,
  libraries: readonly Library[],
  theme: "light" | "dark",
  highlight: boolean,
): Promise<void> {
  viewer.setAttribute("data-theme", theme);
  applyPictureTheme(viewer, theme);
  if (!highlight) {
    for (const code of viewer.querySelectorAll<HTMLElement>("pre code")) {
      code.dataset.highlighted = "yes";
    }
  }
  const turn = (drawing.get(viewer) ?? 0) + 1;
  drawing.set(viewer, turn);
  // A library that does not load leaves its blocks as written; the rest is still drawn.
  await Promise.allSettled(libraries.map(load));
  // Only the latest draw goes on: an earlier one, waiting on fewer libraries,
  // would give a diagram its copy button first, and a block holding an icon
  // counts as drawn.
  if (!viewer.isConnected || drawing.get(viewer) !== turn) return;
  renderMath(viewer);
  highlightCodeBlocks(viewer);
  void renderDiagrams(viewer);
  renderHtmlEmbeds(viewer, () => theme);
  // Last, as arto-markdown does: a diagram counts a block holding an icon as drawn already.
  addCopyButtons(viewer);
}
