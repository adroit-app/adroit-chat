import { describe, expect, test } from "vitest";
import { earlierSteps, stepsShown } from "./subagent-row.ts";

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

  test("are none once it is done, its report standing in their place", () => {
    expect(stepsShown(steps, { running: false, all: false })).toEqual({ shown: [], earlier: 0 });
  });

  test("are every step once they are all opened, running or done", () => {
    expect(stepsShown(steps, { running: true, all: true })).toEqual({ shown: steps, earlier: 0 });
    expect(stepsShown(steps, { running: false, all: true })).toEqual({ shown: steps, earlier: 0 });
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
