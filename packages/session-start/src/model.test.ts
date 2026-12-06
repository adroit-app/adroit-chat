import { describe, expect, test } from "vitest";
import {
  ago,
  nextSuggestion,
  type SessionChoice,
  type StartAgent,
  sessionSuggestions,
  shortId,
  startChoice,
} from "./model.ts";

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

const SESSIONS: SessionChoice[] = [
  { id: "0b6f3c1e-8d2a-4c57", title: "Release prep", updatedAt: "2026-12-05T10:00:00Z" },
  { id: "7d90c3ab-5e2f-4a41", title: null, updatedAt: "2026-12-06T09:00:00Z" },
  { id: "c2a1f0e9-1b3d-4e5f", title: "Fix the flaky test", updatedAt: null },
  { id: "9f8e7d6c-5b4a-4c3d", title: "Review the parser", updatedAt: "2026-11-20T08:00:00Z" },
];

describe("sessionSuggestions", () => {
  test("offers every session, most recent first, those without a time last", () => {
    expect(sessionSuggestions(SESSIONS, "").map((s) => s.id)).toEqual([
      "7d90c3ab-5e2f-4a41",
      "0b6f3c1e-8d2a-4c57",
      "9f8e7d6c-5b4a-4c3d",
      "c2a1f0e9-1b3d-4e5f",
    ]);
  });

  test("keeps those whose title or id holds what is typed, whatever its case", () => {
    expect(sessionSuggestions(SESSIONS, " the ").map((s) => s.id)).toEqual([
      "9f8e7d6c-5b4a-4c3d",
      "c2a1f0e9-1b3d-4e5f",
    ]);
    expect(sessionSuggestions(SESSIONS, "7D90").map((s) => s.id)).toEqual(["7d90c3ab-5e2f-4a41"]);
    expect(sessionSuggestions(SESSIONS, "nothing like it")).toEqual([]);
  });

  test("offers nothing once what is typed is the id of the one session it matches", () => {
    expect(sessionSuggestions(SESSIONS, "0b6f3c1e-8d2a-4c57")).toEqual([]);
  });
});

describe("ago", () => {
  const now = Date.parse("2026-12-06T12:00:00Z");
  test.each([
    ["2026-12-06T11:59:30Z", "just now"],
    ["2026-12-06T11:55:00Z", "5 minutes ago"],
    ["2026-12-06T11:00:00Z", "1 hour ago"],
    ["2026-12-06T02:00:00Z", "10 hours ago"],
    ["2026-12-05T12:00:00Z", "yesterday"],
    ["2026-12-01T12:00:00Z", "5 days ago"],
    ["2026-11-15T12:00:00Z", "3 weeks ago"],
    ["2026-08-01T12:00:00Z", "4 months ago"],
    ["2024-11-01T12:00:00Z", "2 years ago"],
    ["2026-12-06T12:05:00Z", "just now"],
  ])("says %s as %s", (time, said) => {
    expect(ago(time, now)).toBe(said);
  });

  test("says nothing of a time it does not know", () => {
    expect(ago(null, now)).toBe("");
    expect(ago("not a time", now)).toBe("");
  });
});

describe("shortId", () => {
  test("is the first eight characters of an id", () => {
    expect(shortId("0b6f3c1e-8d2a-4c57")).toBe("0b6f3c1e");
    expect(shortId("s1")).toBe("s1");
  });
});

describe("nextSuggestion", () => {
  test("moves down and up through the suggestions, going round at either end", () => {
    expect(nextSuggestion(-1, 1, 3)).toBe(0);
    expect(nextSuggestion(2, 1, 3)).toBe(0);
    expect(nextSuggestion(-1, -1, 3)).toBe(2);
    expect(nextSuggestion(0, -1, 3)).toBe(2);
    expect(nextSuggestion(0, 1, 0)).toBe(-1);
  });
});
