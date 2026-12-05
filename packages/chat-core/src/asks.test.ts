import { describe, expect, test } from "vitest";
import { askRecord, askSubject, askTool, openAsks, reasonOf, waitingTools } from "./asks.ts";
import type { RequestPermissionRequest } from "./acp.ts";
import { reduce } from "./reduce.ts";
import { type AskEntry, type ChatState, initialState } from "./state.ts";

const OPTIONS = [
  { optionId: "once", name: "Allow once", kind: "allow_once" },
  { optionId: "reject", name: "Reject", kind: "reject_once" },
] as const;

function command(cmd: string): RequestPermissionRequest {
  return {
    sessionId: "s1",
    title: `Run ${cmd}?`,
    subject: { type: "command", command: cmd, cwd: "/w" },
    options: [...OPTIONS],
  } as unknown as RequestPermissionRequest;
}

function onTool(id: string, title: string): RequestPermissionRequest {
  return {
    sessionId: "s1",
    title,
    subject: {
      type: "tool_call",
      toolCall: { toolCallId: id, title, rawInput: { command: "ls -la" } },
    },
    options: [...OPTIONS],
  } as unknown as RequestPermissionRequest;
}

function asked(...requests: RequestPermissionRequest[]): ChatState {
  return requests.reduce(
    (state, request, n) => reduce(state, { type: "permission-asked", id: `ask-${n}`, request }),
    initialState("s1"),
  );
}

describe("openAsks", () => {
  test("are the asks not answered yet, in the order they came", () => {
    const state = asked(command("a"), command("b"), command("c"));
    const answered = reduce(state, {
      type: "permission-answered",
      id: "ask-1",
      outcome: { outcome: "selected", optionId: "once" },
    });
    expect(openAsks(answered).map((a) => a.id)).toEqual(["ask-0", "ask-2"]);
  });

  test("a session with no asks has none open", () => {
    expect(openAsks(initialState("s1"))).toEqual([]);
  });
});

describe("askSubject", () => {
  test("is the command a permission is about", () => {
    const state = asked(command("rm -rf dist"));
    expect(askSubject(openAsks(state)[0] as AskEntry, state)).toBe("rm -rf dist");
  });

  test("is the line of the tool call a permission is about", () => {
    const state = asked(onTool("t1", "List the files"));
    expect(askSubject(openAsks(state)[0] as AskEntry, state)).toBe("ls -la");
  });
});

describe("waitingTools", () => {
  test("are the tool calls open permission asks are about", () => {
    const state = asked(onTool("t1", "List"), command("x"));
    expect(waitingTools(state)).toEqual(new Set(["t1"]));
  });

  test("a command ask names its tool call too", () => {
    const request = command("rm -rf dist");
    (request.subject as { toolCallId?: string }).toolCallId = "rm";
    expect(waitingTools(asked(request))).toEqual(new Set(["rm"]));
  });
});

describe("askRecord", () => {
  const answer = (outcome: Record<string, unknown>) => {
    const state = reduce(asked(command("rm -rf dist")), {
      type: "permission-answered",
      id: "ask-0",
      outcome: outcome as never,
    });
    return askRecord(state.entries.find((e) => e.kind === "ask") as AskEntry, state);
  };

  test("an allowed permission names the option and what it allowed", () => {
    expect(answer({ outcome: "selected", optionId: "once" })).toBe("Allow once · rm -rf dist");
  });

  test("a rejection with a reason gives the reason", () => {
    expect(
      answer({ outcome: "selected", optionId: "reject", _meta: { reason: "use git clean" } }),
    ).toBe("Reject: use git clean · rm -rf dist");
  });

  test("a cancelled permission says so", () => {
    expect(answer({ outcome: "cancelled" })).toBe("Cancelled · rm -rf dist");
  });

  test("an answered form lists what was sent", () => {
    const state = reduce(
      reduce(initialState("s1"), {
        type: "elicitation-asked",
        id: "e1",
        request: { sessionId: "s1", mode: "form", message: "Which?" } as never,
      }),
      {
        type: "elicitation-answered",
        id: "e1",
        response: { action: "accept", content: { db: "postgres", flags: ["a", "b"] } } as never,
      },
    );
    expect(askRecord(state.entries[0] as never, state)).toBe("Sent — db: postgres · flags: a, b");
  });
});

describe("reasonOf", () => {
  test("is the reason a permission answer carries", () => {
    expect(reasonOf({ outcome: "selected", optionId: "r", _meta: { reason: "no" } })).toBe("no");
    expect(reasonOf({ outcome: "cancelled" })).toBeNull();
  });
});

describe("an answered form", () => {
  const form = (toolCallId?: string) =>
    reduce(
      reduce(initialState("s1"), {
        type: "elicitation-asked",
        id: "e1",
        request: {
          sessionId: "s1",
          mode: "form",
          message: "Which?",
          ...(toolCallId ? { toolCallId } : {}),
          requestedSchema: {
            type: "object",
            properties: { q0: { type: "string", title: "Scope", description: "Which scope?" } },
          },
        } as never,
      }),
      {
        type: "elicitation-answered",
        id: "e1",
        response: { action: "accept", content: { q0: "whole repo" } } as never,
      },
    );

  test("is recorded by its questions' titles, never their field ids", () => {
    const state = form();
    expect(askRecord(state.entries[0] as AskEntry, state)).toBe("Sent — Scope: whole repo");
  });

  test("asked for a tool call belongs to that call", () => {
    expect(askTool(form("t9").entries[0] as AskEntry)).toBe("t9");
  });
});
