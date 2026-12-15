import { describe, expect, test } from "vitest";
import {
  answeredForm,
  askRecord,
  askSubject,
  askFor,
  askIndex,
  askTool,
  openAsks,
  reasonOf,
  waitingTools,
} from "./asks.ts";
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

  test("is the tool call of the session that asked, when a subagent's call has a parent's id", () => {
    const parent = asked(onTool("c1", "List"));
    const child = {
      ...onTool("c1", "Remove"),
      sessionId: "child",
      subject: {
        type: "tool_call",
        toolCall: { toolCallId: "c1", title: "Remove", rawInput: { command: "rm -rf out" } },
      },
    } as unknown as RequestPermissionRequest;
    const state = reduce(parent, { type: "permission-asked", id: "ask-child", request: child });
    const ask = openAsks(state).find((a) => a.id === "ask-child") as AskEntry;
    expect(askSubject(ask, state)).toBe("rm -rf out");
    // The parent's call keeps what it was.
    const parentTool = state.entries.find((e) => e.kind === "tool" && e.id === "c1");
    expect((parentTool as { title: string }).title).toBe("List");
    const childTool = state.subagents.child?.entries.find(
      (e) => e.kind === "tool" && e.id === "c1",
    );
    expect((childTool as { title: string } | undefined)?.title).toBe("Remove");
  });
});

describe("waitingTools", () => {
  test("are the tool calls open permission asks are about", () => {
    const state = asked(onTool("t1", "List"), command("x"));
    expect(waitingTools(state)).toEqual(new Set(["t1"]));
  });

  test("leave out a tool call whose ask the agent no longer waits on", () => {
    const state = reduce(asked(onTool("t1", "List")), { type: "ask-withdrawn", id: "ask-0" });
    expect(waitingTools(state)).toEqual(new Set());
  });

  test("are the session's own: a subagent's ask on a call with a parent's id waits only there", () => {
    const parent = reduce(
      reduce(initialState("s1"), {
        type: "update",
        notification: {
          sessionId: "s1",
          update: {
            sessionUpdate: "tool_call",
            toolCallId: "c1",
            title: "List",
            status: "pending",
          },
        } as never,
      }),
      {
        type: "permission-asked",
        id: "ask-child",
        request: { ...onTool("c1", "Remove"), sessionId: "child" },
      },
    );
    expect(waitingTools(parent)).toEqual(new Set());
    expect(waitingTools(parent, "child")).toEqual(new Set(["c1"]));
    expect(askFor(parent, "s1", "c1")).toBeNull();
    expect(askFor(parent, "child", "c1")?.id).toBe("ask-child");
  });

  test("a command ask names its tool call too", () => {
    const request = command("rm -rf dist");
    (request.subject as { toolCallId?: string }).toolCallId = "rm";
    expect(waitingTools(asked(request))).toEqual(new Set(["rm"]));
  });
});

