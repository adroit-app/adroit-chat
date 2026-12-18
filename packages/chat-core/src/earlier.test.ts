import { describe, expect, test } from "vitest";
import type { ContentBlock, SessionUpdate, UpdateSessionNotification } from "./acp.ts";
import { toldAfter } from "./earlier.ts";
import { type ChatEvent, reduce } from "./reduce.ts";
import { type ChatState, type Entry, initialState } from "./state.ts";

const SESSION = "s1";

const told = (update: SessionUpdate, sessionId = SESSION): UpdateSessionNotification => ({
  sessionId,
  update,
});

const event = (notification: UpdateSessionNotification): ChatEvent => ({
  type: "update",
  notification,
});

const text = (t: string): ContentBlock => ({ type: "text", text: t });

const play = (...events: ChatEvent[]): ChatState => events.reduce(reduce, initialState(SESSION));

const without = (entries: Entry[]) => entries.map(({ id: _, ...rest }) => rest);

const running = told({ sessionUpdate: "state_update", state: "running" });
const idle = told({ sessionUpdate: "state_update", state: "idle", stopReason: "end_turn" });
const user = (id: string, t: string) =>
  told({ sessionUpdate: "user_message_chunk", messageId: id, content: text(t) });
const said = (id: string, t: string) =>
  told({ sessionUpdate: "agent_message_chunk", messageId: id, content: text(t) });

describe("history told earlier than the rest", () => {
  test("stands where it would had it been told first", () => {
    const older = [user("u1", "Question 1."), running, said("a1", "Answer 1."), idle];
    const newer = [user("u2", "Question 2."), running, said("a2", "Answer 2."), idle];

    const state = toldAfter(SESSION, [older], newer.map(event));

    expect(without(state.entries)).toEqual(
      without(play(...[...older, ...newer].map(event)).entries),
    );
  });

  test("a message begun in it and continued after is one message", () => {
    const state = toldAfter(
      SESSION,
      [[running, said("a1", "Hello, ")]],
      [said("a1", "world."), idle].map(event),
    );

    const agent = state.entries.filter((e) => e.kind === "agent");
    expect(agent).toHaveLength(1);
    expect(agent[0]).toMatchObject({ content: [text("Hello, "), text("world.")] });
  });

  test("a tool call begun in it and finished after is one finished row, where it began", () => {
    const state = toldAfter(
      SESSION,
      [
        [
          running,
          told({
            sessionUpdate: "tool_call_update",
            toolCallId: "c1",
            title: "Read",
            status: "in_progress",
          }),
          said("a1", "Reading."),
        ],
      ],
      [
        told({ sessionUpdate: "tool_call_update", toolCallId: "c1", status: "completed" }),
        idle,
      ].map(event),
    );

    expect(state.entries.map((e) => e.kind)).toEqual(["turn", "tool", "agent"]);
    expect(state.entries[1]).toMatchObject({ title: "Read", status: "completed" });
    expect(state.entries[0]).toMatchObject({ outcome: "ended" });
  });

  test("a plan told after it stands over the one told in it", () => {
    const plan = (content: string) =>
      told({
        sessionUpdate: "plan_update",
        plan: {
          type: "items",
          planId: "p1",
          entries: [{ content, priority: "high", status: "pending" }],
        },
      });

    const state = toldAfter(SESSION, [[plan("old")]], [plan("new")].map(event));

    expect(state.plans.p1).toMatchObject({ entries: [{ content: "new" }] });
  });

  test("goes before every page told earlier still, the oldest first", () => {
    const state = toldAfter(
      SESSION,
      [[user("u2", "Second.")], [user("u1", "First.")]],
      [user("u3", "Third.")].map(event),
    );

    expect(state.entries.map((e) => e.id)).toEqual(["u1", "u2", "u3"]);
  });

  test("leaves the ids of what was told already as they were", () => {
    const newer = [running, said("a2", "Answer 2."), idle].map(event);
    const before = play(...newer).entries.map((e) => e.id);

    const once = toldAfter(SESSION, [[running, said("a1", "Answer 1."), idle]], newer);
    const twice = toldAfter(
      SESSION,
      [
        [running, said("a1", "Answer 1."), idle],
        [running, said("a0", "Answer 0."), idle],
      ],
      newer,
    );

    expect(once.entries.slice(-before.length).map((e) => e.id)).toEqual(before);
    expect(twice.entries.slice(-once.entries.length).map((e) => e.id)).toEqual(
      once.entries.map((e) => e.id),
    );
    expect(new Set(twice.entries.map((e) => e.id)).size).toBe(twice.entries.length);
  });

  test("a turn begun in it and shown already keeps the id it was shown with", () => {
    const blocked = told({ sessionUpdate: "state_update", state: "requires_action" });
    const newer = [blocked, said("a2", "Go on."), idle].map(event);
    const shown = play(...newer).entries.find((e) => e.kind === "turn")?.id;

    const once = toldAfter(SESSION, [[running, said("a1", "Begun.")]], newer);
    const twice = toldAfter(
      SESSION,
      [
        [running, said("a1", "Begun.")],
        [running, said("a0", "Earlier.")],
      ],
      newer,
    );

    expect(once.entries.filter((e) => e.kind === "turn").map((e) => e.id)).toEqual([shown]);
    expect(twice.entries.filter((e) => e.kind === "turn").map((e) => e.id)).toEqual([shown]);
  });

  test("a subagent's turn begun in it and shown already keeps its id too", () => {
    const sub = (update: SessionUpdate) => told(update, "s2");
    const newer = [
      sub({ sessionUpdate: "state_update", state: "running" }),
      sub({ sessionUpdate: "state_update", state: "idle", stopReason: "end_turn" }),
    ].map(event);
    const shown = play(...newer).subagents.s2?.entries.find((e) => e.kind === "turn")?.id;

    const state = toldAfter(
      SESSION,
      [[sub({ sessionUpdate: "state_update", state: "running" })]],
      newer,
    );

    expect(state.subagents.s2?.entries.filter((e) => e.kind === "turn").map((e) => e.id)).toEqual([
      shown,
    ]);
  });
});
