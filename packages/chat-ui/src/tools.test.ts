import type { ToolEntry } from "@adroit-app/chat-core";
import { describe, expect, test } from "vitest";
import { drawnParts, type ToolCallView, viewOf } from "./tools.ts";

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

describe("without a host renderer", () => {
  test("input is JSON and output is plain, never Markdown", () => {
    expect(drawnParts(call(), undefined)).toEqual({
      input: { as: "code", language: "json", text: '{\n  "url": "https://docs.example.com"\n}' },
      output: { as: "code", language: "plaintext", text: "# Title\n\n- item" },
    });
  });

  test("a command is shell, whatever kind the call is", () => {
    const parts = drawnParts(
      call({ toolKind: "delete", rawInput: { command: "rm -rf dist" } }),
      null,
    );
    expect(parts.input).toEqual({ as: "code", language: "sh", text: "rm -rf dist" });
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

  test("a part it leaves out is drawn the default way", () => {
    const parts = drawnParts(call(), () => ({ output: { as: "code", language: "sql" } }));
    expect(parts.input).toMatchObject({ language: "json" });
    expect(parts.output).toMatchObject({ language: "sql" });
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
