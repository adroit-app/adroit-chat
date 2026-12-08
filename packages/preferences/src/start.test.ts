import { describe, expect, test } from "vitest";
import {
  type AgentDraft,
  addedAgent,
  agentLabel,
  agentOf,
  agentList,
  agentSubtitle,
  draftOf,
  draftProblems,
  foldersOf,
  followed,
  joinCommand,
  KINDS,
  kindChoices,
  moved,
  movedTo,
  placeOf,
  newDraft,
  removedAgent,
  runsOf,
  signInOf,
  savedAgent,
  settingsWith,
  splitCommand,
  startFileOf,
  startProblemsOf,
  withDefaultAgent,
  withFolders,
} from "./start.ts";

const WORK: Record<string, unknown> = {
  id: "claude-work",
  name: "Claude (work)",
  kind: "claude",
  configDir: "~/.claude-work",
  defaults: { model: "opus", mode: "plan" },
  program: "~/bin/claude",
  args: ["--verbose", "two words"],
  env: { FOO: "1" },
  later: true,
};
const PI: Record<string, unknown> = { id: "pi-gpt", kind: "pi", model: "openai/gpt-5.5" };

const FILE = {
  $schema: "x",
  agents: [WORK, PI, "not an agent"],
  defaultAgent: "pi-gpt",
  folders: { pinned: ["~/notebook"], later: true },
};

/** A draft of `kind` with nothing typed but what `rest` sets. */
const draftWith = (rest: Partial<AgentDraft>): AgentDraft => ({
  ...newDraft("claude", []),
  values: {},
  ...rest,
});

describe("KINDS", () => {
  test("lists every kind agents.toml knows, with the values each is started with", () => {
    expect(KINDS.map((k) => [k.kind, k.values.map((v) => [v.key, v.required])])).toEqual([
      ["claude", [["configDir", false]]],
      ["codex", [["home", false]]],
      ["gemini", [["model", false]]],
      ["qwen", [["model", false]]],
      ["opencode", []],
      ["goose", []],
      ["antigravity", []],
      ["pi", [["model", true]]],
      ["acp", [["command", true]]],
    ]);
  });
});

describe("kindChoices", () => {
  test("offers every kind to add, in order, any other program last as another ACP agent", () => {
    const choices = kindChoices();
    expect(choices.map((c) => c.kind)).toEqual(KINDS.map((k) => k.kind));
    expect(choices.at(-1)).toEqual({
      kind: "acp",
      label: "Another ACP agent",
      description: "Any program that speaks ACP",
    });
    expect(choices[0]?.label).toBe("Claude Code");
  });
});

describe("placeOf", () => {
  test.each([
    ["configDir", "account"],
    ["home", "account"],
    ["model", "runs"],
    ["command", "advanced"],
  ])("puts %s under %s in the editor", (key, place) => {
    const value = KINDS.flatMap((k) => k.values).find((v) => v.key === key);
    expect(value && placeOf(value)).toBe(place);
  });
});

describe("agentList", () => {
  test("is the agents the file lists, as it lists them, or none", () => {
    expect(agentList(FILE)).toBe(FILE.agents);
    expect(agentList({ agents: "many" })).toEqual([]);
    expect(agentList({})).toEqual([]);
  });
});

const ids = (list: unknown) =>
  (list as unknown[]).map((a) => (typeof a === "object" && a ? (a as { id: string }).id : a));

describe("agentLabel", () => {
  test("is the agent's name, or its kind's", () => {
    expect(agentLabel(WORK)).toBe("Claude (work)");
    expect(agentLabel(PI)).toBe("Pi");
    expect(agentLabel({ id: "x", kind: "later" })).toBe("later");
  });
});

describe("agentSubtitle", () => {
  test("names the kind, then what sets the agent apart from another of it", () => {
    expect(agentSubtitle(WORK, null)).toBe("Claude Code · own account · opus");
    expect(agentSubtitle(PI, null)).toBe("Pi · openai/gpt-5.5");
    expect(agentSubtitle({ id: "codex", kind: "codex" }, null)).toBe("Codex");
  });

  test("says which agent is the default", () => {
    expect(agentSubtitle(PI, "pi-gpt")).toBe("Pi · openai/gpt-5.5 · default");
  });

  test("names a kind the page does not know as the file does", () => {
    expect(agentSubtitle({ id: "x", kind: "later" }, null)).toBe("later");
  });
});

