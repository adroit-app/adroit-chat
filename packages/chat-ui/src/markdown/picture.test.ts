import { describe, expect, test } from "vitest";
import { base64Utf8, standaloneSvg } from "./picture.ts";

const theme: Record<string, string> = {
  "--pele-bg": "#ffffff",
  "--pele-fg": "#1f2328",
  "--pele-line": "#1f2328",
};
const resolve = (name: string) => theme[name] ?? "";

describe("a diagram as an image of its own", () => {
  test("its colours are the theme's values, not variables a page would have to define", () => {
    const svg = standaloneSvg(
      '<svg viewBox="0 0 10 10"><style>.n{fill:var(--pele-fg)}</style><path stroke="var(--pele-line)"/></svg>',
      { resolve, width: 10, height: 10 },
    );

    expect(svg).toContain(".n{fill:#1f2328}");
    expect(svg).toContain('stroke="#1f2328"');
    expect(svg).not.toContain("var(");
  });

  test("a variable the page does not define falls back as CSS would", () => {
    const svg = standaloneSvg('<svg><path fill="var(--pele-unknown, var(--pele-bg))"/></svg>', {
      resolve,
      width: 1,
      height: 1,
    });

    expect(svg).toContain('fill="#ffffff"');
  });

  test("a variable with neither a value nor a fallback is left out", () => {
    const svg = standaloneSvg('<svg><path fill="var(--nothing)"/></svg>', {
      resolve,
      width: 1,
      height: 1,
    });

    expect(svg).toContain('fill=""');
  });

  test("it has the size it was drawn at, so a viewer knows how large it is", () => {
    const svg = standaloneSvg('<svg width="100%" viewBox="0 0 400 100" class="pele"><g/></svg>', {
      resolve,
      width: 400.4,
      height: 100,
    });

    expect(svg).toMatch(/^<svg [^>]*width="401"/);
    expect(svg).toMatch(/^<svg [^>]*height="100"/);
    expect(svg).not.toContain('width="100%"');
    expect(svg).toContain('viewBox="0 0 400 100"');
  });

  test("it names the SVG namespace, which an image needs", () => {
    const svg = standaloneSvg("<svg><g/></svg>", { resolve, width: 1, height: 1 });

    expect(svg).toMatch(/^<svg [^>]*xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  });

  test("it keeps the namespace it already names, once", () => {
    const svg = standaloneSvg('<svg xmlns="http://www.w3.org/2000/svg"><g/></svg>', {
      resolve,
      width: 1,
      height: 1,
    });

    expect(svg.match(/xmlns=/g)).toHaveLength(1);
  });

  test("it is laid on the background it was drawn on", () => {
    const svg = standaloneSvg('<svg style="max-width: 400px"><g/></svg>', {
      resolve,
      width: 1,
      height: 1,
      background: "var(--pele-bg)",
    });

    expect(svg).toMatch(/^<svg [^>]*style="background:#ffffff;max-width: 400px"/);
  });
});

describe("base64 of text", () => {
  test("is of its UTF-8 bytes, so labels in any script survive", () => {
    const encoded = base64Utf8("<svg>図</svg>");

    expect(Buffer.from(encoded, "base64").toString("utf8")).toBe("<svg>図</svg>");
  });
});
