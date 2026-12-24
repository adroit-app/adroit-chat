import { describe, expect, test } from "vitest";
import {
  attachmentsOf,
  briefly,
  contextFill,
  contextShare,
  cut,
  firstLine,
  isLong,
  money,
  textOf,
  toolDiffs,
  tokens,
  toolInput,
  toolLine,
  toolOutput,
  toolTerminals,
} from "./text.ts";
import type { ToolEntry } from "./state.ts";

function tool(over: Partial<ToolEntry>): ToolEntry {
  return {
    kind: "tool",
    id: "c1",
    title: "",
    name: null,
    toolKind: "other",
    status: "completed",
    content: [],
    locations: [],
    rawInput: undefined,
    rawOutput: undefined,
    ...over,
  };
}

describe("short forms", () => {
  test("a prompt waiting is told by its first line holding anything", () => {
    expect(firstLine("\n  \nFindings on it.\nMore.")).toBe("Findings on it.");
    expect(firstLine("")).toBe("");
  });

  test("text is long past a few lines or a long paragraph", () => {
    expect(isLong("a\nb\nc\nd\ne\nf")).toBe(false);
    expect(isLong("a\nb\nc\nd\ne\nf\ng")).toBe(true);
    expect(isLong("x".repeat(600))).toBe(false);
    expect(isLong("x".repeat(601))).toBe(true);
  });

  test("text is cut by characters, not bytes", () => {
    expect(cut("日本語のテキスト", 3)).toBe("日本語…");
    expect(cut("abc", 3)).toBe("abc");
  });

  test("a value is told briefly, each field but the skipped ones", () => {
    expect(briefly({ a_b: "x", n: 1, list: [1, 2], obj: { k: 1 }, id: "z" }, ["id"])).toBe(
      "a b x, n 1, list [2], obj {…}",
    );
    expect(briefly("not an object")).toBe("");
  });

  test("tokens are counted at a glance", () => {
    expect(tokens(999)).toBe("999");
    expect(tokens(1_234)).toBe("1.2k");
    expect(tokens(2_500_000)).toBe("2.5M");
  });

  test("money is told in its currency", () => {
    expect(money({ amount: 0.0123, currency: "USD" })).toBe("$0.01");
    expect(money({ amount: 3, currency: "EUR" })).toBe("3.00 EUR");
  });

  test("the share of the context window used is a whole percentage", () => {
    expect(contextShare({ used: 45_000, size: 200_000, cost: null })).toBe("23%");
    expect(contextShare({ used: 1, size: 0, cost: null })).toBe("");
    expect(contextShare({ used: null, size: 200_000, cost: null })).toBe("");
    expect(contextShare({ used: 1, size: null, cost: null })).toBe("");
  });

  test("how full the context window is, as a fraction from empty to full", () => {
    expect(contextFill({ used: 50_000, size: 200_000, cost: null })).toBe(0.25);
    expect(contextFill({ used: 0, size: 200_000, cost: null })).toBe(0);
  });

  test("a window reported past full is full, and one of unknown size is not known", () => {
    expect(contextFill({ used: 210_000, size: 200_000, cost: null })).toBe(1);
    expect(contextFill({ used: 1, size: 0, cost: null })).toBeNull();
    expect(contextFill({ used: null, size: 200_000, cost: null })).toBeNull();
    expect(contextFill({ used: 1, size: null, cost: null })).toBeNull();
  });
});

describe("a tool call on one line", () => {
  test("it is what it runs or reads when its input says", () => {
    expect(toolLine(tool({ rawInput: { command: "ls -la", description: "list" } }))).toBe("ls -la");
    expect(toolLine(tool({ rawInput: { file_path: "/r/a.ts" } }))).toBe("/r/a.ts");
    expect(toolLine(tool({ rawInput: { pattern: "fn main" } }))).toBe("fn main");
  });

  test("it is each field briefly otherwise", () => {
    expect(toolLine(tool({ rawInput: { repo: "/r", depth: 2 } }))).toBe("repo /r, depth 2");
  });

  test("a command given as a list is joined as the shell would read it", () => {
    expect(toolLine(tool({ rawInput: { command: ["git", "status"] } }))).toBe("git status");
  });

  test("it is nothing when the title already says it", () => {
    expect(toolLine(tool({ title: "`ls -la`", rawInput: { command: "ls -la" } }))).toBe("");
  });

  test("it falls back to the first location", () => {
    expect(toolLine(tool({ locations: [{ path: "/r/b.ts", line: 3 }] }))).toBe("/r/b.ts:3");
  });
});

