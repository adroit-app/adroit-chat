import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import * as arto from "@arto-app/markdown/wasm";
import { beforeAll, describe, expect, test } from "vitest";
import {
  type ArtoRenderer,
  callFor,
  fenced,
  type HostFiles,
  type MarkdownPolicy,
  renderMarkdown,
  SAFE_MARKDOWN,
  sameFields,
  servedPath,
  withoutImages,
} from "./render.ts";

beforeAll(() => {
  const require = createRequire(import.meta.url);
  const wasm = require.resolve("@arto-app/markdown/wasm/arto_markdown_wasm_bg.wasm");
  arto.initSync({ module: readFileSync(wasm) });
});

const host = { basePath: "/work/app/NOTES.md" };

function rendered(markdown: string, policy: Partial<MarkdownPolicy> = {}) {
  return renderMarkdown(arto, markdown, { ...SAFE_MARKDOWN, ...policy }, host);
}

/** A renderer that tells which entry point and which options it was called with. */
function spy(
  html: { render?: string; renderDetached?: string } = {},
): ArtoRenderer & { calls: Array<{ fn: string; options: unknown; files: unknown }> } {
  const calls: Array<{ fn: string; options: unknown; files: unknown }> = [];
  const answer = (fn: "render" | "renderDetached") => ({
    html: html[fn] ?? "",
    headings: [],
    images: [],
    reading: [],
    libraries: [],
  });
  return {
    calls,
    render: (_m, _b, options, files) => {
      calls.push({ fn: "render", options, files });
      return answer("render");
    },
    renderDetached: (_m, _b, options, files) => {
      calls.push({ fn: "renderDetached", options, files });
      return answer("renderDetached");
    },
  };
}

describe("the safe defaults", () => {
  test("show raw HTML as written", () => {
    expect(rendered("<kbd>x</kbd> <script>alert(1)</script>").html).toContain(
      "&lt;script&gt;alert(1)&lt;/script&gt;",
    );
  });

  test("leave remote images out, keeping their alt text", () => {
    const { html } = rendered("![pixel](https://evil.example/p.png?k=secret)");
    expect(html).not.toContain("evil.example");
    expect(html).toContain("pixel");
  });

  test("say why a web image is left out, and what would load it, fetching nothing", () => {
    const { html } = rendered("See ![pixel](https://evil.example/p.png?k=secret) here.");
    expect(html).not.toContain("evil.example");
    expect(html).toContain('<span class="alt">pixel</span>');
    expect(html).toContain("allow web images");
  });

  test("leave a web image as plain alt text when the loaded rendering differs in anything else", () => {
    const arto = spy({
      render:
        '<p><img src="https://a.example/p.png" alt="p"><video src="https://a.example/v.mp4"></video></p>',
      renderDetached: "<p>p</p>",
    });
    const { html } = renderMarkdown(arto, "![p](https://a.example/p.png)", SAFE_MARKDOWN, host);
    expect(html).toBe("<p>p</p>");
  });

  test("leave local images out, as a relative source would be fetched from the page's origin", () => {
    const { html } = rendered("![diagram](img/a.png)");
    expect(html).not.toContain("<img");
    expect(html).toContain("diagram");
  });

  test("leave dollars written for a shell alone", () => {
    expect(rendered("echo $HOME/$USER").html).toContain("$HOME/$USER");
  });

  test("show an HTML embed as code", () => {
    expect(rendered("```html-embed\n<b>x</b>\n```").html).toContain("&lt;b&gt;");
  });

  test("show punctuation as typed: a path's double dash, quotes and dots stay what they are", () => {
    const path = "/tmp/claude/-Users-me--local-share/mock-dark.png";
    const { html } = rendered(`Saved to ${path}, "quoted" and so on...`);
    expect(html).toContain(path);
    expect(html).toContain("&quot;quoted&quot; and so on...");
  });

  test("highlight code with the common languages and draw diagrams", () => {
    expect(rendered("```mermaid\ngraph LR\nA-->B\n```\n\n```sh\nls\n```").libraries).toEqual([
      "mermaid",
      "hljs-common",
    ]);
  });
});

