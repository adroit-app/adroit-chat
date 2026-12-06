import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import * as arto from "@arto-app/markdown/wasm";
import { beforeAll, describe, expect, test } from "vitest";
import {
  type ArtoRenderer,
  callFor,
  fenced,
  type MarkdownPolicy,
  renderMarkdown,
  SAFE_MARKDOWN,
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

  test("highlight code with the common languages and draw diagrams", () => {
    expect(rendered("```mermaid\ngraph LR\nA-->B\n```\n\n```sh\nls\n```").libraries).toEqual([
      "mermaid",
      "hljs-common",
    ]);
  });
});

describe("each option reaches the renderer", () => {
  test("raw HTML, math and embeds are passed as arto-markdown names them", () => {
    const arto = spy();
    renderMarkdown(
      arto,
      "x",
      { ...SAFE_MARKDOWN, rawHtml: "allow", math: true, htmlEmbed: true },
      host,
    );
    expect(arto.calls[0]?.options).toEqual({ rawHtml: "allow", math: true, htmlEmbed: true });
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
  const left = withoutImages('<img src="x.png" alt="<b>">', () => "local");
  expect(left).toContain('<span class="alt">&lt;b&gt;</span>');
  expect(left).toContain("local images");
  expect(left).toContain("Markdown settings");
  expect(withoutImages('<img src="https://a/b.png">', () => "remote")).toContain("web images");
  expect(withoutImages('<img src="x.png">', () => null)).toBe('<img src="x.png">');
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
