import { expect, test } from "vitest";
import { PromptRecall, promptTexts } from "./prompt-recall.ts";

test("recalling prompts returns to the exact unfinished text without wrapping", () => {
  const recall = new PromptRecall();
  const history = ["first", "second\n日本語"];
  expect(recall.previous(" unfinished\n ", history)).toBe("second\n日本語");
  expect(recall.previous("second\n日本語", history)).toBe("first");
  expect(recall.previous("first", history)).toBeUndefined();
  expect(recall.next()).toBe("second\n日本語");
  expect(recall.next()).toBe(" unfinished\n ");
  expect(recall.next()).toBeUndefined();
});

test("an incoming prompt does not move a history selection already being browsed", () => {
  const recall = new PromptRecall();
  expect(recall.previous("unfinished", ["first", "second"])).toBe("second");
  expect(recall.previous("second", ["first", "second", "arrived meanwhile"])).toBe("first");
  expect(recall.next()).toBe("second");
  expect(recall.next()).toBe("unfinished");
});

test("editing a recalled prompt makes that edit the unfinished text on the next browse", () => {
  const recall = new PromptRecall();
  expect(recall.previous("original draft", ["sent"])).toBe("sent");
  recall.reset();
  expect(recall.previous("sent with edits", ["sent"])).toBe("sent");
  expect(recall.next()).toBe("sent with edits");
});

test("an empty history leaves the draft alone", () => {
  const recall = new PromptRecall();
  expect(recall.previous("unfinished", [])).toBeUndefined();
  expect(recall.next()).toBeUndefined();
});

test("browsing is active until the unfinished draft is restored", () => {
  const recall = new PromptRecall();
  expect(recall.active).toBe(false);
  recall.previous("unfinished", ["sent"]);
  expect(recall.active).toBe(true);
  recall.next();
  expect(recall.active).toBe(false);
});

test("only the text of root user messages is recalled, without recreating attachments", () => {
  expect(
    promptTexts([
      {
        kind: "user",
        id: "one",
        content: [
          { type: "text", text: " first\n" },
          { type: "text", text: "second " },
        ],
      },
      { kind: "agent", id: "answer", content: [{ type: "text", text: "not a prompt" }] },
      {
        kind: "session-message",
        id: "peer",
        senderSessionId: "other",
        recipientSessionId: "root",
        content: [{ type: "text", text: "not a user prompt" }],
      },
      {
        kind: "user",
        id: "image",
        content: [{ type: "image", mimeType: "image/png", data: "owned" }],
      },
      { kind: "user", id: "two", content: [{ type: "text", text: "last" }] },
    ]),
  ).toEqual([" first\nsecond ", "last"]);
});
