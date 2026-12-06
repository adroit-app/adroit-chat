import { describe, expect, test } from "vitest";
import {
  ago,
  type FolderChoice,
  folderSuggestions,
  homePath,
  liveSession,
  nextSuggestion,
  type SessionChoice,
  type StartAgent,
  sessionList,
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
      choice: { agent: "claude", cwd: "/work/app", resume: "s1", command: null, fork: false },
      problem: null,
    });
  });

  test("leaves out a session to continue that is empty", () => {
    expect(
      startChoice(AGENTS, { agent: "claude", cwd: "/w", resume: "  ", command: "" }).choice,
    ).toEqual({ agent: "claude", cwd: "/w", resume: null, command: null, fork: false });
  });

  test("takes the command of an agent that needs one, and says when it is missing", () => {
    expect(
      startChoice(AGENTS, { agent: "acp", cwd: "/w", resume: "", command: " gemini --acp " })
        .choice,
    ).toEqual({ agent: "acp", cwd: "/w", resume: null, command: "gemini --acp", fork: false });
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

  const continuing = { agent: "claude", cwd: "/w", resume: "s1", command: "" };

  test("continues a copy of the session when a fork is offered and the user keeps it", () => {
    expect(startChoice(AGENTS, continuing, true).choice?.fork).toBe(true);
    expect(startChoice(AGENTS, { ...continuing, takeover: "fork" }, true).choice?.fork).toBe(true);
  });

  test("continues the session itself once the user chooses to", () => {
    expect(startChoice(AGENTS, { ...continuing, takeover: "resume" }, true).choice).toEqual({
      agent: "claude",
      cwd: "/w",
      resume: "s1",
      command: null,
      fork: false,
    });
  });

  test("never forks without a fork offered or a session to continue", () => {
    expect(startChoice(AGENTS, continuing).choice?.fork).toBe(false);
    expect(startChoice(AGENTS, { ...continuing, resume: " " }, true).choice?.fork).toBe(false);
  });
});

describe("liveSession", () => {
  const listed: SessionChoice[] = [
    { id: "s1", title: "Running in a terminal", live: true },
    { id: "s2", title: "Done yesterday" },
    { id: "s3", title: "Open in another window", live: true, open: true },
  ];

  test("is the listed session the field names, when it may still be running elsewhere", () => {
    expect(liveSession(listed, " s1 ")?.title).toBe("Running in a terminal");
  });

  test("is none for a session that has rested, or that is not listed", () => {
    expect(liveSession(listed, "s2")).toBeNull();
    expect(liveSession(listed, "s9")).toBeNull();
    expect(liveSession(listed, "")).toBeNull();
  });

  test("is none for a session another window of the host holds, which that window shows", () => {
    expect(liveSession(listed, "s3")).toBeNull();
  });
});

describe("sessionList", () => {
  test("takes a bare list as the sessions of an agent that does not fork them", () => {
    expect(sessionList([{ id: "s1" }])).toEqual({ sessions: [{ id: "s1" }], forks: false });
    expect(sessionList({ sessions: [], forks: true })).toEqual({ sessions: [], forks: true });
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

const RECENT: FolderChoice[] = [
  { path: "/Users/me/work/adroit-chat", agent: "claude", usedAt: "2026-12-06T09:00:00Z" },
  { path: "/Users/me/work/acp-adapter", agent: "codex", usedAt: "2026-12-04T09:00:00Z" },
];
const AGENT_FOLDERS: FolderChoice[] = [
  { path: "/Users/me/work/acp-adapter/", usedAt: "2026-12-05T09:00:00Z" },
  { path: "/Users/me/notes", usedAt: "2026-11-01T09:00:00Z" },
];

describe("folderSuggestions", () => {
  test("before anything is typed, offers the recent folders and the agent's, newest first, each once", () => {
    const shown = folderSuggestions({
      recent: RECENT,
      sessions: AGENT_FOLDERS,
      completions: ["/Users/me/work/x/"],
      typed: "/Users/me/work/adroit-chat",
      edited: false,
      home: "/Users/me",
    });
    expect(shown).toEqual([
      {
        path: "/Users/me/work/adroit-chat",
        kind: "recent",
        agent: "claude",
        usedAt: "2026-12-06T09:00:00Z",
      },
      {
        path: "/Users/me/work/acp-adapter",
        kind: "recent",
        agent: "codex",
        usedAt: "2026-12-05T09:00:00Z",
      },
      { path: "/Users/me/notes", kind: "sessions", agent: null, usedAt: "2026-11-01T09:00:00Z" },
    ]);
  });

  test("narrows the folders by what is typed, written from home or not, then completes it", () => {
    const shown = folderSuggestions({
      recent: RECENT,
      sessions: AGENT_FOLDERS,
      completions: ["~/work/acp-adapter/", "~/work/archive/"],
      typed: "~/work/a",
      edited: true,
      home: "/Users/me",
    });
    expect(shown.map((s) => [s.kind, s.path])).toEqual([
      ["recent", "/Users/me/work/adroit-chat"],
      ["recent", "/Users/me/work/acp-adapter"],
      ["completion", "~/work/archive/"],
    ]);
  });

  test("matches a folder whatever the case of what is typed", () => {
    const shown = folderSuggestions({
      recent: RECENT,
      sessions: [],
      completions: [],
      typed: "ADROIT",
      edited: true,
      home: null,
    });
    expect(shown.map((s) => s.path)).toEqual(["/Users/me/work/adroit-chat"]);
  });

  test("offers nothing once what is typed is the one folder it matches", () => {
    expect(
      folderSuggestions({
        recent: RECENT,
        sessions: [],
        completions: [],
        typed: "/Users/me/work/adroit-chat/",
        edited: true,
        home: null,
      }),
    ).toEqual([]);
  });
});

describe("homePath", () => {
  test("writes a path in the home folder from ~", () => {
    expect(homePath("/Users/me/work", "/Users/me")).toBe("~/work");
    expect(homePath("/Users/me", "/Users/me")).toBe("~");
    expect(homePath("/Users/meg/work", "/Users/me")).toBe("/Users/meg/work");
    expect(homePath("/srv", null)).toBe("/srv");
  });
});