describe("newDraft", () => {
  test("is an agent of the kind, its id the kind's name unless an agent has it", () => {
    expect(newDraft("codex", [])).toEqual({
      id: "codex",
      name: "",
      kind: "codex",
      values: { home: "" },
      defaults: [],
      program: "",
      args: "",
      env: [],
    });
    expect(newDraft("pi", ["pi", "pi-2"]).id).toBe("pi-3");
  });
});

describe("draftOf", () => {
  test("is an agent as the editor holds it, a command written as a line", () => {
    expect(draftOf(WORK)).toEqual({
      id: "claude-work",
      name: "Claude (work)",
      kind: "claude",
      values: { configDir: "~/.claude-work" },
      defaults: [
        ["model", "opus"],
        ["mode", "plan"],
      ],
      program: "~/bin/claude",
      args: "--verbose 'two words'",
      env: [["FOO", "1"]],
    });
    expect(
      draftOf({ id: "zed", kind: "acp", command: ["zed", "--acp", "two words"] }).values,
    ).toEqual({ command: "zed --acp 'two words'" });
  });
});

describe("agentOf", () => {
  const draft = draftWith({
    id: " claude-work ",
    name: " ",
    kind: "claude",
    values: { configDir: " " },
    defaults: [
      ["model", " sonnet "],
      ["", "dropped"],
      ["mode", ""],
    ],
  });

  test("writes what the editor holds, leaving out what is empty", () => {
    expect(agentOf(draft, undefined)).toEqual({
      id: "claude-work",
      kind: "claude",
      defaults: { model: "sonnet" },
    });
  });

  test("writes the program, its arguments and its environment", () => {
    expect(
      agentOf(
        {
          ...draft,
          program: " ~/bin/claude ",
          args: "--verbose 'two words'",
          env: [
            [" FOO ", "1"],
            ["EMPTY", ""],
            ["", "dropped"],
          ],
        },
        undefined,
      ),
    ).toEqual({
      id: "claude-work",
      kind: "claude",
      defaults: { model: "sonnet" },
      program: "~/bin/claude",
      args: ["--verbose", "two words"],
      env: { FOO: "1", EMPTY: "" },
    });
  });

  test("keeps what the editor does not show of the agent it changes", () => {
    expect(agentOf(draft, WORK)).toEqual({
      id: "claude-work",
      kind: "claude",
      defaults: { model: "sonnet" },
      later: true,
    });
  });

  test("drops the values of the kind it was once its kind changes", () => {
    expect(
      agentOf(draftWith({ id: "w", kind: "acp", values: { command: "zed --acp" } }), WORK),
    ).toEqual({ id: "w", kind: "acp", command: ["zed", "--acp"], later: true });
  });
});

describe("draftProblems", () => {
  const draft = newDraft("pi", []);

  test("says what keeps an agent from being saved", () => {
    expect(draftProblems({ ...draft, id: "", values: { model: "m" } }, [])).toEqual([
      { field: "id", message: "Give the agent an id" },
    ]);
    expect(draftProblems({ ...draft, id: "a b", values: { model: "m" } }, [])).toEqual([
      { field: "id", message: "Use only letters, digits, - and _" },
    ]);
    expect(draftProblems({ ...draft, values: { model: "m" } }, ["pi"])).toEqual([
      { field: "id", message: "Another agent has this id" },
    ]);
    expect(draftProblems(draft, [])).toEqual([{ field: "model", message: "Pi needs a model" }]);
    expect(draftProblems(newDraft("acp", []), [])).toEqual([
      { field: "command", message: "ACP agent needs a command" },
    ]);
  });

  test("says when two defaults name one option", () => {
    expect(
      draftProblems(
        {
          ...draft,
          values: { model: "m" },
          defaults: [
            ["thinking", "high"],
            [" thinking", "low"],
          ],
        },
        [],
      ),
    ).toEqual([{ field: "defaults", message: "thinking is set twice" }]);
  });

  test("says when two variables of the environment have one name", () => {
    expect(
      draftProblems(
        {
          ...draft,
          values: { model: "m" },
          env: [
            ["FOO", "1"],
            ["FOO ", "2"],
          ],
        },
        [],
      ),
    ).toEqual([{ field: "env", message: "FOO is set twice" }]);
  });

  test("says nothing of an agent that can be saved", () => {
    expect(draftProblems({ ...draft, values: { model: "openai/gpt-5.5" } }, [])).toEqual([]);
  });
});

