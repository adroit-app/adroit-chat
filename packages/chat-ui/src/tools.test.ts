import type { ToolEntry } from "@adroit-app/chat-core";
import { describe, expect, test } from "vitest";
import {
  composeToolRenderers,
  defaultToolRenderer,
  drawnParts,
  type ToolCallView,
  type ToolRenderer,
  viewOf,
} from "./tools.ts";

function call(over: Partial<ToolEntry> = {}): ToolEntry {
  return {
    kind: "tool",
    id: "c1",
    title: "Fetch docs",
    name: "WebFetch",
    toolKind: "fetch",
    status: "completed",
    content: [{ type: "content", content: { type: "text", text: "# Title\n\n- item" } }],
    locations: [],
    rawInput: { url: "https://docs.example.com" },
    rawOutput: undefined,
    ...over,
  };
}

const edit = (over: Partial<ToolEntry> = {}) =>
  call({ title: "Edit src/a.ts", name: "Edit", toolKind: "edit", content: [], ...over });

const ACP_DIFF = {
  type: "diff",
  changes: [{ operation: "modify", path: "/w/src/a.ts" }],
  patch: { format: "git_patch", text: "@@ -1 +1 @@\n-a\n+b" },
} as ToolEntry["content"][number];

describe("without a host renderer", () => {
  test("is drawn exactly as with defaultToolRenderer set", () => {
    const calls = [
      call(),
      edit({ rawInput: { file_path: "/w/src/a.ts", old_string: "a", new_string: "b" } }),
      call({ toolKind: "execute", rawInput: { command: "ls" } }),
      call({ toolKind: "other", rawInput: { a: { b: 1 } } }),
    ];
    for (const c of calls) {
      expect(drawnParts(c, undefined)).toEqual(drawnParts(c, defaultToolRenderer));
    }
  });

  test("a tool's text content is Markdown, as ACP says text is wherever it appears", () => {
    expect(drawnParts(call(), undefined).output).toEqual({
      as: "markdown",
      text: "# Title\n\n- item",
      options: {},
    });
  });

  test("raw output is no text content: JSON when it parses, plain otherwise", () => {
    const json = call({ content: [], rawOutput: { ok: true } });
    expect(drawnParts(json, undefined).output).toEqual({
      as: "code",
      language: "json",
      text: '{\n  "ok": true\n}',
    });
    const plain = call({ content: [], rawOutput: "# not a heading" });
    expect(drawnParts(plain, undefined).output).toEqual({
      as: "code",
      language: "plaintext",
      text: "# not a heading",
    });
  });

  test("an embedded resource that is not Markdown stays plain", () => {
    const resource = call({
      content: [
        {
          type: "content",
          content: {
            type: "resource",
            resource: { uri: "file:///out.txt", mimeType: "text/plain", text: "# literal" },
          },
        },
      ] as ToolEntry["content"],
    });
    expect(drawnParts(resource, undefined).output).toMatchObject({
      as: "code",
      language: "plaintext",
    });
  });
});

