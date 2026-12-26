import { describe, expect, test } from "vitest";
import { earlierSteps, standing, stepsShown, subagentState } from "./subagent-row.ts";

const steps = ["read", "edit", "build", "test", "lint"];

describe("the steps under a subagent's row", () => {
  test("are its latest three while it runs, the earlier ones counted", () => {
    expect(stepsShown(steps, { running: true, all: false })).toEqual({
      shown: ["build", "test", "lint"],
      earlier: 2,
    });
  });

  test("are all it has taken while it runs with three or fewer", () => {
    expect(stepsShown(["read", "edit"], { running: true, all: false })).toEqual({
      shown: ["read", "edit"],
      earlier: 0,
    });
  });

  test("are every step once they are all opened while it runs", () => {
    expect(stepsShown(steps, { running: true, all: true })).toEqual({ shown: steps, earlier: 0 });
  });

  test("are none once it is done, opened or not: its sheet holds them", () => {
    expect(stepsShown(steps, { running: false, all: false })).toEqual({ shown: [], earlier: 0 });
    expect(stepsShown(steps, { running: false, all: true })).toEqual({ shown: [], earlier: 0 });
  });
});

describe("the count of earlier steps", () => {
  test("names one step", () => {
    expect(earlierSteps(1)).toBe("1 earlier step");
  });

  test("names several steps", () => {
    expect(earlierSteps(4)).toBe("4 earlier steps");
  });
});

describe("how a subagent stands", () => {
  test("runs while its session works", () => {
    expect(
      subagentState({ working: true, starter: "completed", outcome: "failed", cutOff: false }),
    ).toBe("running");
  });

  test("runs, before its session is known, while the call that started it runs", () => {
    expect(
      subagentState({ working: null, starter: "in_progress", outcome: null, cutOff: false }),
    ).toBe("running");
  });

  test("failed when its last turn failed or the call that started it did", () => {
    expect(
      subagentState({ working: false, starter: "completed", outcome: "failed", cutOff: false }),
    ).toBe("failed");
    expect(subagentState({ working: false, starter: "failed", outcome: null, cutOff: false })).toBe(
      "failed",
    );
  });

  test("was cut off when the connection closed on it, whatever its last turn says", () => {
    const at = { working: false, starter: "completed", cutOff: true };
    expect(subagentState({ ...at, outcome: "failed" })).toBe("ended");
    expect(subagentState({ ...at, outcome: null })).toBe("ended");
  });

  test("was cut off when its session never came to be known and its call was cancelled", () => {
    expect(
      subagentState({ working: null, starter: "cancelled", outcome: null, cutOff: false }),
    ).toBe("ended");
  });

  test("is done otherwise", () => {
    expect(subagentState({ working: false, starter: null, outcome: "ended", cutOff: false })).toBe(
      "done",
    );
  });
});

describe("the word the sheet's header says of a subagent", () => {
  test("names each way it can stand", () => {
    expect((["running", "done", "failed", "ended"] as const).map(standing)).toEqual([
      "Running",
      "Finished",
      "Failed",
      "Cut off",
    ]);
  });
});