describe("each option reaches the renderer", () => {
  test("raw HTML, math and embeds are passed as arto-markdown names them, smart punctuation never", () => {
    const arto = spy();
    renderMarkdown(
      arto,
      "x",
      { ...SAFE_MARKDOWN, rawHtml: "allow", math: true, htmlEmbed: true },
      host,
    );
    expect(arto.calls[0]?.options).toEqual({
      rawHtml: "allow",
      math: true,
      htmlEmbed: true,
      smartPunctuation: false,
    });
  });

  test("blocking remote images renders detached, loading them renders as is", () => {
    const arto = spy();
    renderMarkdown(arto, "x", SAFE_MARKDOWN, host);
    renderMarkdown(arto, "x", { ...SAFE_MARKDOWN, remoteImages: "load" }, host);
    // Blocking renders loaded too, as a string, only to name the web images it left out.
    expect(arto.calls.map((c) => c.fn)).toEqual(["renderDetached", "render", "render"]);
  });

  test("local images reach the host's files only when not blocked", () => {
    const files = { stat: () => null, read: () => null };
    const withFiles = { ...host, files, deferredImageBaseUrl: "adroit-image://" };
    expect(callFor(SAFE_MARKDOWN, withFiles).files).toBeNull();
    expect(callFor({ ...SAFE_MARKDOWN, localImages: "inline" }, withFiles)).toMatchObject({
      files,
      options: { rawHtml: "escape" },
    });
    expect(callFor({ ...SAFE_MARKDOWN, localImages: "defer" }, withFiles).options).toMatchObject({
      deferredImageBaseUrl: "adroit-image://",
    });
  });

  test("highlighting off loads no highlighter, all loads every language", () => {
    expect(rendered("```sh\nls\n```", { highlight: "off" }).libraries).toEqual([]);
    expect(rendered("```sh\nls\n```", { highlight: "all" }).libraries).toEqual(["hljs-all"]);
  });

  test("diagrams and math load their bundles only when on", () => {
    expect(rendered("```mermaid\ngraph LR\nA-->B\n```", { mermaid: false }).libraries).toEqual([
      "hljs-common",
    ]);
    expect(rendered("$x^2$", { math: true }).libraries).toContain("math");
  });
});

describe("loosened policies", () => {
  test("allowed raw HTML is drawn", () => {
    expect(rendered("<kbd>Ctrl</kbd>", { rawHtml: "allow" }).html).toContain("<kbd>Ctrl</kbd>");
  });

  test("filtered raw HTML keeps markup but not script", () => {
    const { html } = rendered("<kbd>Ctrl</kbd> <script>x</script>", { rawHtml: "filter" });
    expect(html).toContain("<kbd>Ctrl</kbd>");
    expect(html).not.toContain("<script>");
  });

  test("loaded remote images keep their source", () => {
    expect(rendered("![a](https://example.com/a.png)", { remoteImages: "load" }).html).toContain(
      'src="https://example.com/a.png"',
    );
  });

  test("math on reads dollars as formulas", () => {
    expect(rendered("$x^2$", { math: true }).html).toContain("math");
  });
});

describe("an svg block", () => {
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><text>図 & "x"</text></svg>';
  const decoded = (html: string) => {
    const src = /<img [^>]*src="data:image\/svg\+xml;base64,([^"]+)"/.exec(html)?.[1] ?? "";
    return Buffer.from(src, "base64").toString("utf8");
  };

  test("is drawn as an image of its markup, by default", () => {
    const { html } = rendered(`\`\`\`svg\n${svg}\n\`\`\``);
    expect(decoded(html)).toBe(svg);
  });

  test("keeps its code, to switch to", () => {
    const { html } = rendered(`\`\`\`svg\n${svg}\n\`\`\``);
    expect(html).toContain('<code class="language-svg">&lt;svg');
    expect(html).toContain('data-svg-view="image"');
  });

  test("never puts its markup in the page, script and all", () => {
    const { html } = rendered("```svg\n<svg><script>alert(1)</script><rect/></svg>\n```");
    expect(html).not.toContain("<svg");
    expect(html).not.toContain("<script");
    expect(decoded(html)).toContain("<script>");
  });

  test("stays code when the policy turns it off", () => {
    const { html } = rendered(`\`\`\`svg\n${svg}\n\`\`\``, { svg: false });
    expect(html).not.toContain("<img");
    expect(html).not.toContain("data-svg-view");
  });

  test("stays code when it holds no SVG", () => {
    expect(rendered("```svg\nnot a picture\n```").html).not.toContain("<img");
  });

  test("may start with an XML declaration or a comment", () => {
    const markup = `<?xml version="1.0"?>\n<!-- a dot -->\n${svg}`;
    expect(decoded(rendered(`\`\`\`svg\n${markup}\n\`\`\``).html)).toBe(markup);
  });
});