describe("defaultToolRenderer: input", () => {
  const input = (c: ToolEntry) => drawnParts(c, defaultToolRenderer).input;

  test("a command is shell, whatever kind the call is", () => {
    const c = call({ toolKind: "delete", rawInput: { command: "rm -rf dist" } });
    expect(input(c)).toEqual({ as: "code", language: "sh", text: "rm -rf dist" });
  });

  test("an edit whose change came as ACP diff content shows no input of its own", () => {
    const c = edit({
      content: [ACP_DIFF],
      rawInput: { file_path: "/w/src/a.ts", old_string: "a", new_string: "b" },
    });
    expect(input(c)).toBeNull();
  });

  test("an edit known only by its input shows the file and the change as a diff", () => {
    const c = edit({
      rawInput: { file_path: "/w/src/a.ts", old_string: "a\n", new_string: "b\n" },
    });
    expect(input(c)).toEqual({
      as: "group",
      parts: [
        { as: "fields", fields: [{ label: "file", value: "/w/src/a.ts", as: "path" }] },
        { as: "code", language: "diff", text: expect.stringContaining("-a\n+b") },
      ],
    });
  });

  test("an edit's other settings follow the file as fields", () => {
    const c = edit({
      rawInput: { file_path: "/w/a.ts", old_string: "a", new_string: "b", replace_all: true },
    });
    expect(input(c)).toMatchObject({
      parts: [
        {
          fields: [
            { label: "file", value: "/w/a.ts" },
            { label: "replace_all", value: "true" },
          ],
        },
        { language: "diff" },
      ],
    });
  });

  test("a multi-edit shows each of its changes", () => {
    const c = edit({
      name: "MultiEdit",
      rawInput: {
        file_path: "/w/a.ts",
        edits: [
          { old_string: "a", new_string: "b" },
          { old_string: "c", new_string: "d" },
        ],
      },
    });
    const diff = (input(c) as { parts: Array<{ text?: string }> }).parts[1]?.text ?? "";
    expect(diff).toContain("+b");
    expect(diff).toContain("+d");
  });

  test("a write shows the new content as an added file", () => {
    const c = edit({ name: "Write", rawInput: { file_path: "/w/n.ts", content: "x\ny\n" } });
    const diff = (input(c) as { parts: Array<{ text?: string }> }).parts[1]?.text ?? "";
    expect(diff).toContain("+x\n+y");
  });

  test("a read shows its file at the line it starts from, and how many lines", () => {
    const c = call({
      title: "Read /w/a.ts",
      name: "Read",
      toolKind: "read",
      rawInput: { file_path: "/w/a.ts", offset: 10, limit: 50 },
    });
    expect(input(c)).toEqual({
      as: "fields",
      fields: [
        { label: "file", value: "/w/a.ts:10", as: "path" },
        { label: "lines", value: "10–59" },
      ],
    });
  });

  test("a read without input shows the location the agent reported", () => {
    const c = call({
      toolKind: "read",
      rawInput: undefined,
      locations: [{ path: "/w/b.ts", line: 3 }],
    });
    expect(input(c)).toEqual({
      as: "fields",
      fields: [{ label: "file", value: "/w/b.ts:3", as: "path" }],
    });
  });

  test("a search shows its pattern, where it looks and its options as short fields", () => {
    const c = call({
      title: "Search for x",
      name: "Grep",
      toolKind: "search",
      rawInput: { pattern: "set-cookie", path: "/w/src", glob: "*.ts", "-i": true },
    });
    expect(input(c)).toEqual({
      as: "fields",
      fields: [
        { label: "pattern", value: "set-cookie", as: "code" },
        { label: "path", value: "/w/src", as: "path" },
        { label: "glob", value: "*.ts", as: "code" },
        { label: "-i", value: "true" },
      ],
    });
  });

  test("a fetch shows its URL and the prompt it was given", () => {
    const c = call({ rawInput: { url: "https://x.dev", prompt: "Summarise" } });
    expect(input(c)).toEqual({
      as: "fields",
      fields: [
        { label: "url", value: "https://x.dev", as: "url" },
        { label: "prompt", value: "Summarise" },
      ],
    });
  });

  test("thinking shows its text as text", () => {
    const c = call({
      name: "Task",
      toolKind: "think",
      rawInput: { description: "Find dates", prompt: "Look for every Date parse." },
    });
    expect(input(c)).toEqual({
      as: "group",
      parts: [
        { as: "fields", fields: [{ label: "description", value: "Find dates" }] },
        { as: "code", language: "plaintext", text: "Look for every Date parse." },
      ],
    });
  });

  test("a move shows where from and where to", () => {
    const c = call({ toolKind: "move", rawInput: { source: "/w/a.ts", destination: "/w/b.ts" } });
    expect(input(c)).toEqual({
      as: "fields",
      fields: [
        { label: "from", value: "/w/a.ts", as: "path" },
        { label: "to", value: "/w/b.ts", as: "path" },
      ],
    });
  });

  test("a delete shows the path", () => {
    const c = call({ toolKind: "delete", rawInput: { path: "/w/old.ts" } });
    expect(input(c)).toEqual({
      as: "fields",
      fields: [{ label: "path", value: "/w/old.ts", as: "path" }],
    });
  });

  test("any other flat input is labelled fields", () => {
    const c = call({ toolKind: "other", rawInput: { table: "deploys", range: "7d" } });
    expect(input(c)).toEqual({
      as: "fields",
      fields: [
        { label: "table", value: "deploys" },
        { label: "range", value: "7d" },
      ],
    });
  });

  test("nested or unknown input is pretty JSON", () => {
    const c = call({ toolKind: "other", rawInput: { series: [3, 5] } });
    expect(input(c)).toEqual({
      as: "code",
      language: "json",
      text: '{\n  "series": [\n    3,\n    5\n  ]\n}',
    });
  });

  test("no input shows nothing", () => {
    expect(input(call({ toolKind: "other", rawInput: {} }))).toBeNull();
    expect(input(call({ toolKind: "other", rawInput: null }))).toBeNull();
  });
});

