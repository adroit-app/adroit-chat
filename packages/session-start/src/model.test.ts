import { describe, expect, test } from "vitest";
import { type StartAgent, startChoice } from "./model.ts";

const AGENTS: StartAgent[] = [
  { id: "claude", label: "Claude Code", resume: "Session to continue" },
  { id: "acp", label: "Another ACP agent", command: true },
];

describe("startChoice", () => {
  test("is the agent, the folder and the session to continue, trimmed", () => {
    expect(
      startChoice(AGENTS, { agent: "claude", cwd: " /work/app ", resume: " s1 ", command: "x" }),
    ).toEqual({
      choice: { agent: "claude", cwd: "/work/app", resume: "s1", command: null },
      problem: null,
    });
  });

  test("leaves out a session to continue that is empty", () => {
    expect(
      startChoice(AGENTS, { agent: "claude", cwd: "/w", resume: "  ", command: "" }).choice,
    ).toEqual({ agent: "claude", cwd: "/w", resume: null, command: null });
  });

  test("takes the command of an agent that needs one, and says when it is missing", () => {
    expect(
      startChoice(AGENTS, { agent: "acp", cwd: "/w", resume: "", command: " gemini --acp " })
        .choice,
    ).toEqual({ agent: "acp", cwd: "/w", resume: null, command: "gemini --acp" });
    expect(startChoice(AGENTS, { agent: "acp", cwd: "/w", resume: "", command: " " })).toEqual({
      choice: null,
      problem: "Write the command that starts the agent",
    });
  });

  test("says what is missing: an agent, or a folder", () => {
    expect(startChoice(AGENTS, { agent: null, cwd: "/w", resume: "", command: "" }).problem).toBe(
      "Choose an agent",
    );
    expect(startChoice(AGENTS, { agent: "gone", cwd: "/w", resume: "", command: "" }).problem).toBe(
      "Choose an agent",
    );
    expect(
      startChoice(AGENTS, { agent: "claude", cwd: " ", resume: "", command: "" }).problem,
    ).toBe("Choose the folder the agent works in");
  });
});
