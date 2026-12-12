import { describe, expect, test } from "vitest";
import type { Transcript, TurnEntry } from "./state.ts";
import { turnStatus, turnUsage } from "./status.ts";

const turn = (over: Partial<TurnEntry>): TurnEntry => ({
  kind: "turn",
  id: "t1",
  outcome: "ended",
  stopReason: "end_turn",
  usage: null,
  error: null,
  thinkingTokens: null,
  ...over,
});

const transcript = (activity: string, ...turns: TurnEntry[]): Transcript => ({
  entries: turns,
  terminals: {},
  activity,
});

const usage = { inputTokens: 9100, outputTokens: 420, totalTokens: 9520 };

describe("how the session's work stands", () => {
  test("is working while the agent reports it running", () => {
    expect(turnStatus(transcript("running", turn({ outcome: "running" })))).toEqual({
      kind: "working",
    });
  });

  test("is waiting while the agent waits on the user", () => {
    expect(turnStatus(transcript("requires_action", turn({ outcome: "running" })))).toEqual({
      kind: "waiting",
    });
  });

  test("is failed, with why, when the last turn failed", () => {
    const error = {
      summary: "Internal error",
      code: -32603,
      message: "Internal error",
      data: null,
    };
    expect(turnStatus(transcript("idle", turn({ outcome: "failed", error })))).toEqual({
      kind: "failed",
      error,
    });
  });

  test("is interrupted when the last turn was cancelled", () => {
    expect(turnStatus(transcript("idle", turn({ outcome: "cancelled" })))).toEqual({
      kind: "interrupted",
    });
  });

  test("is stopped, with the agent's reason, when a turn ended short of its end", () => {
    expect(turnStatus(transcript("idle", turn({ stopReason: "max_tokens" })))).toEqual({
      kind: "stopped",
      reason: "max_tokens",
    });
  });

  test("is nothing to say when the last turn ended as it should, or none ran", () => {
    expect(turnStatus(transcript("idle", turn({})))).toBeNull();
    expect(turnStatus(transcript("idle", turn({ stopReason: null })))).toBeNull();
    expect(turnStatus(transcript("idle"))).toBeNull();
  });

  test("looks only at the latest turn", () => {
    expect(
      turnStatus(transcript("idle", turn({ outcome: "cancelled" }), turn({ id: "t2" }))),
    ).toBeNull();
  });
});

describe("the tokens the last turn took", () => {
  test("are its usage once it ended", () => {
    expect(turnUsage(transcript("idle", turn({ usage })))).toEqual(usage);
  });

  test("are none while it runs, or when it did not end", () => {
    expect(turnUsage(transcript("running", turn({ outcome: "running", usage })))).toBeNull();
    expect(turnUsage(transcript("idle", turn({ outcome: "cancelled", usage })))).toBeNull();
    expect(turnUsage(transcript("idle", turn({})))).toBeNull();
    expect(turnUsage(transcript("idle"))).toBeNull();
  });
});