describe("a host renderer", () => {
  test("is shown the call and its text", () => {
    const seen: ToolCallView[] = [];
    drawnParts(call(), (view) => {
      seen.push(view);
      return undefined;
    });
    expect(seen).toEqual([viewOf(call())]);
    expect(seen[0]?.outputText).toBe("# Title\n\n- item");
    expect(seen[0]?.call.name).toBe("WebFetch");
  });

  test("can draw the output as Markdown with its own options", () => {
    const parts = drawnParts(call(), ({ call }) =>
      call.toolKind === "fetch"
        ? { output: { as: "markdown", options: { rawHtml: "filter" } } }
        : undefined,
    );
    expect(parts.output).toEqual({
      as: "markdown",
      text: "# Title\n\n- item",
      options: { rawHtml: "filter" },
    });
  });

  test("a part it leaves out is drawn as defaultToolRenderer draws it", () => {
    const parts = drawnParts(call(), () => ({ output: { as: "code", language: "sql" } }));
    expect(parts.input).toEqual(drawnParts(call(), defaultToolRenderer).input);
    expect(parts.output).toMatchObject({ language: "sql" });
  });

  test("can draw what defaultToolRenderer draws: fields, text of its own, groups", () => {
    const renderer: ToolRenderer = () => ({
      input: {
        as: "group",
        parts: [
          { as: "fields", fields: [{ label: "table", value: "deploys" }] },
          { as: "diff", text: "-a\n+b" },
        ],
      },
      output: { as: "none" },
    });
    expect(drawnParts(call(), renderer)).toEqual({
      input: {
        as: "group",
        parts: [
          { as: "fields", fields: [{ label: "table", value: "deploys" }] },
          { as: "code", language: "diff", text: "-a\n+b" },
        ],
      },
      output: null,
    });
  });

  test("composes with defaultToolRenderer, handling some calls and passing on the rest", () => {
    const mine: ToolRenderer = ({ call }) =>
      call.toolKind === "fetch" ? { output: { as: "markdown" } } : undefined;
    const both = composeToolRenderers(mine, defaultToolRenderer);
    const parts = drawnParts(call(), both);
    expect(parts.output).toMatchObject({ as: "markdown" });
    expect(parts.input).toEqual(drawnParts(call(), defaultToolRenderer).input);
  });

  test("JSON that does not parse falls back to plain text", () => {
    const parts = drawnParts(call(), () => ({ output: { as: "json" } }));
    expect(parts.output).toMatchObject({ language: "plaintext" });
  });

  test("an element is placed even when the part has no text", () => {
    const element = { tagName: "MY-CHART" } as unknown as HTMLElement;
    const parts = drawnParts(call({ content: [] }), () => ({ output: { as: "element", element } }));
    expect(parts.output).toEqual({ as: "element", element });
  });

  test("a part with no text stays empty whatever the renderer chose", () => {
    const parts = drawnParts(call({ content: [] }), () => ({ output: { as: "plain" } }));
    expect(parts.output).toBeNull();
  });
});

describe("defaultToolRenderer: questions asked of the user", () => {
  const asking = call({
    title: "Which UI tech?",
    name: "AskUserQuestion",
    toolKind: "think",
    content: [],
    rawInput: {
      questions: [
        {
          question: "Which UI tech?",
          header: "UI tech",
          options: [{ label: "Tauri + TS", description: "A webview" }, { label: "Dioxus" }],
        },
      ],
    },
    rawOutput: {
      answers: [{ question: "Which UI tech?", chosen: ["Tauri + TS"], text: "for now" }],
    },
  });

  test("draws the questions as the form they were asked in, with what was answered", () => {
    expect(drawnParts(asking, undefined)).toEqual({
      input: {
        as: "answers",
        status: "answered",
        questions: [
          {
            question: "Which UI tech?",
            header: "UI tech",
            options: [
              { label: "Tauri + TS", description: "A webview" },
              { label: "Dioxus", description: null },
            ],
            multiSelect: false,
            chosen: ["Tauri + TS"],
            text: "for now",
          },
        ],
      },
      output: null,
    });
  });

  test("says when the question was not answered", () => {
    const waiting = { ...asking, rawOutput: undefined, status: "cancelled" as const };
    expect(drawnParts(waiting, undefined).input).toMatchObject({
      as: "answers",
      status: "cancelled",
    });
  });
});
