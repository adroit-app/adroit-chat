import { describe, expect, test } from "vitest";
import {
  agentKind,
  ago,
  asksToResume,
  type FolderChoice,
  folderHeading,
  folderName,
  folderOptions,
  folderParent,
  homePath,
  isPath,
  nextSuggestion,
  pickedAction,
  pickerRows,
  preselectedAgent,
  type SessionChoice,
  type StartAgent,
  sessionActions,
  sessionList,
  shortId,
  startChoice,
  startError,
} from "./model.ts";

const AGENTS: StartAgent[] = [
  { id: "claude", kind: "claude", label: "Claude Code" },
  { id: "codex", kind: "codex", label: "Codex" },
];

describe("asksToResume", () => {
  test("is the prompt /resume, as a session's window takes it, whatever is written after", () => {
    expect(asksToResume("/resume")).toBe(true);
    expect(asksToResume("  /resume  fix login \n")).toBe(true);
  });

  test("is no other prompt, nor /resume within one", () => {
    expect(asksToResume("/resumed")).toBe(false);
    expect(asksToResume("/init")).toBe(false);
    expect(asksToResume("please /resume")).toBe(false);
    expect(asksToResume("")).toBe(false);
  });
});

describe("startChoice", () => {
  test("starts the chosen agent in the folder, with the first prompt written", () => {
    expect(
      startChoice(AGENTS, { agent: "codex", cwd: " /work/app ", prompt: "  fix the login \n" }),
    ).toEqual({
      choice: {
        agent: "codex",
        cwd: "/work/app",
        prompt: "fix the login",
        resume: null,
        fork: false,
        images: [],
      },
      problem: null,
    });
  });

  test("starts in the scratch folder when no folder is chosen, and with no prompt when none is written", () => {
    expect(startChoice(AGENTS, { agent: "claude", cwd: "  ", prompt: " " })).toEqual({
      choice: { agent: "claude", cwd: null, prompt: null, resume: null, fork: false, images: [] },
      problem: null,
    });
  });

  test("continues a session picked, with no prompt", () => {
    expect(
      startChoice(
        AGENTS,
        { agent: "claude", cwd: "/work/app", prompt: "draft" },
        { id: "s1", fork: true },
      ),
    ).toEqual({
      choice: {
        agent: "claude",
        cwd: "/work/app",
        prompt: null,
        resume: "s1",
        fork: true,
        images: [],
      },
      problem: null,
    });
  });

  test("sends the images attached with the first prompt, or alone", () => {
    const image = { data: "aGk=", mimeType: "image/png" };
    expect(
      startChoice(AGENTS, { agent: "claude", cwd: "", prompt: "what is this?", images: [image] })
        .choice?.images,
    ).toEqual([image]);
    expect(
      startChoice(AGENTS, { agent: "claude", cwd: "", prompt: " ", images: [image] }).choice,
    ).toMatchObject({ prompt: null, images: [image] });
  });

  test("continues a session picked with none of the images attached", () => {
    const image = { data: "aGk=", mimeType: "image/png" };
    expect(
      startChoice(
        AGENTS,
        { agent: "claude", cwd: "/work/app", prompt: "draft", images: [image] },
        { id: "s1", fork: false },
      ).choice?.images,
    ).toEqual([]);
  });

  test("says an agent is missing when none offered is chosen", () => {
    expect(startChoice(AGENTS, { agent: "gone", cwd: "", prompt: "" })).toEqual({
      choice: null,
      problem: "Choose an agent",
    });
    expect(startChoice([], { agent: null, cwd: "", prompt: "" }).problem).toBe("Choose an agent");
  });
});

describe("folderOptions", () => {
  const home = "/Users/me";
  const scratch = "/Users/me/.local/share/adroit-chat/scratch";
  const recent: FolderChoice[] = [
    { path: "/Users/me/work/adroit-chat", agent: "claude", usedAt: "2026-12-06T10:00:00Z" },
    { path: "/Users/me/work/acp-adapter", agent: "codex", usedAt: "2026-12-05T10:00:00Z" },
    { path: "/Users/me/notebook", agent: "claude" },
    { path: scratch, agent: "claude" },
  ];

  test("offers the scratch folder first, then the folders used lately, until something is typed", () => {
    const options = folderOptions({ recent, completions: [], typed: "", home, scratch });
    expect(options.map((o) => [o.kind, o.name, o.parent])).toEqual([
      ["scratch", "Scratch", ""],
      ["recent", "adroit-chat", "~/work"],
      ["recent", "acp-adapter", "~/work"],
      ["recent", "notebook", "~"],
    ]);
    expect(options[0]?.path).toBe("");
    expect(options[1]).toMatchObject({ agent: "claude", usedAt: "2026-12-06T10:00:00Z" });
  });

  test("narrows them by what is typed, in the name or the path, whatever its case", () => {
    const named = folderOptions({ recent, completions: [], typed: "AD", home, scratch });
    expect(named.map((o) => o.name)).toEqual(["adroit-chat", "acp-adapter"]);
    const scratchTyped = folderOptions({ recent, completions: [], typed: "scr", home, scratch });
    expect(scratchTyped.map((o) => o.kind)).toEqual(["scratch"]);
  });

  test("offers the folders that complete a typed path after the folders used lately it names", () => {
    const options = folderOptions({
      recent,
      completions: ["~/work/acp-adapter/", "~/work/archive/"],
      typed: "~/work/a",
      home,
      scratch,
    });
    expect(options.map((o) => [o.kind, o.path])).toEqual([
      ["recent", "/Users/me/work/adroit-chat"],
      ["recent", "/Users/me/work/acp-adapter"],
      ["completion", "~/work/archive/"],
    ]);
  });
});

