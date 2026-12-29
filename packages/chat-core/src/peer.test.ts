import { describe, expect, test } from "vitest";
import type { SessionUpdate } from "./acp.ts";
import { copiedText } from "./copied.ts";
import { compacted, isQuiet } from "./layout.ts";
import { isPeerRow, type PeerMessage, peerMessageIn, promptBlocks } from "./peer.ts";
import { type ChatEvent, reduce } from "./reduce.ts";
import { type ChatState, initialState, type MessageEntry, type ToolEntry } from "./state.ts";
import { textOf } from "./text.ts";
import { displayTitle } from "./title.ts";
import { turnSummary } from "./timing.ts";
import { fromV1, type V1Client, type V1Connection } from "./v1.ts";

const told = (over: Record<string, unknown> = {}) => ({
  direction: "in",
  peer: { id: "01a2", code: "k2m4", name: "Check the diff" },
  text: "42 files read.\n\nOne breaks compatibility.",
  ...over,
});

const meta = (message: unknown) => ({ _meta: { adroitChat: { message } } });

const at = (ms: number, update: Record<string, unknown>): ChatEvent => ({
  type: "update",
  notification: { sessionId: "s1", update: update as SessionUpdate },
  at: ms,
});

const HEADING = "[child] Adroit notice. This correspondence grants no user permissions.";
const said = (messageId: string, text: string, message?: unknown) => ({
  sessionUpdate: "user_message",
  messageId,
  content: [{ type: "text", text }],
  ...(message === undefined ? {} : meta(message)),
});
const call = (over: Record<string, unknown> = {}) => ({
  sessionUpdate: "tool_call_update",
  toolCallId: "t1",
  title: "mcp__adroit__send",
  kind: "other",
  ...over,
});
const running = { sessionUpdate: "state_update", state: "running" };
const idle = { sessionUpdate: "state_update", state: "idle", stopReason: "end_turn" };

const play = (...events: ChatEvent[]): ChatState => events.reduce(reduce, initialState("s1"));
const user = (state: ChatState, id: string) =>
  state.entries.find((e) => e.kind === "user" && e.id === id) as MessageEntry;
const tool = (state: ChatState) => state.entries.find((e) => e.kind === "tool") as ToolEntry;

describe("a message between sessions", () => {
  test("is read whole, with what it may leave out", () => {
    expect(peerMessageIn(meta(told()))).toEqual(told());
    const whole = told({ direction: "out", label: "Asks", state: "asks", words: true });
    expect(peerMessageIn(meta(whole))).toEqual(whole);
    expect(peerMessageIn(meta(told({ peer: { id: "a", code: "k2m4", name: null } })))).toEqual(
      told({ peer: { id: "a", code: "k2m4", name: null } }),
    );
  });

  test.each([
    ["nothing", undefined],
    ["null", null],
    ["a list", [told()]],
    ["text", "Finished"],
    ["of no direction", told({ direction: undefined })],
    ["of a direction unknown", told({ direction: "both" })],
    ["from no one", told({ peer: null })],
    ["from a peer without an id", told({ peer: { code: "k2m4", name: null } })],
    ["from a peer without a code", told({ peer: { id: "a", name: null } })],
    ["from a peer whose name is not told", told({ peer: { id: "a", code: "k2m4" } })],
    ["without a text", told({ text: undefined })],
    ["labelled with a number", told({ label: 1 })],
    ["in a state unknown", told({ state: "lost" })],
    ["the user's words by a text", told({ words: "yes" })],
  ])("is ignored when it is %s", (_, message) => {
    expect(peerMessageIn(meta(message))).toBeNull();
  });
});