describe("savedAgent", () => {
  test("adds a new agent at the end", () => {
    const change = savedAgent(FILE, null, newDraft("goose", []));
    expect(ids(change.agents)).toEqual(["claude-work", "pi-gpt", "not an agent", "goose"]);
    expect("defaultAgent" in change).toBe(false);
  });

  test("changes an agent in its place, and the default agent with its id", () => {
    const draft = { ...draftOf(PI), id: "pi" };
    const change = savedAgent(FILE, 1, draft);
    expect(change).toEqual({
      agents: [WORK, { id: "pi", kind: "pi", model: "openai/gpt-5.5" }, "not an agent"],
      defaultAgent: "pi",
    });
  });
});

describe("removedAgent", () => {
  test("takes the agent out, and the default agent when it was that one", () => {
    expect(removedAgent(FILE, 1)).toEqual({ agents: [WORK, "not an agent"], defaultAgent: null });
    expect(removedAgent(FILE, 0)).toEqual({ agents: [PI, "not an agent"] });
  });

  test("takes the list out once it is empty", () => {
    expect(removedAgent({ agents: [{ id: "a", kind: "goose" }] }, 0)).toEqual({ agents: null });
  });
});

describe("moved", () => {
  test("moves an item up or down, and nowhere past either end", () => {
    expect(moved(["a", "b", "c"], 2, -1)).toEqual(["a", "c", "b"]);
    expect(moved(["a", "b", "c"], 0, 1)).toEqual(["b", "a", "c"]);
    expect(moved(["a", "b", "c"], 0, -1)).toEqual(["a", "b", "c"]);
    expect(moved(["a", "b", "c"], 2, 1)).toEqual(["a", "b", "c"]);
  });
});

describe("movedTo", () => {
  test("moves an item to the place it is dropped on", () => {
    expect(movedTo(["a", "b", "c", "d"], 0, 2)).toEqual(["b", "c", "a", "d"]);
    expect(movedTo(["a", "b", "c", "d"], 3, 1)).toEqual(["a", "d", "b", "c"]);
    expect(movedTo(["a", "b", "c"], 1, 1)).toEqual(["a", "b", "c"]);
  });

  test("moves nothing from or to a place past either end", () => {
    expect(movedTo(["a", "b"], 2, 0)).toEqual(["a", "b"]);
    expect(movedTo(["a", "b"], 0, 2)).toEqual(["a", "b"]);
    expect(movedTo(["a", "b"], -1, 0)).toEqual(["a", "b"]);
  });
});

describe("followed", () => {
  test("is where an item ends up once the item at `from` moved to `to`", () => {
    expect(followed(0, 0, 2)).toBe(2);
    expect(followed(1, 0, 2)).toBe(0);
    expect(followed(2, 0, 2)).toBe(1);
    expect(followed(3, 0, 2)).toBe(3);
    expect(followed(1, 3, 1)).toBe(2);
    expect(followed(0, 3, 1)).toBe(0);
  });
});

describe("addedAgent", () => {
  test("adds the agent at the end, as the default agent when asked", () => {
    const pi = { ...newDraft("pi", []), values: { model: "anthropic/opus" } };
    expect(addedAgent(FILE, pi, true)).toEqual({
      agents: [WORK, PI, "not an agent", { id: "pi", kind: "pi", model: "anthropic/opus" }],
      defaultAgent: "pi",
    });
    expect(addedAgent(FILE, pi, false)).toEqual({
      agents: [WORK, PI, "not an agent", { id: "pi", kind: "pi", model: "anthropic/opus" }],
    });
  });
});

describe("withDefaultAgent", () => {
  test("makes the agent the default one", () => {
    expect(withDefaultAgent(FILE, "claude-work", true)).toEqual({ defaultAgent: "claude-work" });
  });

  test("takes the default out when it is the agent no longer the default", () => {
    expect(withDefaultAgent(FILE, "pi-gpt", false)).toEqual({ defaultAgent: null });
  });

  test("changes nothing when another agent is the default", () => {
    expect(withDefaultAgent(FILE, "claude-work", false)).toEqual({});
  });
});

describe("splitCommand and joinCommand", () => {
  test.each([
    ["zed --acp", ["zed", "--acp"]],
    ["  ghq   list --full-path ", ["ghq", "list", "--full-path"]],
    ["sh -c 'ls ~/work | head'", ["sh", "-c", "ls ~/work | head"]],
    ['say "it\'s here"', ["say", "it's here"]],
    ["a\\ b c", ["a b", "c"]],
    ["", []],
  ])("splits %j into its words", (line, words) => {
    expect(splitCommand(line)).toEqual(words);
  });

  test("writes the words back as a line that splits into them", () => {
    for (const words of [["zed", "--acp"], ["sh", "-c", "ls ~/work | head"], ["it's"], [""]]) {
      expect(splitCommand(joinCommand(words))).toEqual(words);
    }
    expect(joinCommand(["ghq", "list"])).toBe("ghq list");
  });
});

