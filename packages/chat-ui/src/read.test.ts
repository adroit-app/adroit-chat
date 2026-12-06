import { describe, expect, test } from "vitest";
import { languageOfPath, numberedLines, readBlocks, unfenced } from "./read.ts";

describe("languageOfPath", () => {
  test.each([
    ["/w/src/a.ts", "typescript"],
    ["/w/src/a.tsx", "typescript"],
    ["/w/src/a.mjs", "javascript"],
    ["/w/src/main.rs", "rust"],
    ["/w/app.py", "python"],
    ["/w/run.sh", "bash"],
    ["/w/flake.nix", "nix"],
    ["/w/Cargo.toml", "ini"],
    ["/w/ci.yml", "yaml"],
    ["/w/README.md", "markdown"],
    ["/w/icon.svg", "xml"],
    ["/w/page.html", "xml"],
    ["/w/a.json", "json"],
    ["/w/Dockerfile", "dockerfile"],
    ["/w/Makefile", "makefile"],
    ["/w/A.KT", "kotlin"],
  ])("%s is %s", (path, language) => {
    expect(languageOfPath(path)).toBe(language);
  });

  test("a file of no known type, or with no extension, has none", () => {
    expect(languageOfPath("/w/notes.xyz")).toBeNull();
    expect(languageOfPath("/w/LICENSE")).toBeNull();
    expect(languageOfPath("/w/.env")).toBeNull();
  });
});

describe("numberedLines", () => {
  test("takes the line numbers cat -n puts before each line off, tab or arrow", () => {
    expect(numberedLines("     1\tfn main() {\n     2\t    run();\n     3\t}")).toEqual({
      first: 1,
      text: "fn main() {\n    run();\n}",
    });
    expect(numberedLines("1→# Title\n2→\n3→Body")).toEqual({ first: 1, text: "# Title\n\nBody" });
  });

  test("starts where a read from an offset starts", () => {
    expect(numberedLines("   120\tlet a = 1;\n   121\tlet b = 2;")).toEqual({
      first: 120,
      text: "let a = 1;\nlet b = 2;",
    });
  });

  test("keeps a line's own tabs and digits after its number", () => {
    expect(numberedLines("     1\t\tindented\t2\n     2\t42")).toEqual({
      first: 1,
      text: "\tindented\t2\n42",
    });
  });

  test("leaves out a reminder the agent's tool adds after the file", () => {
    const text =
      "     1\ta\n     2\tb\n\n<system-reminder>\nWhenever you read a file…\n</system-reminder>\n";
    expect(numberedLines(text)).toEqual({ first: 1, text: "a\nb" });
  });

  test("is null for text that is not numbered on every line", () => {
    expect(numberedLines("plain text\n     2\tb")).toBeNull();
    expect(numberedLines("     1\ta\n     3\tb")).toBeNull();
    expect(numberedLines("     1\ta\nnot numbered")).toBeNull();
    expect(numberedLines("<system-reminder>The file is empty.</system-reminder>")).toBeNull();
    expect(numberedLines("")).toBeNull();
  });
});

describe("unfenced", () => {
  test("is the code of text that is one fenced block", () => {
    expect(unfenced("```markdown\n# a\n```")).toBe("# a");
    expect(unfenced('````ts\nconst a = "```";\n````')).toBe('const a = "```";');
  });

  test("is null for anything else", () => {
    expect(unfenced("# a")).toBeNull();
    expect(unfenced("```ts\na\n```\nmore")).toBeNull();
  });
});

describe("readBlocks", () => {
  test("are a read's raw output in order, its images and its text", () => {
    expect(
      readBlocks([
        { type: "text", text: "x" },
        { type: "image", source: { type: "base64", media_type: "image/png", data: "AAA" } },
        { type: "other" },
        { type: "image", data: "BBB", mimeType: "image/jpeg" },
      ]),
    ).toEqual([
      { type: "text", text: "x" },
      { type: "image", data: "AAA", mimeType: "image/png" },
      { type: "image", data: "BBB", mimeType: "image/jpeg" },
    ]);
  });

  test("are none for anything that is no list of blocks", () => {
    expect(readBlocks("text")).toEqual([]);
    expect(readBlocks({ type: "image" })).toEqual([]);
    expect(readBlocks(undefined)).toEqual([]);
  });
});