describe("what a tool was given", () => {
  test("a command is shell", () => {
    expect(toolInput(tool({ toolKind: "execute", rawInput: { command: "ls | wc -l" } }))).toEqual({
      as: "code",
      language: "sh",
      text: "ls | wc -l",
    });
  });

  test("anything else is its input as JSON", () => {
    expect(toolInput(tool({ rawInput: { repo: "/r" } }))).toEqual({
      as: "code",
      language: "json",
      text: '{\n  "repo": "/r"\n}',
    });
  });

  test("nothing given is nothing shown", () => {
    expect(toolInput(tool({ rawInput: {} }))).toBeNull();
    expect(toolInput(tool({ rawInput: undefined }))).toBeNull();
  });
});

describe("what a tool gave back", () => {
  test("text content is plain, never Markdown", () => {
    const out = toolOutput(
      tool({ content: [{ type: "content", content: { type: "text", text: "- [ ] # not md" } }] }),
    );
    expect(out).toEqual({ as: "code", language: "plaintext", text: "- [ ] # not md" });
  });

  test("a JSON object or list is laid out as JSON", () => {
    const out = toolOutput(
      tool({ content: [{ type: "content", content: { type: "text", text: '[{"a":1}]' } }] }),
    );
    expect(out).toEqual({ as: "code", language: "json", text: '[\n  {\n    "a": 1\n  }\n]' });
  });

  test("a JSON scalar stays plain", () => {
    const out = toolOutput(
      tool({ content: [{ type: "content", content: { type: "text", text: "42" } }] }),
    );
    expect(out).toMatchObject({ language: "plaintext" });
  });

  test("without content, the raw output is shown", () => {
    expect(toolOutput(tool({ rawOutput: "done" }))).toMatchObject({ text: "done" });
    expect(toolOutput(tool({ rawOutput: { ok: true } }))).toMatchObject({ language: "json" });
  });

  test("nothing given back is nothing shown", () => {
    expect(toolOutput(tool({}))).toBeNull();
    expect(
      toolOutput(tool({ content: [{ type: "content", content: { type: "text", text: "  " } }] })),
    ).toBeNull();
  });
});

describe("what a tool changed", () => {
  test("a diff tells each change and its patch", () => {
    const diffs = toolDiffs(
      tool({
        content: [
          {
            type: "diff",
            changes: [
              { operation: "modify", path: "/r/a.ts" },
              { operation: "move", oldPath: "/r/b.ts", path: "/r/c.ts" },
            ],
            patch: { format: "git_patch", text: "@@ -1 +1 @@\n-a\n+b" },
          },
        ],
      }),
    );

    expect(diffs).toEqual([
      {
        changes: [
          { operation: "modify", path: "/r/a.ts", oldPath: null },
          { operation: "move", path: "/r/c.ts", oldPath: "/r/b.ts" },
        ],
        patch: "@@ -1 +1 @@\n-a\n+b",
      },
    ]);
  });

  test("a terminal is named by its id", () => {
    expect(toolTerminals(tool({ content: [{ type: "terminal", terminalId: "t1" }] }))).toEqual([
      "t1",
    ]);
  });
});

describe("message content", () => {
  test("its text is the text blocks joined", () => {
    expect(
      textOf([
        { type: "text", text: "a" },
        { type: "text", text: "b" },
      ]),
    ).toBe("ab");
  });

  test("images and links are what it carries besides", () => {
    expect(
      attachmentsOf([
        { type: "image", mimeType: "image/png", data: "AAAA" },
        { type: "resource_link", name: "a.ts", uri: "file:///r/a.ts" },
      ]),
    ).toEqual([
      { type: "image", mimeType: "image/png", data: "AAAA" },
      { type: "link", name: "a.ts", uri: "file:///r/a.ts", label: "@a.ts" },
    ]);
  });

  test("a link or resource sent for a mention is labelled as the mention was written", () => {
    const mention = (written: string) => ({ adroitChat: { mention: written } });
    expect(
      attachmentsOf([
        {
          type: "resource",
          resource: { uri: "adroit://session/fix-login", text: "..." },
          _meta: mention("#s:fix-login"),
        },
        {
          type: "resource_link",
          name: "dev-server",
          uri: "adroit://terminal/dev-server",
          _meta: mention("#t:dev-server"),
        },
      ]).map((a) => a.type === "link" && a.label),
    ).toEqual(["#s:fix-login", "#t:dev-server"]);
  });
});
