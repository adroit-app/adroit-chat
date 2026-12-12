import { describe, expect, test } from "vitest";
import { promptClock } from "./times.ts";

const at = (iso: string) => new Date(iso).getTime();

describe("the time at a prompt's corner", () => {
  test("is the hour and minute it was taken at, whoever timed it", () => {
    const time = at("2026-12-01T15:21:40");
    expect(promptClock({ time, agent: true })).toBe("15:21");
    expect(promptClock({ time, agent: false })).toBe("15:21");
  });

  test("is none for a prompt replayed without a time", () => {
    expect(promptClock(undefined)).toBeNull();
  });
});
