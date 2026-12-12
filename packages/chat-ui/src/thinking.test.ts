import { describe, expect, test } from "vitest";
import { thinkingOpen } from "./thinking.ts";

describe("thinkingOpen", () => {
  test("is open while the agent is still thinking it", () => {
    expect(thinkingOpen({ running: true, foldThinking: false, chosen: undefined })).toBe(true);
  });

  test("folds itself once the thinking is done", () => {
    expect(thinkingOpen({ running: false, foldThinking: false, chosen: undefined })).toBe(false);
  });

  test("starts folded even while running when the host folds thinking", () => {
    expect(thinkingOpen({ running: true, foldThinking: true, chosen: undefined })).toBe(false);
  });

  test.each([
    { running: true, foldThinking: false, chosen: false },
    { running: false, foldThinking: false, chosen: true },
    { running: false, foldThinking: true, chosen: true },
    { running: true, foldThinking: true, chosen: false },
  ])("keeps what the user chose: $chosen while running is $running", (state) => {
    expect(thinkingOpen(state)).toBe(state.chosen);
  });
});
