import { describe, expect, test } from "vitest";
import { deliveryOf, emptyCompletionText, movedSelection, placeholderOf } from "./composer.ts";

describe("the composer's placeholder", () => {
  test("names the completions there are", () => {
    expect(placeholderOf(false, ["/"], null)).toBe("Ask anything, / for commands");
    expect(placeholderOf(false, ["/", "@"], null)).toBe(
      "Ask anything, / for commands, @ for files",
    );
  });

  test("says a prompt written while the agent works waits for it", () => {
    expect(placeholderOf(true, ["/"], null)).toBe("Write on; the agent takes it in when it can");
  });

  test("names the send key, as the keymap spells it", () => {
    expect(placeholderOf(false, ["/"], "Cmd+Enter")).toBe(
      "Ask anything, / for commands · Cmd+Enter sends",
    );
    expect(placeholderOf(true, ["/"], "Enter")).toBe(
      "Write on; the agent takes it in when it can · Enter sends",
    );
  });
});

describe("the delivery the send key sends with", () => {
  test("is the one chosen while the agent works and can steer", () => {
    expect(deliveryOf("steer", { working: true, canSteer: true })).toBe("steer");
    expect(deliveryOf("after", { working: true, canSteer: true })).toBe("after");
  });

  test("is after this turn when there is no turn to steer", () => {
    expect(deliveryOf("steer", { working: false, canSteer: false })).toBe("after");
    expect(deliveryOf("steer", { working: true, canSteer: false })).toBe("after");
  });
});

describe("what an empty completion list says", () => {
  test("that it is still looking, while it is", () => {
    expect(emptyCompletionText({ loading: true, commands: true, reported: false })).toBe(
      "Looking…",
    );
  });

  test("that the agent has sent no commands, when it has sent no list at all", () => {
    expect(emptyCompletionText({ loading: false, commands: true, reported: false })).toBe(
      "No commands from the agent yet",
    );
  });

  test("that none match, when the agent's list has none that start so", () => {
    expect(emptyCompletionText({ loading: false, commands: true, reported: true })).toBe(
      "No matching commands",
    );
  });

  test("that nothing matches, for a host's own completion", () => {
    expect(emptyCompletionText({ loading: false, commands: false, reported: true })).toBe(
      "No matches",
    );
  });
});

describe("moving through a completion list", () => {
  const key = (k: string, ctrl = false) => ({ key: k, ctrlKey: ctrl });

  test("down and Ctrl+N go to the next item, from the last back to the first", () => {
    expect(movedSelection(0, 5, key("ArrowDown"))).toBe(1);
    expect(movedSelection(4, 5, key("n", true))).toBe(0);
  });

  test("up and Ctrl+P go to the one before, from the first round to the last", () => {
    expect(movedSelection(2, 5, key("ArrowUp"))).toBe(1);
    expect(movedSelection(0, 5, key("p", true))).toBe(4);
  });

  test("a page moves by a page, stopping at either end", () => {
    expect(movedSelection(0, 30, key("PageDown"))).toBe(8);
    expect(movedSelection(27, 30, key("PageDown"))).toBe(29);
    expect(movedSelection(3, 30, key("PageUp"))).toBe(0);
  });

  test("Home and End go to the first and the last", () => {
    expect(movedSelection(7, 30, key("Home"))).toBe(0);
    expect(movedSelection(7, 30, key("End"))).toBe(29);
  });

  test("any other key does not move it", () => {
    expect(movedSelection(3, 30, key("a"))).toBeNull();
  });
});
