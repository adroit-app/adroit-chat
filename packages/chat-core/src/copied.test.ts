import { describe, expect, test } from "vitest";
import { copiedText } from "./copied.ts";
import type { ToolEntry, Transcript } from "./state.ts";

const text = (t: string) => ({ type: "text" as const, text: t });

function tool(more: Partial<ToolEntry> = {}): ToolEntry {
  return {
    kind: "tool",
    id: "t1",
    title: "npm test",
    name: null,
    toolKind: "execute",
    status: "completed",
    content: [],
    locations: [],
    rawInput: { command: "npm test" },
    rawOutput: undefined,
    ...more,
  };
}

const transcript = (terminals: Transcript["terminals"] = {}): Transcript => ({
  entries: [],
  terminals,
  activity: "idle",
});

describe("what copying an item takes", () => {
  test("a message is its Markdown as written", () => {
    expect(
      copiedText(
        { kind: "agent", id: "a", content: [text("It **fails**.\n\n- here")] },
        transcript(),
      ),
    ).toBe("It **fails**.\n\n- here");
  });

  test("a user's prompt and a thought are their text", () => {
    expect(copiedText({ kind: "user", id: "u", content: [text("Fix it")] }, transcript())).toBe(
      "Fix it",
    );
    expect(copiedText({ kind: "thought", id: "t", content: [text("Maybe")] }, transcript())).toBe(
      "Maybe",
    );
  });

  test("a tool call is its command and what it gave back", () => {
    expect(
      copiedText(tool({ content: [{ type: "content", content: text("ok 1") }] }), transcript()),
    ).toBe("npm test\n\nok 1");
  });

  test("a terminal's output is what it shows", () => {
    expect(
      copiedText(
        tool({ rawInput: undefined, content: [{ type: "terminal", terminalId: "x" }] }),
        transcript({ x: { id: "x", command: "npm test", output: "ok 1\n", exitStatus: null } }),
      ),
    ).toBe("ok 1\n");
  });

  test("a call that gave nothing is its title", () => {
    expect(copiedText(tool({ rawInput: undefined }), transcript())).toBe("npm test");
  });

  test("a notice is its title and what it says", () => {
    expect(
      copiedText(
        { kind: "notice", id: "n", severity: "warning", title: "Limited", description: "Wait" },
        transcript(),
      ),
    ).toBe("Limited\nWait");
  });

  test("what draws no words copies nothing", () => {
    expect(
      copiedText(
        {
          kind: "turn",
          id: "x",
          outcome: "ended",
          stopReason: null,
          usage: null,
          error: null,
          thinkingTokens: null,
        },
        transcript(),
      ),
    ).toBeNull();
  });
});
