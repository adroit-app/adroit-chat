import type { Progress } from "@adroit-app/chat-core";
import { describe, expect, test } from "vitest";
import { barShares, failuresUnnamed, handledText, silentFor } from "./progress-row.ts";

const progress = (over: Partial<Progress> = {}): Progress => ({
  done: 312,
  failed: 0,
  total: 840,
  now: null,
  failures: [],
  at: 0,
  stopped: false,
  ...over,
});

describe("the bar of a progress row", () => {
  test("has a share for what succeeded and one for what failed after it", () => {
    expect(barShares(progress({ done: 420, failed: 210 }))).toEqual({ done: 0.5, failed: 0.25 });
  });

  test("has no shares without a total", () => {
    expect(barShares(progress({ total: null }))).toBeNull();
  });

  test("never runs past its end when more was handled than there was said to be", () => {
    expect(barShares(progress({ done: 6, failed: 6, total: 10 }))).toEqual({
      done: 0.6,
      failed: 0.4,
    });
    expect(barShares(progress({ done: 20, failed: 6, total: 10 }))).toEqual({ done: 1, failed: 0 });
  });
});

describe("what a screen reader is told of the bar", () => {
  test("is how many are handled of how many, and how many failed", () => {
    expect(handledText(progress())).toBe("312 of 840");
    expect(handledText(progress({ done: 498, failed: 12 }))).toBe("510 of 840, 12 failed");
    expect(handledText(progress({ done: 1_204, total: null }))).toBe("1,204");
  });
});

describe("how long a row has been silent", () => {
  test("is told in whole minutes, then hours", () => {
    expect(silentFor(120_000)).toBe("No update for 2m");
    expect(silentFor(179_999)).toBe("No update for 2m");
    expect(silentFor(180_000)).toBe("No update for 3m");
    expect(silentFor(3_725_000)).toBe("No update for 1h 02m");
  });
});

describe("the end of a list of failures", () => {
  test("counts those whose names were not told", () => {
    expect(failuresUnnamed(progress({ failed: 2, failures: ["a", "b"] }))).toBeNull();
    expect(failuresUnnamed(progress({ failed: 102, failures: ["a", "b"] }))).toBe("and 100 more");
    expect(failuresUnnamed(progress({ failed: 3 }))).toBe("3 failed, their names not told");
  });

  test("says that nothing failed when nothing did", () => {
    expect(failuresUnnamed(progress())).toBe("Nothing failed");
  });
});
