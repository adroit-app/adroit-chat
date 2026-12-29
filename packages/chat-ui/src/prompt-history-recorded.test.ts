import { initialState, reduce } from "@adroit-app/chat-core";
import { expect, test } from "vitest";
import { promptTexts } from "./prompt-recall.ts";

test("history follows recorded messages through delayed insertion and retries", () => {
  for (const reportedFirst of [false, true]) {
    for (const retryId of ["a", "new-auth-retry"]) {
      let state = initialState("owned");
      const send = (id: string, text: string) => {
        state = reduce(state, {
          type: "prompt-sent",
          id,
          idempotencyKey: text,
          prompt: [{ type: "text", text }],
          at: 0,
        });
      };
      const report = (id: string, text: string) => {
        state = reduce(state, {
          type: "update",
          notification: {
            sessionId: "owned",
            update: {
              sessionUpdate: "user_message",
              messageId: id,
              content: [{ type: "text", text }],
            },
          },
        });
      };
      send("a", "A");
      state = reduce(state, {
        type: "prompt-failed",
        id: "a",
        error: { summary: "failed", code: null, message: "failed", data: null },
      });
      send("b", "B");
      expect(promptTexts(state.entries)).toEqual([]);
      if (reportedFirst) {
        report("b-recorded", "B");
        expect(promptTexts(state.entries)).toEqual(["B"]);
      }
      state = reduce(state, { type: "prompt-inserted", id: "b", messageId: "b-recorded" });
      expect(promptTexts(state.entries)).toEqual(["B"]);
      send(retryId, "A");
      expect(promptTexts(state.entries)).toEqual(["B"]);
      if (reportedFirst) {
        report("a-recorded", "A");
        expect(promptTexts(state.entries)).toEqual(["B", "A"]);
      }
      state = reduce(state, { type: "prompt-inserted", id: retryId, messageId: "a-recorded" });
      expect(promptTexts(state.entries)).toEqual(["B", "A"]);
      report("a-recorded", "A");
      expect(promptTexts(state.entries)).toEqual(["B", "A"]);
    }
  }
});

test("history leaves out what other sessions said, and holds the user's words they passed on", () => {
  const from = (text: string, words?: true) => ({
    direction: "in" as const,
    peer: { id: "01a2", code: "btaw", name: null },
    text,
    ...(words ? { words } : {}),
  });
  const entry = (id: string, message?: ReturnType<typeof from>) => ({
    kind: "user" as const,
    id,
    content: [{ type: "text" as const, text: `heading of ${id}` }],
    ...(message ? { message } : {}),
  });
  expect(
    promptTexts([entry("a"), entry("b", from("All checks pass")), entry("c", from("Ship", true))]),
  ).toEqual(["heading of a", "Ship"]);
});