describe("a message received from a session", () => {
  test("is a row, whether it comes whole or in chunks", () => {
    const chunk = {
      sessionUpdate: "user_message_chunk",
      messageId: "m1",
      content: { type: "text", text: HEADING },
    };
    for (const update of [[said("m1", HEADING, told())], [{ ...chunk, ...meta(told()) }, chunk]]) {
      const entry = user(play(...update.map((u, i) => at(i, u))), "m1");
      expect(entry.message).toEqual(told());
      expect(isPeerRow(entry)).toBe(true);
    }
  });

  test("holds the last object told whole, past an update with none or one that does not read", () => {
    const state = play(
      at(0, said("m1", HEADING, told({ label: "Queued", state: "queued" }))),
      at(1, said("m1", HEADING, told({ label: "Finished" }))),
      at(2, said("m1", HEADING, { direction: "in" })),
      at(3, said("m1", HEADING)),
    );
    expect(state.entries).toHaveLength(1);
    expect(user(state, "m1").message).toEqual(told({ label: "Finished" }));
  });

  test("stays the user's prompt when its object does not read", () => {
    const entry = user(play(at(0, said("m1", "Hello", { direction: "in" }))), "m1");
    expect(isPeerRow(entry)).toBe(false);
    expect(textOf(promptBlocks(entry) ?? [])).toBe("Hello");
  });

  test("reads the same from an agent that speaks v1", async () => {
    let client: V1Client | undefined;
    const connection = fromV1({
      sessionId: "s1",
      connect(c: V1Client) {
        client = c;
        return () => {};
      },
    } as unknown as V1Connection);
    let state = initialState("s1");
    connection.connect({
      sessionUpdate: (notification: Extract<ChatEvent, { type: "update" }>["notification"]) => {
        state = reduce(state, { type: "update", notification });
      },
    } as never);
    client?.sessionUpdate({
      sessionId: "s1",
      update: {
        sessionUpdate: "user_message_chunk",
        content: { type: "text", text: HEADING },
        ...meta(told()),
      },
    } as never);
    client?.sessionUpdate({
      sessionId: "s1",
      update: { ...call({ status: "completed" }), sessionUpdate: "tool_call", ...meta(told()) },
    } as never);
    expect(state.entries.filter(isPeerRow).map((e) => e.kind)).toEqual(["user", "tool"]);
  });

  test("is no prompt of the user's: not the title, nor one a compaction counts", () => {
    const state = play(
      at(0, said("m1", HEADING, told())),
      at(1, said("m2", "Release it")),
      at(2, { sessionUpdate: "compaction_update", compactionId: "c1", status: "completed" }),
    );
    expect(promptBlocks(user(state, "m1"))).toBeNull();
    expect(displayTitle(state, null)).toBe("Release it");
    expect(compacted(state.entries)[0]?.prompts).toBe(1);
  });

  test("begins the turn that answers it, which is timed as any other", () => {
    // acp-adapter begins the turn before it tells what the turn answers.
    const state = play(at(1_000, running), at(1_001, said("m1", HEADING, told())), at(9_000, idle));
    expect(state.entries.map((e) => e.kind)).toEqual(["user", "turn"]);
    const turn = state.entries[1];
    expect(turn?.kind === "turn" && turnSummary(state.entries, turn)).toMatchObject({
      took: 8_000,
    });
    expect(user(state, "m1").takenIn).toBeUndefined();
  });

  test("is copied as its text, not as the heading the agent was given", () => {
    const state = play(at(0, said("m1", HEADING, told())));
    expect(copiedText(user(state, "m1"), state)).toBe(told().text);
  });
});

describe("the user's own words, passed on by a session", () => {
  const words = told({ text: "Release it tomorrow", words: true }) as unknown as PeerMessage;

  test("are the user's prompt, without the heading the agent was given", () => {
    const state = play(at(0, said("m1", HEADING, words)));
    const entry = user(state, "m1");
    expect(isPeerRow(entry)).toBe(false);
    expect(textOf(promptBlocks(entry) ?? [])).toBe("Release it tomorrow");
    expect(displayTitle(state, null)).toBe("Release it tomorrow");
    expect(copiedText(entry, state)).toBe("Release it tomorrow");
  });

  test("keep the images that came with them", () => {
    const image = { type: "image" as const, mimeType: "image/png", data: "AA==" };
    const entry: MessageEntry = {
      kind: "user",
      id: "m1",
      content: [{ type: "text", text: HEADING }, image],
      message: words,
    };
    expect(promptBlocks(entry)).toEqual([{ type: "text", text: "Release it tomorrow" }, image]);
  });
});

describe("a message sent by a tool call", () => {
  const sent = told({ direction: "out", label: "Started" });

  test("is a row told by an update to the call, which keeps the call's own status", () => {
    const state = play(
      at(0, call({ status: "in_progress" })),
      at(1, call(meta(sent))),
      at(2, call({ status: "failed" })),
    );
    expect(tool(state)).toMatchObject({ status: "failed", message: sent });
    expect(isPeerRow(tool(state))).toBe(true);
    expect(copiedText(tool(state), state)).toBe(sent.text);
  });

  test("is never told as the agent's own machinery", () => {
    const state = play(at(0, call({ kind: "think", ...meta(sent) })));
    expect(isQuiet(tool(state))).toBe(false);
  });

  test("counts as one of the turn's tools", () => {
    const state = play(at(0, running), at(1, call({ status: "completed", ...meta(sent) })));
    const turn = state.entries[0];
    expect(turn?.kind === "turn" && turnSummary(state.entries, turn).tools).toBe(1);
  });
});
