import { describe, expect, test } from "vitest";
import { formatClock } from "@adroit-app/chat-core";
import { backgroundEndLine, promptClock, sessionMark, subagentTimes, turnLine } from "./times.ts";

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

describe("the line under a finished turn", () => {
  const ended = Date.UTC(2026, 11, 1, 15, 26, 12);

  test("says how long it took, how many tools it ran, and when it ended", () => {
    expect(turnLine({ took: 362_000, tools: 3, endedAt: ended })).toEqual([
      "Took 6m 02s",
      "3 tools",
      formatClock(ended),
    ]);
  });

  test("names one tool, and leaves the count out when it ran none", () => {
    expect(turnLine({ took: 6_000, tools: 1, endedAt: ended })).toEqual([
      "Took 6s",
      "1 tool",
      formatClock(ended),
    ]);
    expect(turnLine({ took: 6_000, tools: 0, endedAt: ended })).toEqual([
      "Took 6s",
      formatClock(ended),
    ]);
  });

  test("leaves out a time it does not know", () => {
    expect(turnLine({ took: null, tools: 2, endedAt: ended })).toEqual([
      "2 tools",
      formatClock(ended),
    ]);
  });

  test("is none for a turn with no time at all, as one replayed without times", () => {
    expect(turnLine({ took: null, tools: 4, endedAt: null })).toBeNull();
  });
});

describe("what a session's head says of it", () => {
  const now = Date.UTC(2026, 11, 1, 9, 0, 0);
  const since = now - 72_000;

  test.each([
    ["working", "Working", "run", "loader"],
    ["compacting", "Compacting", "run", "loader"],
    ["needs-you", "Needs you", "wait", "bell"],
  ] as const)("while %s, it counts on from when it began", (phase, word, tone, glyph) => {
    expect(sessionMark({ phase, since, background: 0 }, now)).toEqual({
      word,
      tone,
      glyph,
      elapsed: "1m 12s",
    });
  });

  test("on the user's turn, it counts nothing", () => {
    expect(sessionMark({ phase: "your-turn", since, background: 0 }, now)).toEqual({
      word: "Your turn",
      tone: null,
      glyph: "circle",
      elapsed: null,
    });
  });

  test("without a time to count from, it says no time", () => {
    expect(sessionMark({ phase: "working", since: null, background: 0 }, now).elapsed).toBeNull();
  });
});

describe("a subagent's times", () => {
  const now = Date.UTC(2026, 11, 1, 9, 0, 0);
  const startedAt = now - 250_000;

  test("count on from when it started while it runs", () => {
    expect(subagentTimes({ startedAt, endedAt: null, agent: true }, now, true)).toEqual({
      elapsed: "4m 10s",
      started: formatClock(startedAt),
    });
  });

  test("are how long it ran once it is done", () => {
    const endedAt = startedAt + 362_000;
    expect(subagentTimes({ startedAt, endedAt, agent: false }, now, false).elapsed).toBe("6m 02s");
  });

  test("tell no length once it is over with no known end, only when it started", () => {
    expect(subagentTimes({ startedAt, endedAt: null, agent: true }, now, false)).toEqual({
      elapsed: null,
      started: formatClock(startedAt),
    });
  });

  test("are none when it was not timed, or its start is not known", () => {
    expect(subagentTimes(undefined, now, true)).toEqual({ elapsed: null, started: null });
    expect(subagentTimes({ startedAt: null, endedAt: now, agent: true }, now, false)).toEqual({
      elapsed: null,
      started: null,
    });
  });
});

describe("the line where background work finished", () => {
  const ended = Date.UTC(2026, 11, 1, 15, 26, 12);

  test("says it finished, how long it ran and when", () => {
    expect(
      backgroundEndLine({ name: "chat-ui", state: "done", elapsed: 362_000, endedAt: ended }),
    ).toEqual(["finished in the background", "6m 02s", formatClock(ended)]);
  });

  test("says it failed, and leaves out what is not known", () => {
    expect(
      backgroundEndLine({ name: "just ci", state: "failed", elapsed: null, endedAt: null }),
    ).toEqual(["failed in the background"]);
  });

  test("says it was cut off, not that it finished", () => {
    expect(
      backgroundEndLine({ name: "just ci", state: "ended", elapsed: null, endedAt: null }),
    ).toEqual(["cut off when the session closed"]);
  });
});
