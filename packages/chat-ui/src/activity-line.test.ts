import type { Activity } from "@adroit-app/chat-core";
import { describe, expect, test } from "vitest";
import { activityLine } from "./activity-line.ts";

const NOW = 100_000;
const input = (over: Partial<Extract<Activity, { type: "tool_input" }>>): Activity => ({
  type: "tool_input",
  name: "Write",
  kind: "edit",
  startedAt: 90_000,
  ...over,
});
const line = (activity: Parameters<typeof activityLine>[0]) => activityLine(activity, NOW);

describe("the line at the conversation's end", () => {
  test("is not there while nothing is done", () => {
    expect(line(null)).toBeNull();
  });

  test("says Working only after a second in which nothing arrived", () => {
    expect(line({ type: "working", startedAt: NOW - 999 })).toBeNull();
    expect(line({ type: "working", startedAt: NOW - 1000 })).toEqual({
      icon: "sparkles",
      title: "Working…",
      detail: "",
      hint: null,
      since: NOW - 1000,
    });
  });

  test("says Working with no count where it is not known since when", () => {
    expect(line({ type: "working", startedAt: null })).toMatchObject({
      title: "Working…",
      since: null,
    });
  });

  test("says at once what the agent told, however new", () => {
    expect(line({ type: "thinking", startedAt: NOW })).toMatchObject({
      icon: "brain",
      title: "Thinking",
      detail: "",
      since: NOW,
    });
  });

  test("counts the tokens thought, when known", () => {
    expect(line({ type: "thinking", startedAt: NOW, tokens: 350 })?.detail).toBe("350 tokens");
    expect(line({ type: "thinking", startedAt: NOW, tokens: 1234 })?.detail).toBe("1.2k tokens");
  });

  test("names the file being written, the whole path on hover, and its lines", () => {
    expect(line(input({ path: "/work/日本/mock.html", lines: 1312 }))).toEqual({
      icon: "filePencil",
      title: "Writing mock.html",
      detail: "1,312 lines",
      hint: "/work/日本/mock.html",
      since: 90_000,
    });
    expect(line(input({ path: "C:\\work\\a.ts", lines: 1 }))).toMatchObject({
      title: "Writing a.ts",
      detail: "1 line",
    });
    expect(line(input({ path: "/work/a.ts" }))?.detail).toBe("");
  });

  test("a command being written has no name yet, only its lines", () => {
    expect(line(input({ name: "Bash", kind: "execute", lines: 86 }))).toMatchObject({
      icon: "terminal",
      title: "Writing a command",
      detail: "86 lines",
    });
  });

  test("any other input prepares the tool, an MCP one by its own name", () => {
    expect(
      line(input({ name: "mcp__adroit__start_session", kind: "other", lines: 4 })),
    ).toMatchObject({
      icon: "code",
      title: "Preparing start_session",
      detail: "",
      hint: "mcp__adroit__start_session",
    });
    expect(line(input({ name: "mcp__my_server__do__it", kind: "other" }))?.title).toBe(
      "Preparing do__it",
    );
    expect(line(input({ name: "Grep", kind: "search" }))).toMatchObject({
      icon: "search",
      title: "Preparing Grep",
    });
  });

  test("an edit of a file not yet known prepares the tool", () => {
    expect(line(input({}))?.title).toBe("Preparing Write");
  });

  test("what is written is told by its kind, never by its name", () => {
    expect(line(input({ name: "Bash", kind: "other" }))?.title).toBe("Preparing Bash");
  });
});
