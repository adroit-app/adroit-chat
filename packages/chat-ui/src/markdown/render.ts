import loader from "@tabler/icons/outline/loader-2.svg?raw";
import { openFence } from "./fence.ts";
import { base64Utf8 } from "./picture.ts";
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
  /** `svg` fences drawn as images of their markup, never put in the page as markup. */
  svg: boolean;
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
  svg: true,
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

/**
 * Whether `a` and `b` hold the same value in every field: a policy or a host
 * built afresh for each draw is new only when one of its fields is.
 */
export function sameFields<T extends object>(
  a: T | null | undefined,
  b: T | null | undefined,
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  const keys = Object.keys(a) as (keyof T)[];
  return keys.length === Object.keys(b).length && keys.every((key) => Object.is(a[key], b[key]));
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

/** How one piece of Markdown is drawn, whoever's policy it is under. */
export interface MarkdownRendering {
  /** It is still being written. */
  streaming?: boolean;
  /** A single newline breaks the line, as in what a user wrote, instead of joining it to the one before. */
  lineBreaks?: boolean;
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
  const deferred =
    policy.localImages === "defer" && host.deferredImageBaseUrl ? host.deferredImageBaseUrl : null;
  const files =
    policy.localImages === "block" ? null : (host.files ?? (deferred ? EVERY_FILE : null));
  return {
    detached: policy.remoteImages === "block",
    options: {
      rawHtml: policy.rawHtml,
      math: policy.math,
      htmlEmbed: policy.htmlEmbed,
      // Off, whatever the policy: agents write paths, flags and quotes, and a
      // path whose double dash became one character is not found on disk.
      smartPunctuation: false,
      ...(deferred ? { deferredImageBaseUrl: deferred } : {}),
    },
    files,
  };
}

/**
 * `markdown` rendered under `policy`. While it is `streaming`, a fenced
 * block whose closing fence has not arrived is left undrawn. With
 * `lineBreaks`, every newline in its text breaks the line.
 */
export function renderMarkdown(
  arto: ArtoRenderer,
  markdown: string,
  policy: MarkdownPolicy,
  host: MarkdownHost,
  { streaming = false, lineBreaks = false }: MarkdownRendering = {},
): Rendered {
  const call = callFor(policy, host);
  const base = call.options.deferredImageBaseUrl;
  const run = (fn: ArtoRenderer["render"]) => {
    const result = fn(markdown, host.basePath, call.options, call.files);
    const served = new Map(result.images.map((image) => [image.id, image.path]));
    return { ...result, html: base ? servedByPath(result.html, base, served) : result.html };
  };
  const result = call.detached
    ? webImagesNamed(run(arto.renderDetached), run(arto.render))
    : run(arto.render);
  const broken = lineBreaks ? withLineBreaks(result.html) : result.html;
  const html = streaming && openFence(markdown) ? withBlockInProgress(broken, policy) : broken;
  const leftOut = (src: string): LeftOut | null => {
    if (src.startsWith("data:") || (base && src.startsWith(`${base}/`))) return null;
    if (/^https?:\/\//i.test(src)) return policy.remoteImages === "load" ? null : "remote";
    return "local";
  };
  return {
    html: withoutImages(policy.svg ? withSvgImages(html) : html, leftOut),
    libraries: librariesFor(result.libraries, policy),
  };
}

/** What stands for a diagram while its source is still being written. */
const DIAGRAM_IN_PROGRESS = `<div class="diagram-drawing" role="status"><span class="icon" style="--icon:calc(16 * var(--px))" aria-hidden="true">${loader}</span><span class="label">Drawing diagram…</span></div>`;

/**
 * `html` with its last block, the fenced one still being written, left to
 * be drawn once it is complete: a diagram as a placeholder, anything else as
 * plain code no library colours or typesets. Left as it is when the last
 * block is not a fenced one.
 */
function withBlockInProgress(html: string, policy: MarkdownPolicy): string {
  const start = Math.max(html.lastIndexOf("<pre>"), html.lastIndexOf("<pre "));
  const end = html.indexOf("</pre>", start) + "</pre>".length;
  if (
    start < 0 ||
    end < start ||
    !/^(?:\s*<\/(?:li|ul|ol|blockquote)>)*\s*$/.test(html.slice(end))
  ) {
    return html;
  }
  const block = html.slice(start, end);
  const open = /^<pre[^>]*>/.exec(block)?.[0] ?? "";
  let drawn: string;
  if (open.includes("preprocessed-mermaid") && policy.mermaid) {
    drawn = DIAGRAM_IN_PROGRESS;
  } else if (open.includes("preprocessed-")) {
    drawn = `<pre><code data-highlighted="yes">${block.slice(open.length, -"</pre>".length)}</code></pre>`;
  } else {
    drawn = block.replace(/^(<pre[^>]*><code\b[^>]*)>/, '$1 data-highlighted="yes">');
  }
  return html.slice(0, start) + drawn + html.slice(end);
}

/**
 * The detached rendering, or the loaded one when it differs only in the web
 * images the detached one dropped to their alt text, so that each can say
 * why it is left out. Neither is fetched: the loaded one is a string here,
 * and every web image in it is drawn as its alt text before it reaches the
 * page. Anything else that differs keeps the detached rendering.
 */
function webImagesNamed<T extends { html: string }>(detached: T, loaded: T): T {
  // Only the loaded rendering marks where each block came from.
  const html = loaded.html.replace(/ data-source-range="[^"]*"/g, "");
  const asAlt = html.replace(/<img\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi, (tag) =>
    /^https?:\/\//i.test(attribute(tag, "src") ?? "") ? (attribute(tag, "alt") ?? "") : tag,
  );
  return asAlt === detached.html ? { ...loaded, html } : detached;
}

/**
 * Files as a host that serves them sees them: every path names one. Whether
 * it exists is the host's to answer when the image is asked for.
 */
const EVERY_FILE: Files = { stat: (path) => ({ path, len: 1 }), read: () => null };

/** Why an image is left out: the policy blocks local images, or web images. */
export type LeftOut = "local" | "remote";

const LEFT_OUT: Record<LeftOut, string> = {
  local: "Local images are not shown: allow local images in the Markdown settings to show it",
  remote:
    "Web images are not loaded, as loading one tells its server you read it: allow web images in the Markdown settings to load it",
};

/**
 * `html` with each image arto deferred, written as `base/<id>` and an
 * extension, asked for at `base/<its absolute path>` instead, so a host
 * serves it from the path without keeping each rendering's ids.
 */
/** A path as arto lists it, still escaped as the Markdown's URL was, as the file system spells it. */
function fromUrl(path: string): string {
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
}

/** The file a local image asked for at `src` under `base` is; null for any other image. */
export function servedPath(src: string, base: string | null | undefined): string | null {
  if (!base || !src.startsWith(`${base}/`)) return null;
  const encoded = src.slice(base.length + 1);
  return encoded ? fromUrl(encoded) : null;
}

/** An absolute `path` with its `.` and `..` segments resolved, as the file system reads it. */
function withoutDots(path: string): string {
  const out: string[] = [];
  for (const segment of path.split("/")) {
    if (segment === "..") {
      if (out.length > 1) out.pop();
    } else if (segment !== ".") {
      out.push(segment);
    }
  }
  return out.join("/");
}

function servedByPath(html: string, base: string, served: Map<string, string>): string {
  const prefix = `${base}/`;
  return html.replace(/(<img\b[^>]*?\ssrc=")([^"]*)"/gi, (whole, head: string, src: string) => {
    if (!src.startsWith(prefix)) return whole;
    const path = served.get(src.slice(prefix.length).replace(/\.[^./]*$/, ""));
    return path === undefined
      ? whole
      : `${head}${prefix}${encodeURIComponent(withoutDots(fromUrl(path)))}"`;
  });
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
 * `html` with each image `leftOut` gives a reason for drawn as its alt text,
 * saying why and what would show it. A relative source would be fetched from
 * wherever the Chat is served.
 */
export function withoutImages(html: string, leftOut: (src: string) => LeftOut | null): string {
  return html.replace(/<img\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi, (tag) => {
    const why = leftOut(attribute(tag, "src") ?? "");
    if (why === null) return tag;
    const alt = (attribute(tag, "alt") ?? "").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
    const reason = LEFT_OUT[why];
    return `<span class="image-left-out ${why}" title="${reason}"><span class="alt">${alt || "image"}</span><span class="why">${reason}</span></span>`;
  });
}

function attribute(tag: string, name: string): string | null {
  const match = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(tag);
  if (!match) return null;
  return match[1] ?? match[2] ?? match[3] ?? null;
}

const TAG = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][\w-]*)(?:[^>"']|"[^"]*"|'[^']*')*>/g;
/** Where a newline ends no line of text: its neighbour starts or ends a block, or is a break already. */
const BLOCK =
  /^(?:address|article|aside|blockquote|br|details|dd|div|dl|dt|figcaption|figure|h[1-6]|hr|li|ol|p|pre|section|summary|table|tbody|td|tfoot|th|thead|tr|ul)$/i;
/** Where a newline is the text's own. */
const VERBATIM = /^(?:code|math|pre|script|style|svg|textarea)$/i;

/**
 * `html` with each newline inside a line of text drawn as a line break, as a
 * soft break in what a user wrote means one. Done here rather than with
 * `white-space: pre-line`, which would also draw the newlines the renderer
 * puts between blocks, a blank line between every two list items.
 */
export function withLineBreaks(html: string): string {
  type Token = { tag: string; close: boolean; raw: string } | { text: string };
  const tokens: Token[] = [];
  let at = 0;
  for (const match of html.matchAll(TAG)) {
    if (match.index > at) tokens.push({ text: html.slice(at, match.index) });
    tokens.push({ tag: match[2] ?? "", close: match[1] === "/", raw: match[0] });
    at = match.index + match[0].length;
  }
  if (at < html.length) tokens.push({ text: html.slice(at) });
  const edge = (token: Token | undefined) => !token || ("tag" in token && BLOCK.test(token.tag));
  let verbatim = 0;
  return tokens
    .map((token, i) => {
      if ("tag" in token) {
        if (VERBATIM.test(token.tag)) verbatim += token.close ? -1 : 1;
        return token.raw;
      }
      if (verbatim > 0) return token.text;
      const lead = edge(tokens[i - 1]) ? (/^\n*/.exec(token.text)?.[0] ?? "") : "";
      const trail = edge(tokens[i + 1])
        ? (/\n*$/.exec(token.text.slice(lead.length))?.[0] ?? "")
        : "";
      const middle = token.text.slice(lead.length, token.text.length - trail.length);
      return lead + middle.replaceAll("\n", "<br>\n") + trail;
    })
    .join("");
}

/** `text` as a fenced code block of `language`, whatever backticks it holds. */
export function fenced(language: string, text: string): string {
  const longest = Math.max(0, ...(text.match(/`+/g) ?? []).map((run) => run.length));
  const fence = "`".repeat(Math.max(3, longest + 1));
  const body = text.endsWith("\n") ? text.slice(0, -1) : text;
  return `${fence}${language}\n${body}\n${fence}\n`;
}

/**
 * `html` with each `svg` code block that holds SVG drawn as an image of it,
 * the code kept beside it to switch to. The markup reaches the page only
 * inside the image's data URL, where nothing in it runs or restyles the Chat.
 */
export function withSvgImages(html: string): string {
  return html.replace(
    /<pre><code class="language-svg">([^<]*)<\/code><\/pre>/g,
    (block, escaped: string) => {
      const markup = unescapeHtml(escaped).replace(/\n$/, "");
      if (!/^\s*(?:<\?xml[^>]*\?>\s*)?(?:<!--[\s\S]*?-->\s*)*<svg[\s>]/i.test(markup)) return block;
      const src = `data:image/svg+xml;base64,${base64Utf8(markup)}`;
      return `<div class="svg-block" data-svg-view="image"><button type="button" class="svg-toggle" data-svg-toggle><span class="to-code">Code</span><span class="to-image">Image</span></button><img class="svg-image" src="${src}" alt="SVG image">${block}</div>`;
    },
  );
}

function unescapeHtml(text: string): string {
  return text
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replaceAll("&#x27;", "'")
    .replaceAll("&amp;", "&");
}