describe("foldersOf", () => {
  test("is the folder sources the file sets, each empty when it sets none", () => {
    expect(foldersOf(FILE)).toEqual({
      recent: 20,
      pinned: ["~/notebook"],
      patterns: [],
      commands: [],
    });
    expect(
      foldersOf({
        folders: { recent: 5, commands: [{ name: "ghq", run: ["ghq", "list"] }, { name: 1 }] },
      }),
    ).toEqual({
      recent: 5,
      pinned: [],
      patterns: [],
      commands: [{ name: "ghq", run: ["ghq", "list"] }],
    });
  });
});

describe("withFolders", () => {
  test("sets one source, keeping what the window does not show", () => {
    expect(withFolders(FILE, "patterns", ["~/ghq/*/*/*"])).toEqual({
      folders: { pinned: ["~/notebook"], later: true, patterns: ["~/ghq/*/*/*"] },
    });
  });

  test("takes out a source set back to its default, and the folders once empty", () => {
    expect(withFolders(FILE, "pinned", [])).toEqual({ folders: { later: true } });
    expect(withFolders({ folders: { recent: 5 } }, "recent", 20)).toEqual({ folders: null });
  });
});

describe("startFileOf", () => {
  test("shows the agents of agents.toml with the folder sources and the default agent of the settings", () => {
    const agents = { path: "a", file: { agents: [PI], later: 1 }, problems: [], readable: true };
    const settings = { theme: "dark", defaultAgent: "pi-gpt", folders: { pinned: ["~/n"] } };
    expect(startFileOf(agents, settings)).toEqual({
      agents: [PI],
      defaultAgent: "pi-gpt",
      folders: { pinned: ["~/n"] },
    });
    expect(startFileOf(null, {})).toEqual({});
  });
});

describe("startProblemsOf", () => {
  test("takes every problem of agents.toml and those of the settings in the folder sources and the default agent", () => {
    const agents = {
      path: "a",
      file: {},
      problems: [{ path: "/agents/0/kind", message: "a" }],
      readable: true,
    };
    const problems = [
      { path: "/theme", message: "t" },
      { path: "/folders/recent", message: "r" },
      { path: "/defaultAgent", message: "d" },
    ];
    expect(startProblemsOf(agents, problems).map((p) => p.path)).toEqual([
      "/agents/0/kind",
      "/folders/recent",
      "/defaultAgent",
    ]);
  });
});

describe("settingsWith", () => {
  test("sets in the settings the folder sources and the default agent a change has, null taking one out", () => {
    const settings = { theme: "dark", defaultAgent: "a", folders: { recent: 1 } };
    expect(settingsWith(settings, { defaultAgent: null, folders: { recent: 2 } })).toEqual({
      theme: "dark",
      folders: { recent: 2 },
    });
  });

  test("is none for a change to the agents alone, which agents.toml holds", () => {
    expect(settingsWith({ theme: "dark" }, { agents: [PI] })).toBeUndefined();
  });
});

describe("runsOf", () => {
  test("a kind's own program is left to the host to name", () => {
    expect(runsOf(newDraft("pi", []))).toEqual({ kind: "pi" });
  });

  test("the program an agent sets is the one it runs", () => {
    const draft = { ...newDraft("codex", []), program: " ~/bin/codex " };
    expect(runsOf(draft)).toEqual({ kind: "codex", program: "~/bin/codex" });
  });

  test("an ACP agent runs its command", () => {
    const draft = { ...newDraft("acp", []), values: { command: "zed-agent --acp" } };
    expect(runsOf(draft)).toEqual({ kind: "acp", command: ["zed-agent", "--acp"] });
  });

  test("what does not change the program is left out", () => {
    const draft = draftOf(WORK);
    expect(runsOf(draft)).toEqual({ kind: "claude", program: "~/bin/claude" });
  });
});

describe("signInOf", () => {
  test("an agent signs in with its kind, its account, its program and its environment", () => {
    expect(signInOf(draftOf(WORK))).toEqual({
      kind: "claude",
      configDir: "~/.claude-work",
      program: "~/bin/claude",
      env: { FOO: "1" },
    });
  });

  test("its kind's default account is no value of its own", () => {
    expect(signInOf(newDraft("codex", ["codex"]))).toEqual({ kind: "codex" });
  });
});
