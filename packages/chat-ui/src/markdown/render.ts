import type { Files, Library, RenderOptions, RenderResult } from "@arto-app/markdown/wasm";

/**
 * How Markdown an agent wrote is rendered. Every choice that would let it
 * restyle the Chat, run script or reach the network defaults to the safe one.
 */
export interface MarkdownPolicy {
  /** Raw HTML in the Markdown: shown as written, filtered of what restyles or scripts, or drawn. */
  rawHtml: "escape" | "filter" | "allow";
  /** Images from another host: left out (their alt text stays), or loaded. */
  remoteImages: "block" | "load";
  /** Images on the host's disk: left out, served by the host at a URL, or inlined as data. */
  localImages: "block" | "defer" | "inline";
  /** Colours in code blocks: none, the common languages, or every language highlight.js has. */
  highlight: "off" | "common" | "all";
  /** `$…$` read as formulas. Off by default: agents write `$` for shells. */
  math: boolean;
  /** Mermaid fences drawn as diagrams. */
  mermaid: boolean;
  /** `html-embed` fences drawn as figures in a sandboxed frame. */
  htmlEmbed: boolean;
}

export const SAFE_MARKDOWN: Readonly<MarkdownPolicy> = Object.freeze({
  rawHtml: "escape",
  remoteImages: "block",
  localImages: "block",
  highlight: "common",
  math: false,
  mermaid: true,
  htmlEmbed: false,
});

/** What only the host can give the renderer: where relative paths start, and its files. */
export interface MarkdownHost {
  /** The file relative links and images resolve against, as if the Markdown were in it. */
  basePath: string;
  /** The files local images are read from; without them, no local file exists. */
  files?: Files | null;
  /** Where the host serves the local images a `defer` policy leaves to it. */
  deferredImageBaseUrl?: string | null;
}

/** The two entry points of arto-markdown's WebAssembly build the Chat uses. */
export interface ArtoRenderer {
  render(
    markdown: string,
    basePath: string,
    options?: RenderOptions | null,
    files?: Files | null,
  ): RenderResult;
  renderDetached(
    markdown: string,
    basePath: string,
    options?: RenderOptions | null,
    files?: Files | null,
  ): RenderResult;
}

export interface Rendered {
  html: string;
  /** The frontend bundles the HTML needs under the policy, in the order to load them. */
  libraries: Library[];
}

/** The arto-markdown call `policy` makes: which entry point, its options and the files it sees. */
export function callFor(
  policy: MarkdownPolicy,
  host: MarkdownHost,
): { detached: boolean; options: RenderOptions; files: Files | null } {
  const files = policy.localImages === "block" ? null : (host.files ?? null);
  const deferred =
    policy.localImages === "defer" && host.deferredImageBaseUrl ? host.deferredImageBaseUrl : null;
  return {
    detached: policy.remoteImages === "block",
    options: {
      rawHtml: policy.rawHtml,
      math: policy.math,
      htmlEmbed: policy.htmlEmbed,
      ...(deferred ? { deferredImageBaseUrl: deferred } : {}),
    },
    files,
  };
}

/** `markdown` rendered under `policy`. */
export function renderMarkdown(
  arto: ArtoRenderer,
  markdown: string,
  policy: MarkdownPolicy,
  host: MarkdownHost,
): Rendered {
  const call = callFor(policy, host);
  const result = (call.detached ? arto.renderDetached : arto.render)(
    markdown,
    host.basePath,
    call.options,
    call.files,
  );
  const allowed = (src: string) =>
    src.startsWith("data:") ||
    (call.options.deferredImageBaseUrl !== undefined &&
      src.startsWith(call.options.deferredImageBaseUrl)) ||
    (policy.remoteImages === "load" && /^https?:\/\//i.test(src));
  return {
    html: withoutImages(result.html, (src) => !allowed(src)),
    libraries: librariesFor(result.libraries, policy),
  };
}

/** The bundles `needed` that `policy` lets load. */
export function librariesFor(needed: readonly Library[], policy: MarkdownPolicy): Library[] {
  const out: Library[] = [];
  for (const library of needed) {
    if (library === "mermaid" && policy.mermaid) out.push(library);
    if (library === "math" && policy.math) out.push(library);
  }
  if (policy.highlight !== "off") out.push(policy.highlight === "all" ? "hljs-all" : "hljs-common");
  return out;
}

/**
 * `html` with every image whose source `drop` picks replaced by its alt text.
 * A relative source would be fetched from wherever the Chat is served.
 */
export function withoutImages(html: string, drop: (src: string) => boolean): string {
  return html.replace(/<img\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi, (tag) => {
    const src = attribute(tag, "src") ?? "";
    if (!drop(src)) return tag;
    const alt = (attribute(tag, "alt") ?? "").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
    return alt ? `<span class="image-left-out" title="Image not loaded">${alt}</span>` : "";
  });
}

function attribute(tag: string, name: string): string | null {
  const match = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(tag);
  if (!match) return null;
  return match[1] ?? match[2] ?? match[3] ?? null;
}

/** `text` as a fenced code block of `language`, whatever backticks it holds. */
export function fenced(language: string, text: string): string {
  const longest = Math.max(0, ...(text.match(/`+/g) ?? []).map((run) => run.length));
  const fence = "`".repeat(Math.max(3, longest + 1));
  const body = text.endsWith("\n") ? text.slice(0, -1) : text;
  return `${fence}${language}\n${body}\n${fence}\n`;
}