test("an image left out keeps its alt text, escaped, and says why and what would show it", () => {
  const left = withoutImages('<img src="x.png" alt="<b>">', () => ({ why: "local" }));
  expect(left).toContain('<span class="alt">&lt;b&gt;</span>');
  expect(left).toContain('class="image-left-out local"');
  expect(left).toContain("local images");
  expect(left).toContain("Markdown settings");
  expect(withoutImages('<img src="https://a/b.png">', () => ({ why: "remote" }))).toContain(
    "web images",
  );
  expect(withoutImages('<img src="x.png">', () => null)).toBe('<img src="x.png">');
});

describe("a local image the policy lets in but the host did not read", () => {
  const inline = { ...SAFE_MARKDOWN, localImages: "inline" as const };
  const unread = (unread: HostFiles["unread"]): HostFiles => ({
    stat: () => null,
    read: () => null,
    unread,
  });
  const why = (markdown: string, files: HostFiles | null, policy: MarkdownPolicy = inline) => {
    const { html } = renderMarkdown(arto, markdown, policy, { ...host, files });
    const match = /class="image-left-out ([^"]*)"[^>]*>.*?<span class="why">([^<]*)</.exec(html);
    return match ? { kind: match[1], text: match[2] } : null;
  };

  test("says that nothing is at the path when the host found no file", () => {
    expect(
      why(
        "![a](/abs/shot.png)",
        unread(() => ({ why: "missing" })),
      ),
    ).toEqual({
      kind: "missing",
      text: expect.stringContaining("not found"),
    });
  });

  test("says that the path is outside the folders the host reads images from", () => {
    expect(
      why(
        "![a](/etc/shot.png)",
        unread(() => ({ why: "outside" })),
      ),
    ).toEqual({
      kind: "outside",
      text: expect.stringMatching(/outside the session's folder.*temporary folders/),
    });
  });

  test("says how large the image is and how large one may be, in MiB", () => {
    const large = unread(() => ({ why: "large", size: 20.5 * 2 ** 20, max: 16 << 20 }));
    expect(why("![a](/abs/big.png)", large)).toEqual({
      kind: "large",
      text: expect.stringMatching(/too large.*20\.5 MiB.*16 MiB/),
    });
  });

  test("passes on the host's own words for a read that failed, escaped", () => {
    const failed = unread(() => ({ why: "failed", reason: 'the stream <ended> "early"' }));
    const left = why("![a](/abs/shot.png)", failed);
    expect(left).toEqual({ kind: "failed", text: expect.stringContaining("could not be read") });
    expect(left?.text).toContain("the stream &lt;ended&gt; &quot;early&quot;");
  });

  test("says that the host is still reading it", () => {
    expect(
      why(
        "![a](/abs/shot.png)",
        unread(() => ({ why: "reading" })),
      ),
    ).toEqual({
      kind: "reading",
      text: expect.stringContaining("Reading"),
    });
  });

  test("says only that it could not be read when the host gives no reason, never to change a setting", () => {
    for (const files of [unread(() => null), { stat: () => null, read: () => null }, null]) {
      const left = why("![a](/abs/shot.png)", files);
      expect(left).toEqual({ kind: "unknown", text: expect.stringContaining("could not be read") });
      expect(left?.text).not.toContain("settings");
    }
  });

  test("asks the host by the path it was asked to read: relative to the base, and in the spelling of the URL or the file", () => {
    const asked: string[] = [];
    const files = unread((path) => {
      asked.push(path);
      return path === "/abs/b c.png" ? { why: "outside" } : { why: "missing" };
    });
    expect(why("![a](./shots/a.png)", files)?.kind).toBe("missing");
    expect(asked).toContain("/work/app/./shots/a.png");
    expect(why("![b](</abs/b c.png>)", files)?.kind).toBe("outside");
    expect(asked).toContain("/abs/b%20c.png");
  });

  test("asks by the path with and without the entities the HTML writes it with", () => {
    const asked: string[] = [];
    const files = unread((path) => {
      asked.push(path);
      return path === "/abs/a&b.png" ? { why: "outside" } : { why: "missing" };
    });
    expect(why("![a](</abs/a&b.png>)", files)?.kind).toBe("outside");
    expect(asked).toContain("/abs/a&amp;b.png");
  });

  test("while the policy blocks local images, says so, whatever the host would say", () => {
    const left = why(
      "![a](/abs/shot.png)",
      unread(() => ({ why: "missing" })),
      SAFE_MARKDOWN,
    );
    expect(left).toEqual({ kind: "local", text: expect.stringContaining("allow local images") });
  });
});