describe("askIndex", () => {
  /** A parent with an answered and an open ask on its calls, and a subagent's ask on a call with a parent's id. */
  function mixed(): ChatState {
    const state = asked(onTool("t1", "List"), onTool("t2", "Read"), onTool("t1", "List again"));
    const answered = reduce(state, {
      type: "permission-answered",
      id: "ask-0",
      outcome: { outcome: "selected", optionId: "once" },
    });
    return reduce(answered, {
      type: "permission-asked",
      id: "ask-child",
      request: { ...onTool("t2", "Remove"), sessionId: "child" },
    });
  }

  test("finds what waitingTools and askFor find, for each session", () => {
    const state = mixed();
    const index = askIndex(state);
    for (const session of ["s1", "child", "other"]) {
      expect(new Set(index.waiting(session))).toEqual(waitingTools(state, session));
      for (const tool of ["t1", "t2", "t3"]) {
        expect(index.askFor(session, tool)).toBe(askFor(state, session, tool));
      }
    }
  });

  test("reads each entry once, however many tool calls are looked up", () => {
    const state = mixed();
    let reads = 0;
    const entries = new Proxy(state.entries, {
      get(target, key, receiver) {
        if (typeof key === "string" && /^\d+$/.test(key)) reads++;
        return Reflect.get(target, key, receiver);
      },
    });
    const index = askIndex({ ...state, entries });
    for (let n = 0; n < 50; n++) {
      index.waiting("s1");
      index.askFor("s1", `t${n}`);
    }
    expect(reads).toBe(state.entries.length);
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

  test("an ask the agent no longer waits on says so", () => {
    const state = reduce(asked(command("rm -rf dist")), { type: "ask-withdrawn", id: "ask-0" });
    expect(askRecord(state.entries.find((e) => e.kind === "ask") as AskEntry, state)).toBe(
      "No longer asked · rm -rf dist",
    );
  });

  test("a form the agent no longer waits on says only that", () => {
    const state = reduce(
      reduce(initialState("s1"), {
        type: "elicitation-asked",
        id: "e1",
        request: { sessionId: "s1", mode: "form", message: "Which?" } as never,
      }),
      { type: "ask-withdrawn", id: "e1" },
    );
    expect(askRecord(state.entries[0] as AskEntry, state)).toBe("No longer asked");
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

describe("answeredForm", () => {
  const schema = {
    type: "object",
    properties: {
      base: { type: "string", title: "Base branch" },
      title: { type: "string", title: "Title", description: "Shown at the top" },
      draft: { type: "boolean", title: "Open as draft" },
      count: { type: "integer", title: "Count" },
      reviewers: {
        type: "array",
        title: "Reviewers",
        items: {
          anyOf: [
            { const: "a", title: "Alice" },
            { const: "b", title: "Bob" },
          ],
        },
      },
      priority: {
        type: "string",
        title: "Priority",
        oneOf: [
          { const: "low", title: "Low" },
          { const: "high", title: "High" },
        ],
      },
    },
    required: ["base"],
  };
  const answered = (response: Record<string, unknown>) => {
    const state = reduce(
      reduce(initialState("s1"), {
        type: "elicitation-asked",
        id: "e1",
        request: {
          sessionId: "s1",
          mode: "form",
          message: "How?",
          requestedSchema: schema,
        } as never,
      }),
      { type: "elicitation-answered", id: "e1", response: response as never },
    );
    return answeredForm(state.entries[0] as AskEntry);
  };

  test("is none for a form the agent no longer waits on: nothing was answered", () => {
    const state = reduce(
      reduce(initialState("s1"), {
        type: "elicitation-asked",
        id: "e1",
        request: {
          sessionId: "s1",
          mode: "form",
          message: "How?",
          requestedSchema: schema,
        } as never,
      }),
      { type: "ask-withdrawn", id: "e1" },
    );
    expect(answeredForm(state.entries[0] as AskEntry)).toBeNull();
  });

  test("lays each field out as it was asked, with what was entered", () => {
    const form = answered({
      action: "accept",
      content: { base: "main", draft: true, count: 3, reviewers: ["b"], priority: "high" },
    });
    expect(form).toEqual({
      message: "How?",
      action: "accept",
      fields: [
        {
          label: "Base branch",
          description: null,
          required: true,
          kind: "text",
          options: [],
          value: "main",
        },
        {
          label: "Title",
          description: "Shown at the top",
          required: false,
          kind: "text",
          options: [],
          value: null,
        },
        {
          label: "Open as draft",
          description: null,
          required: false,
          kind: "boolean",
          options: [],
          value: true,
        },
        {
          label: "Count",
          description: null,
          required: false,
          kind: "number",
          options: [],
          value: 3,
        },
        {
          label: "Reviewers",
          description: null,
          required: false,
          kind: "choices",
          options: [
            { value: "a", label: "Alice" },
            { value: "b", label: "Bob" },
          ],
          value: ["b"],
        },
        {
          label: "Priority",
          description: null,
          required: false,
          kind: "choice",
          options: [
            { value: "low", label: "Low" },
            { value: "high", label: "High" },
          ],
          value: "high",
        },
      ],
    });
  });

  test("a declined or cancelled form keeps its fields and enters nothing", () => {
    const form = answered({ action: "decline" });
    expect(form?.action).toBe("decline");
    expect(form?.fields.every((f) => f.value === null)).toBe(true);
    expect(answered({ action: "cancel" })?.action).toBe("cancel");
  });
});
