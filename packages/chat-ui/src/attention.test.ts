import { describe, expect, test } from "vitest";
import { type ComposerCue, composerCue } from "./attention.ts";

const yourTurn = { ready: true, working: false, asking: false, sending: false };

describe("composerCue", () => {
  test("breathes when the session is ready and waits on what the user writes", () => {
    expect(composerCue(yourTurn)).toBe("awaiting");
  });

  test("orbits while the agent works", () => {
    expect(composerCue({ ...yourTurn, working: true })).toBe("busy");
  });

  test.each<[string, Partial<typeof yourTurn>, ComposerCue]>([
    ["before the session is ready", { ready: false }, "still"],
    [
      "while an ask or a sign-in waits for an answer, which breathes instead",
      { asking: true },
      "still",
    ],
    ["while a prompt is on its way to an idle agent", { sending: true }, "still"],
    ["while the agent works, even with an ask open", { working: true, asking: true }, "busy"],
  ])("does not breathe %s", (_, change, cue) => {
    expect(composerCue({ ...yourTurn, ...change })).toBe(cue);
  });
});