describe("local images the host serves", () => {
  test("give their path back from where they were asked for", () => {
    const base = "adroit-chat://localhost/local-image";
    expect(servedPath(`${base}/${encodeURIComponent("/a b/c.png")}`, base)).toBe("/a b/c.png");
    expect(servedPath("https://example.com/c.png", base)).toBeNull();
    expect(servedPath(`${base}/x.png`, null)).toBeNull();
  });

  const serving = { ...host, deferredImageBaseUrl: "adroit-image://localhost" };
  const at = (src: string) => `adroit-image://localhost/${encodeURIComponent(src)}`;

  test("are asked for by a path without . or .. in it", () => {
    const { html } = renderMarkdown(
      arto,
      "![a](./shots/a.png) ![b](../up/b.png)",
      { ...SAFE_MARKDOWN, localImages: "defer" },
      serving,
    );
    expect(html).toContain(`src="${at("/work/app/shots/a.png")}"`);
    expect(html).toContain(`src="${at("/work/up/b.png")}"`);
  });

  test("are asked for at the host's base by their absolute path, without the host's files", () => {
    const { html } = renderMarkdown(
      arto,
      "![a](</abs/shot one.png>) ![b](img/x.png)",
      { ...SAFE_MARKDOWN, localImages: "defer" },
      serving,
    );
    expect(html).toContain(`src="${at("/abs/shot one.png")}"`);
    expect(html).toContain(`src="${at("/work/app/img/x.png")}"`);
  });

  test("are left out, saying why, while the policy blocks them", () => {
    const { html } = renderMarkdown(arto, "![a](/abs/shot.png)", SAFE_MARKDOWN, serving);
    expect(html).not.toContain("<img");
    expect(html).toContain("local images");
  });
});

test("code is fenced longer than any backticks it holds", () => {
  expect(fenced("sh", "echo ```\n")).toBe("````sh\necho ```\n````\n");
  expect(fenced("plaintext", "x")).toBe("```plaintext\nx\n```\n");
});

describe("Markdown whose every line break is kept", () => {
  const kept = (markdown: string) =>
    renderMarkdown(arto, markdown, SAFE_MARKDOWN, host, { lineBreaks: true }).html;

  test("breaks the line where a paragraph's text breaks", () => {
    expect(kept("one\ntwo")).toBe("<p>one<br>\ntwo</p>\n");
  });

  test("breaks it between two inline elements too", () => {
    expect(kept("**a**\n*b*")).toContain("</strong><br>\n<em>");
  });

  test("breaks it inside a list item's text", () => {
    expect(kept("- one\n  more")).toContain("one<br>\nmore");
  });

  test("adds no break between blocks, however deep the list or loose its items", () => {
    for (const markdown of [
      "1. one\n   - a\n   - b\n2. two\n   - c",
      "1. one\n\n   - a\n\n   - b\n\n2. two",
      "> quoted\n\n| a | b |\n| - | - |\n| 1 | 2 |",
    ]) {
      expect(kept(markdown), markdown).toBe(rendered(markdown).html);
    }
  });

  test("leaves code as written", () => {
    for (const markdown of ["```sh\na\nb\n```", "`a\nb`", "    a\n    b"]) {
      expect(kept(markdown), markdown).toBe(rendered(markdown).html);
    }
  });

  test("is not the default: Markdown joins a single newline into the line before", () => {
    expect(rendered("one\ntwo").html).toBe("<p>one\ntwo</p>\n");
  });
});

