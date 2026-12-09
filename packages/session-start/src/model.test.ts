import { describe, expect, test } from "vitest";
import {
  activeFolder,
  agentKind,
  ago,
  continuesSessions,
  type FolderChoice,
  type FolderGroup,
  filteredChoice,
  folderGroups,
  folderHeading,
  folderName,
  folderParent,
  folderSessionCount,
  groupTitle,
  homePath,
  type Listing,
  nextSuggestion,
  offeredGroups,
  preselectedAgent,
  refusals,
  type SessionChoice,
  type ShownGroup,
  type StartAgent,
  sessionActions,
  sessionCount,
  sessionList,
  sessionRows,
  shortId,
  startChoice,
  startError,
} from "./model.ts";

const AGENTS: StartAgent[] = [
  { id: "claude", kind: "claude", label: "Claude Code" },
  { id: "acp", label: "Another ACP agent", command: true },
];

describe("startChoice", () => {
  const fields = { agent: "claude", cwd: " /work/app ", resume: "", command: "x" };

  test("starts a new session of the chosen agent in the folder, trimmed", () => {
    expect(startChoice(AGENTS, fields)).toEqual({
      choice: { agent: "claude", cwd: "/work/app", resume: null, command: null, fork: false },
      problem: null,
    });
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

  test("continues a session with the agent it belongs to, whichever agent is chosen", () => {
    expect(
      startChoice(AGENTS, { ...fields, agent: "acp" }, { agent: "claude", id: " s1 ", fork: false })
        .choice,
    ).toEqual({ agent: "claude", cwd: "/work/app", resume: "s1", command: null, fork: false });
  });

  test("continues a copy of the session when asked to", () => {
    expect(startChoice(AGENTS, fields, { agent: "claude", id: "s1", fork: true }).choice).toEqual({
      agent: "claude",
      cwd: "/work/app",
      resume: "s1",
      command: null,
      fork: true,
    });
  });

  test("never forks without a session to continue", () => {
    expect(
      startChoice(AGENTS, fields, { agent: "claude", id: " ", fork: true }).choice,
    ).toMatchObject({ resume: null, fork: false });
  });
});

describe("continuesSessions", () => {
  test("is true of an agent of any kind, and false of a command of no kind", () => {
    expect(continuesSessions({ id: "codex", kind: "codex", label: "Codex" })).toBe(true);
    expect(continuesSessions({ id: "zed", kind: "acp", label: "Zed" })).toBe(true);
    expect(continuesSessions({ id: "acp", label: "Another ACP agent", command: true })).toBe(false);
  });
});

describe("sessionList", () => {
  test("takes a bare list as the sessions of an agent that does not fork them", () => {
    expect(sessionList([{ id: "s1" }])).toEqual({ sessions: [{ id: "s1" }], forks: false });
    expect(sessionList({ sessions: [], forks: true })).toEqual({ sessions: [], forks: true });
  });
});

describe("sessionActions", () => {
  test("continues a session that has rested", () => {
    expect(sessionActions({ id: "s" }, { forks: true, canShow: true })).toEqual(["continue"]);
  });

  test("offers a copy first of a session that may still run elsewhere, when the agent forks", () => {
    expect(sessionActions({ id: "s", live: true }, { forks: true, canShow: true })).toEqual([
      "fork",
      "continue",
    ]);
    expect(sessionActions({ id: "s", live: true }, { forks: false, canShow: true })).toEqual([
      "continue",
    ]);
  });

  test("shows the window that holds an open session, when the host can", () => {
    expect(sessionActions({ id: "s", open: true }, { forks: true, canShow: true })).toEqual([
      "show",
    ]);
    expect(sessionActions({ id: "s", open: true }, { forks: true, canShow: false })).toEqual([
      "continue",
    ]);
  });
});

const SESSIONS: SessionChoice[] = [
  { id: "0b6f3c1e-8d2a-4c57", title: "Release prep", updatedAt: "2026-12-05T10:00:00Z" },
  { id: "7d90c3ab-5e2f-4a41", title: null, updatedAt: "2026-12-06T09:00:00Z" },
  { id: "c2a1f0e9-1b3d-4e5f", title: "Fix the flaky test", updatedAt: null },
  { id: "9f8e7d6c-5b4a-4c3d", title: "Review the parser", updatedAt: "2026-11-20T08:00:00Z" },
];

const KINDS: StartAgent[] = [
  { id: "claude", kind: "claude", label: "Claude Code" },
  { id: "codex", kind: "codex", label: "Codex" },
  { id: "pi", kind: "pi", label: "Pi" },
];

const LISTINGS = new Map<string, Listing>([
  [
    "claude",
    {
      state: "listed",
      sessions: [SESSIONS[0] as SessionChoice, { ...(SESSIONS[2] as SessionChoice), live: true }],
      forks: true,
    },
  ],
  [
    "codex",
    {
      state: "listed",
      sessions: [SESSIONS[1] as SessionChoice, SESSIONS[3] as SessionChoice],
      forks: false,
    },
  ],
  ["pi", { state: "refused", why: "pi: not signed in" }],
]);

describe("sessionRows", () => {
  test("lists every agent's sessions together, newest first, those without a time last", () => {
    expect(
      sessionRows(KINDS, LISTINGS, null, true).map((r) => [r.agent.id, r.session.id, r.actions]),
    ).toEqual([
      ["codex", "7d90c3ab-5e2f-4a41", ["continue"]],
      ["claude", "0b6f3c1e-8d2a-4c57", ["continue"]],
      ["codex", "9f8e7d6c-5b4a-4c3d", ["continue"]],
      ["claude", "c2a1f0e9-1b3d-4e5f", ["fork", "continue"]],
    ]);
  });

  test("marks the session the form was opened for", () => {
    const rows = sessionRows(KINDS, LISTINGS, { agent: "codex", id: "9f8e7d6c-5b4a-4c3d" }, true);
    expect(rows.filter((r) => r.named).map((r) => r.session.id)).toEqual(["9f8e7d6c-5b4a-4c3d"]);
  });

  test("offers first the session the form was opened for when its agent does not list it", () => {
    const named = { agent: "pi", id: "p1" };
    expect(sessionRows(KINDS, LISTINGS, named, true)[0]).toEqual({
      agent: KINDS[2],
      session: { id: "p1" },
      named: true,
      actions: ["continue"],
    });
  });

  test("waits for the listing of its agent before offering an unlisted named session", () => {
    const asking = new Map<string, Listing>([["claude", { state: "asking" }]]);
    expect(sessionRows(KINDS, asking, { agent: "claude", id: "s9" }, true)).toEqual([]);
  });
});

describe("sessionCount", () => {
  test("counts the sessions an agent listed, and says nothing of none or while asking", () => {
    expect(sessionCount(LISTINGS.get("codex"))).toBe(2);
    expect(sessionCount({ state: "listed", sessions: [], forks: false })).toBeNull();
    expect(sessionCount({ state: "asking" })).toBeNull();
    expect(sessionCount(LISTINGS.get("pi"))).toBeNull();
    expect(sessionCount(undefined)).toBeNull();
  });
});

describe("folderSessionCount", () => {
  test("counts every agent's sessions once none is still asked for", () => {
    expect(folderSessionCount(LISTINGS)).toBe(4);
    expect(
      folderSessionCount(new Map([...LISTINGS, ["x", { state: "asking" } as Listing]])),
    ).toBeNull();
    expect(folderSessionCount(new Map())).toBeNull();
  });
});

describe("refusals", () => {
  test("names each agent whose listing was refused, with why", () => {
    expect(refusals(KINDS, LISTINGS)).toEqual([{ agent: KINDS[2], why: "pi: not signed in" }]);
  });
});

describe("filteredChoice", () => {
  const shown = folderGroups({
    groups: [{ source: { kind: "pinned" }, folders: [{ path: "/Users/me/notebook" }] }],
    completions: [],
    typed: "note",
    edited: true,
    home: null,
  });

  test("is the typed path itself, written as typed", () => {
    expect(filteredChoice(shown, " ~/work/new ")).toBe("~/work/new");
    expect(filteredChoice([], "/srv")).toBe("/srv");
  });

  test("is the first folder shown for a name, and none for nothing shown or typed", () => {
    expect(filteredChoice(shown, "note")).toBe("/Users/me/notebook");
    expect(filteredChoice([], "note")).toBeNull();
    expect(filteredChoice(shown, " ")).toBeNull();
  });
});

describe("activeFolder", () => {
  const rows = [{ path: "/Users/me/work/a" }, { path: "/Users/me/notes/" }];

  test("is the row of the chosen folder, written from home or not", () => {
    expect(activeFolder(rows, "~/notes", "/Users/me")).toBe(1);
    expect(activeFolder(rows, "/Users/me/work/a/", null)).toBe(0);
    expect(activeFolder(rows, "/elsewhere", null)).toBe(-1);
  });
});

describe("folderParent", () => {
  test("is the folder a folder is in, written from home", () => {
    expect(folderParent("/Users/me/work/adroit-chat", "/Users/me")).toBe("~/work");
    expect(folderParent("~/work/archive/", "/Users/me")).toBe("~/work");
    expect(folderParent("/Users/me", "/Users/me")).toBe("/Users");
    expect(folderParent("/srv", null)).toBe("/");
  });
});

describe("folderHeading", () => {
  test("names the chosen folder and gives its full path", () => {
    expect(folderHeading("~/work/adroit-chat/", "/Users/me")).toEqual({
      name: "adroit-chat",
      path: "/Users/me/work/adroit-chat",
    });
  });

  test("is none for no folder", () => {
    expect(folderHeading("  ", "/Users/me")).toBeNull();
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

describe("homePath", () => {
  test("writes a path in the home folder from ~", () => {
    expect(homePath("/Users/me/work", "/Users/me")).toBe("~/work");
    expect(homePath("/Users/me", "/Users/me")).toBe("~");
    expect(homePath("/Users/meg/work", "/Users/me")).toBe("/Users/meg/work");
    expect(homePath("/srv", null)).toBe("/srv");
  });
});

const SET_UP: StartAgent[] = [
  { id: "claude-work", name: "Claude (work)", kind: "claude", label: "Claude (work)" },
  { id: "codex", kind: "codex", label: "Codex" },
  { id: "pi-gpt", name: "Pi with GPT", kind: "pi", label: "Pi with GPT" },
  { id: "zed", kind: "acp", label: "ACP agent" },
];

describe("preselectedAgent", () => {
  const recent: FolderChoice[] = [
    { path: "/w/a", agent: "gone", usedAt: "2026-12-06T10:00:00Z" },
    { path: "/w/b", agent: "pi-gpt", usedAt: "2026-12-06T09:00:00Z" },
  ];

  test("is the agent the host chose, when it is offered", () => {
    expect(preselectedAgent(SET_UP, { chosen: "codex", recent, defaultAgent: "zed" })).toBe(
      "codex",
    );
  });

  test("is then the agent the last session started with, among those offered", () => {
    expect(preselectedAgent(SET_UP, { chosen: "gone", recent, defaultAgent: "zed" })).toBe(
      "pi-gpt",
    );
  });

  test("is then the default agent, then the first offered", () => {
    expect(preselectedAgent(SET_UP, { chosen: null, recent: [], defaultAgent: "zed" })).toBe("zed");
    expect(preselectedAgent(SET_UP, { chosen: null, recent: [], defaultAgent: "gone" })).toBe(
      "claude-work",
    );
    expect(preselectedAgent([], { chosen: "codex", recent, defaultAgent: null })).toBeNull();
  });
});

describe("agentKind", () => {
  test("names the kind of an agent the user named otherwise, and nothing when the name is the kind's", () => {
    expect(agentKind(SET_UP[0] as StartAgent)).toBe("Claude Code");
    expect(agentKind(SET_UP[1] as StartAgent)).toBeNull();
    expect(agentKind({ id: "work", kind: "antigravity", label: "Work" })).toBe("Antigravity CLI");
    expect(agentKind({ id: "x", kind: "something new", label: "X" })).toBe("something new");
    expect(agentKind({ id: "x", label: "X" })).toBeNull();
  });
});
describe("offeredGroups", () => {
  const recent: FolderChoice[] = [
    { path: "/Users/me/work/adroit-chat", agent: "claude-work", usedAt: "2026-12-06T09:00:00Z" },
  ];

  test("puts the host's recent folders first, the sources next and the agent's sessions last", () => {
    expect(
      offeredGroups({
        recent,
        sources: [{ source: { kind: "pinned" }, folders: [{ path: "/Users/me/notes" }] }],
        sessions: [{ path: "/Users/me/site", usedAt: "2026-12-01T09:00:00Z" }],
      }).map((g) => g.source.kind),
    ).toEqual(["recent", "pinned", "sessions"]);
  });

  test("takes the agent's folders as a group of their own, with why it lists none", () => {
    const sessions = {
      source: { kind: "sessions" } as const,
      folders: [],
      failure: "not signed in",
    };
    expect(offeredGroups({ recent: [], sources: [], sessions }).at(-1)).toEqual(sessions);
  });

  test("takes the sources' own recent group, with when and by which agent from the host's", () => {
    const groups = offeredGroups({
      recent,
      sources: [
        { source: { kind: "recent" }, folders: [{ path: "/Users/me/work/adroit-chat" }] },
        { source: { kind: "command", name: "ghq" }, folders: [], failure: "ghq: not found" },
      ],
      sessions: [],
    });
    expect(groups).toEqual([
      {
        source: { kind: "recent" },
        folders: [
          {
            path: "/Users/me/work/adroit-chat",
            agent: "claude-work",
            usedAt: "2026-12-06T09:00:00Z",
          },
        ],
      },
      { source: { kind: "command", name: "ghq" }, folders: [], failure: "ghq: not found" },
      { source: { kind: "sessions" }, folders: [] },
    ]);
  });
});

const GROUPS: FolderGroup[] = [
  {
    source: { kind: "recent" },
    folders: [
      { path: "/Users/me/work/adroit-chat", agent: "claude", usedAt: "2026-12-06T09:00:00Z" },
    ],
  },
  { source: { kind: "pinned" }, folders: [{ path: "/Users/me/notebook" }] },
  {
    source: { kind: "command", name: "ghq" },
    folders: [
      { path: "/Users/me/work/adroit-chat/", name: "adroit-chat" },
      { path: "/Users/me/ghq/github.com/x/acp-adapter", name: "acp-adapter", description: "x" },
    ],
  },
  { source: { kind: "command", name: "broken" }, folders: [], failure: "no such host" },
  { source: { kind: "patterns" }, folders: [] },
  {
    source: { kind: "sessions" },
    folders: [{ path: "/Users/me/notes", usedAt: "2026-11-01T09:00:00Z" }],
  },
];

const pathsOf = (groups: ReturnType<typeof folderGroups>) =>
  groups.map((g) => [g.source.kind, g.folders.map((f) => f.path), g.failure]);

describe("folderGroups", () => {
  test("before anything is typed, offers each group as its source lists it, each folder once", () => {
    expect(
      pathsOf(
        folderGroups({
          groups: GROUPS,
          completions: ["/Users/me/x/"],
          typed: "/Users/me/work/adroit-chat",
          edited: false,
          home: "/Users/me",
        }),
      ),
    ).toEqual([
      ["recent", ["/Users/me/work/adroit-chat"], null],
      ["pinned", ["/Users/me/notebook"], null],
      ["command", ["/Users/me/ghq/github.com/x/acp-adapter"], null],
      ["command", [], "no such host"],
      ["sessions", ["/Users/me/notes"], null],
    ]);
  });

  test("names each folder by its last part unless its source names it, and carries the rest", () => {
    const [recent, , ghq] = folderGroups({
      groups: GROUPS,
      completions: [],
      typed: "",
      edited: false,
      home: null,
    });
    expect(recent?.folders[0]).toEqual({
      path: "/Users/me/work/adroit-chat",
      name: "adroit-chat",
      description: null,
      agent: "claude",
      usedAt: "2026-12-06T09:00:00Z",
      completion: false,
    });
    expect(ghq?.folders[0]?.description).toBe("x");
  });

  test("narrows every group by what is typed, against the path written from home or not and the name", () => {
    const shown = folderGroups({
      groups: GROUPS,
      completions: ["~/work/acp/", "~/work/adroit-chat/"],
      typed: "~/WORK/a",
      edited: true,
      home: "/Users/me",
    });
    expect(pathsOf(shown)).toEqual([
      ["recent", ["/Users/me/work/adroit-chat"], null],
      ["completion", ["~/work/acp/"], null],
    ]);
    expect(
      pathsOf(
        folderGroups({ groups: GROUPS, completions: [], typed: "ACP-", edited: true, home: null }),
      ),
    ).toEqual([["command", ["/Users/me/ghq/github.com/x/acp-adapter"], null]]);
  });

  test("leaves the failed groups out once something is typed", () => {
    const shown = folderGroups({
      groups: GROUPS,
      completions: [],
      typed: "note",
      edited: true,
      home: null,
    });
    expect(pathsOf(shown)).toEqual([
      ["pinned", ["/Users/me/notebook"], null],
      ["sessions", ["/Users/me/notes"], null],
    ]);
  });

  test("still offers the one folder what is typed names", () => {
    expect(
      pathsOf(
        folderGroups({
          groups: GROUPS,
          completions: [],
          typed: "~/notebook/",
          edited: true,
          home: "/Users/me",
        }),
      ),
    ).toEqual([["pinned", ["/Users/me/notebook"], null]]);
  });
});

describe("groupTitle", () => {
  test.each([
    [{ kind: "recent" }, "Recent"],
    [{ kind: "pinned" }, "Pinned"],
    [{ kind: "patterns" }, "Patterns"],
    [{ kind: "command", name: "ghq" }, "ghq"],
    [{ kind: "sessions" }, "Sessions of Claude (work)"],
    [{ kind: "completion" }, "Inside the typed folder"],
  ] satisfies Array<[ShownGroup["source"], string]>)("titles %o as %s", (source, title) => {
    expect(groupTitle(source, "Claude (work)")).toBe(title);
  });
});

describe("folderName", () => {
  test("is the last part of a path, whatever it ends with", () => {
    expect(folderName("/Users/me/work/adroit-chat")).toBe("adroit-chat");
    expect(folderName("~/work/archive/")).toBe("archive");
    expect(folderName("/")).toBe("/");
  });
});

describe("a session that could not start", () => {
  test("explains how to continue when Codex refuses a second writer, keeping its error whole", () => {
    const raw = {
      code: -32602,
      message: "Invalid params",
      data: "Codex has no thread t1: thread t1 already has an active writer",
    };
    const error = startError(raw);
    expect(error.summary).toBe(
      "This session is open elsewhere. Close it there before choosing Continue, or choose Fork and continue to open a copy.",
    );
    expect(error).toMatchObject(raw);
  });

  test("keeps another failure's own reason", () => {
    expect(
      startError({ code: -32602, message: "Invalid params", data: "no such session" }).summary,
    ).toBe("no such session");
    expect(startError("/work/gone is no folder").summary).toBe("/work/gone is no folder");
  });
});