describe("isPath", () => {
  test("is what starts as a path does, from the root or from home", () => {
    expect(isPath(" /work")).toBe(true);
    expect(isPath("~/work")).toBe(true);
    expect(isPath("work")).toBe(false);
  });
});

describe("folderHeading", () => {
  const scratch = "/Users/me/.local/share/adroit-chat/scratch";

  test("names a chosen folder by its last part, with its path from home", () => {
    expect(folderHeading("/Users/me/work/app/", "/Users/me", scratch)).toEqual({
      name: "app",
      path: "~/work/app",
      scratch: false,
    });
  });

  test("names no folder, or the scratch folder itself, Scratch", () => {
    for (const cwd of ["", " ", scratch, "~/.local/share/adroit-chat/scratch"]) {
      expect(folderHeading(cwd, "/Users/me", scratch)).toEqual({
        name: "Scratch",
        path: "~/.local/share/adroit-chat/scratch",
        scratch: true,
      });
    }
    expect(folderHeading("", null, null)).toEqual({ name: "Scratch", path: "", scratch: true });
  });
});

describe("pickerRows", () => {
  const sessions: SessionChoice[] = [
    { id: "0b6f3c1e-8d2a", title: "Release prep", updatedAt: "2026-12-05T10:00:00Z" },
    { id: "7d90c3ab-5e2f", title: null, updatedAt: "2026-12-06T09:00:00Z" },
    { id: "c2a1f0e9-1b3d", title: "Fix the flaky test", updatedAt: null },
  ];

  test("lists the sessions newest first, those of no known time last", () => {
    expect(pickerRows(sessions, "").map((s) => s.id)).toEqual([
      "7d90c3ab-5e2f",
      "0b6f3c1e-8d2a",
      "c2a1f0e9-1b3d",
    ]);
  });

  test("narrows them by what is typed, in the title or the id, whatever its case", () => {
    expect(pickerRows(sessions, "FLAKY").map((s) => s.id)).toEqual(["c2a1f0e9-1b3d"]);
    expect(pickerRows(sessions, "0b6f").map((s) => s.id)).toEqual(["0b6f3c1e-8d2a"]);
    expect(pickerRows(sessions, "untitled").map((s) => s.id)).toEqual(["7d90c3ab-5e2f"]);
  });

  test("puts the session named first, whether its agent listed it or not", () => {
    expect(pickerRows(sessions, "", "c2a1f0e9-1b3d").map((s) => s.id)[0]).toBe("c2a1f0e9-1b3d");
    expect(pickerRows(sessions, "", "gone-1")[0]).toEqual({ id: "gone-1" });
  });
});

describe("pickedAction", () => {
  const options = { forks: true, canShow: true };

  test("takes the way a session is offered first, or a copy when asked for and the agent forks", () => {
    expect(pickedAction({ id: "s" }, options, false)).toBe("continue");
    expect(pickedAction({ id: "s", live: true }, options, false)).toBe("fork");
    expect(pickedAction({ id: "s" }, options, true)).toBe("fork");
    expect(pickedAction({ id: "s" }, { forks: false, canShow: true }, true)).toBe("continue");
    expect(pickedAction({ id: "s", open: true }, options, true)).toBe("show");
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
describe("folderParent", () => {
  test("is the folder a folder is in, written from home", () => {
    expect(folderParent("/Users/me/work/adroit-chat", "/Users/me")).toBe("~/work");
    expect(folderParent("~/work/archive/", "/Users/me")).toBe("~/work");
    expect(folderParent("/Users/me", "/Users/me")).toBe("/Users");
    expect(folderParent("/srv", null)).toBe("/");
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
      "This session is open elsewhere. Close it there before continuing it, or continue a copy of it.",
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