describe("a message still streaming", () => {
  const live = (markdown: string, policy: Partial<MarkdownPolicy> = {}) =>
    renderMarkdown(arto, markdown, { ...SAFE_MARKDOWN, ...policy }, host, { streaming: true });

  test("holds a diagram whose fence has not closed as a placeholder, not its half-written source", () => {
    const { html } = live("Look:\n\n```mermaid\ngraph TD\n  A-->");
    expect(html).toContain('class="diagram-drawing"');
    expect(html).toContain("Drawing diagram…");
    expect(html).not.toContain("preprocessed-mermaid");
    expect(html).not.toContain("graph TD");
  });

  test("draws a diagram once its fence has closed", () => {
    const { html } = live("```mermaid\ngraph TD\n  A-->B\n```\n\nMore to");
    expect(html).toContain("preprocessed-mermaid");
    expect(html).not.toContain("diagram-drawing");
  });

  test("shows code whose fence has not closed as plain text, left uncoloured", () => {
    const { html } = live("```ts\nconst a = 1;\n```\n\n```rust\nfn main");
    expect(html).toContain('<pre><code class="language-ts">const a = 1;');
    expect(html).toContain('<pre><code class="language-rust" data-highlighted="yes">fn main');
  });

  test("shows a half-written SVG as its code, not as an image", () => {
    const { html } = live("```svg\n<svg xmlns='http://www.w3.org/2000/svg'><rect");
    expect(html).not.toContain("<img");
    expect(html).toContain('data-highlighted="yes"');
  });

  test("shows a half-written formula as plain text", () => {
    const { html } = live("```math\nx^", { math: true });
    expect(html).not.toContain("preprocessed-math");
    expect(html).toContain('<pre><code data-highlighted="yes">x^');
  });

  test("keeps a block still being written where it is, inside a list or a quote", () => {
    expect(live("- step\n\n  ```mermaid\n  graph").html).toMatch(
      /<li>[\s\S]*class="diagram-drawing"[\s\S]*<\/li>/,
    );
    expect(live("> ```ts\n> let").html).toMatch(
      /<blockquote>\s*<pre><code class="language-ts" data-highlighted="yes">let/,
    );
  });

  test("shows a diagram as code while diagrams are off, as when it is complete", () => {
    const { html } = live("```mermaid\ngraph TD", { mermaid: false });
    expect(html).not.toContain("diagram-drawing");
    expect(html).toContain('data-highlighted="yes"');
  });
});

test("a message that is not streaming draws a block whose fence never closed, as it is", () => {
  expect(rendered("```mermaid\ngraph TD\n  A-->").html).toContain("preprocessed-mermaid");
  expect(rendered("```ts\nlet").html).toBe('<pre><code class="language-ts">let</code></pre>\n');
});

describe("sameFields", () => {
  test("a policy or a host built again with the same fields is the same", () => {
    expect(sameFields({ ...SAFE_MARKDOWN }, { ...SAFE_MARKDOWN })).toBe(true);
    const files = {};
    expect(sameFields({ basePath: "/w/.chat.md", files }, { basePath: "/w/.chat.md", files })).toBe(
      true,
    );
  });

  test("one field that differs, by value or by identity, makes it new", () => {
    expect(sameFields({ ...SAFE_MARKDOWN }, { ...SAFE_MARKDOWN, math: true })).toBe(false);
    expect(sameFields({ basePath: "/w", files: {} }, { basePath: "/w", files: {} })).toBe(false);
  });

  test("a field one has and the other lacks makes it new", () => {
    expect(
      sameFields<{ basePath: string; files?: null }>(
        { basePath: "/w" },
        { basePath: "/w", files: null },
      ),
    ).toBe(false);
  });

  test("nothing is the same only as nothing", () => {
    expect(sameFields(undefined, undefined)).toBe(true);
    expect(sameFields(undefined, { basePath: "/w" })).toBe(false);
  });
});
