import { type Problem, problemsAt, type Settings, withSetting } from "./model.ts";

/**
 * What the Agents and Folders sections edit: the `agents` of
 * `agents.toml`, shared with Adroit, with the `folders` and the
 * `defaultAgent` of the app's settings.
 */
export type StartFile = Record<string, unknown>;

/** `agents.toml` as the host read it. */
export interface AgentsLoaded {
  /** Where the file is, to say so. */
  path: string;
  file: StartFile;
  problems: Problem[];
  /** The file is TOML; one that is not is never written over. */
  readable: boolean;
}

/**
 * What the Agents and Folders sections set: each key it has, `null` taking
 * one out. `agents` goes to `agents.toml`, the rest to the settings.
 */
export interface StartChange {
  agents?: unknown[] | null;
  folders?: Record<string, unknown> | null;
  defaultAgent?: string | null;
}

/** The settings the Agents and Folders sections edit. */
export const START_SETTINGS = ["folders", "defaultAgent"] as const;

/** What the Agents and Folders sections show, from `agents.toml` and the settings. */
export function startFileOf(agents: AgentsLoaded | null, settings: Settings): StartFile {
  const file: StartFile = {};
  if (agents && "agents" in agents.file) file.agents = agents.file.agents;
  for (const key of START_SETTINGS) if (key in settings) file[key] = settings[key];
  return file;
}

/** The problems the Agents and Folders sections show: every one of `agents.toml`, and those of the settings they edit. */
export function startProblemsOf(agents: AgentsLoaded | null, problems: Problem[]): Problem[] {
  const ofSettings = problems.filter((p) =>
    START_SETTINGS.some((key) => problemsAt([p], [key]).length > 0),
  );
  return [...(agents?.problems ?? []), ...ofSettings];
}

/** `settings` with the settings `change` sets; none when it sets only the agents. */
export function settingsWith(settings: Settings, change: StartChange): Settings | undefined {
  const keys = START_SETTINGS.filter((key) => key in change);
  if (keys.length === 0) return undefined;
  const next = { ...settings };
  for (const key of keys) {
    const value = change[key];
    if (value === null || value === undefined) delete next[key];
    else next[key] = value;
  }
  return next;
}

/** A value a kind of agent is started with, as the agent editor asks for it. */
export interface KindValue {
  key: string;
  label: string;
  /** How it is written: a path, a line of text, or a command and its arguments. */
  kind: "path" | "text" | "command";
  required: boolean;
  placeholder: string;
  description?: string;
}

/** A kind of agent, and the values it is started with. */
export interface Kind {
  kind: string;
  label: string;
  description: string;
  values: KindValue[];
}

const model = (required: boolean, placeholder: string, description?: string): KindValue => ({
  key: "model",
  label: "Model",
  kind: "text",
  required,
  placeholder,
  ...(description ? { description } : {}),
});

/** The kinds of agent `agents.toml` sets up, in the order they are offered. */
export const KINDS: Kind[] = [
  {
    kind: "claude",
    label: "Claude Code",
    description: "Your own Claude Code, signed in as its configuration folder is",
    values: [
      {
        key: "configDir",
        label: "Configuration folder",
        kind: "path",
        required: false,
        placeholder: "~/.claude",
        description: "Holds its sign-in; another folder signs in as another account.",
      },
    ],
  },
  {
    kind: "codex",
    label: "Codex",
    description: "Your own Codex, with the configuration in its home folder",
    values: [
      {
        key: "home",
        label: "Home folder",
        kind: "path",
        required: false,
        placeholder: "~/.codex",
        description: "Holds its sign-in and configuration.",
      },
    ],
  },
  {
    kind: "gemini",
    label: "Gemini CLI",
    description: "Your own Gemini CLI, signed in here if it is not",
    values: [model(false, "Gemini CLI's own default")],
  },
  {
    kind: "qwen",
    label: "Qwen Code",
    description: "Your own Qwen Code, signed in as it is",
    values: [model(false, "Qwen Code's own default")],
  },
  {
    kind: "opencode",
    label: "OpenCode",
    description: "Your own OpenCode, with your configuration",
    values: [],
  },
  {
    kind: "goose",
    label: "Goose",
    description: "Your own Goose, with the provider it is set up with",
    values: [],
  },
  {
    kind: "antigravity",
    label: "Antigravity CLI",
    description: "Your own Antigravity CLI, with your settings and sign-in",
    values: [],
  },
  {
    kind: "pi",
    label: "Pi",
    description: "Your own Pi, with one of the models its providers offer",
    values: [model(true, "openai/gpt-5.5", "As Pi names it: the provider, then the model.")],
  },
  {
    kind: "acp",
    label: "ACP agent",
    description: "Any program that speaks ACP",
    values: [
      {
        key: "command",
        label: "Command",
        kind: "command",
        required: true,
        placeholder: "zed-agent --acp",
        description: "The program and its arguments, as a shell would split them.",
      },
    ],
  },
];

const VALUE_KEYS = new Set(KINDS.flatMap((k) => k.values.map((v) => v.key)));

const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const text = (value: unknown): string => (typeof value === "string" ? value : "");

const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];

/** The kind `name` names, if `agents.toml` knows it. */
export function kindOf(name: unknown): Kind | undefined {
  return KINDS.find((k) => k.kind === name);
}

/** A kind as the Add menu offers it. */
export interface KindChoice {
  kind: string;
  label: string;
  description: string;
}

/** The kinds an agent can be added of, in order; an ACP agent as any other program that speaks it. */
export function kindChoices(): KindChoice[] {
  return KINDS.map((k) => ({
    kind: k.kind,
    label: k.kind === "acp" ? "Another ACP agent" : k.label,
    description: k.description,
  }));
}

/**
 * Where the editor asks for a kind's value: a folder holds the agent's
 * sign-in, so it is its account; a command is how a program is run, beside
 * the program and its arguments; anything else is part of what it runs.
 */
export function placeOf(value: KindValue): "account" | "runs" | "advanced" {
  if (value.kind === "path") return "account";
  if (value.kind === "command") return "advanced";
  return "runs";
}

/** The agents `file` lists, as it lists them; none when it lists none. */
export function agentList(file: StartFile): unknown[] {
  return Array.isArray(file.agents) ? file.agents : [];
}

/** An entry of the agent list that is an object, as an agent is. */
export const isAgent = isObject;

/** How an agent is named: its name, or its kind's. */
export function agentLabel(agent: Record<string, unknown>): string {
  return text(agent.name) || kindOf(agent.kind)?.label || text(agent.kind) || text(agent.id);
}

/**
 * What sets `agent` apart from another of its kind, after the kind: an
 * account of its own, the model it runs or starts with, and whether it is
 * `defaultAgent`.
 */
export function agentSubtitle(agent: Record<string, unknown>, defaultAgent: unknown): string {
  const kind = kindOf(agent.kind);
  const parts = [kind?.label ?? text(agent.kind)];
  const values = kind?.values ?? [];
  if (values.some((v) => placeOf(v) === "account" && text(agent[v.key]).trim())) {
    parts.push("own account");
  }
  const defaults = isObject(agent.defaults) ? agent.defaults : {};
  const model =
    (values.some((v) => v.key === "model") && text(agent.model)) || text(defaults.model);
  if (model) parts.push(model);
  if (typeof agent.id === "string" && agent.id === defaultAgent) parts.push("default");
  return parts.filter(Boolean).join(" · ");
}

/** An agent as the editor holds it, every value as it is typed. */
export interface AgentDraft {
  id: string;
  name: string;
  kind: string;
  /** The kind's values, by their key; a command as a line. */
  values: Record<string, string>;
  /** The defaults for session options: the option's id and its value. */
  defaults: Array<[string, string]>;
  /** The program, when not the kind's own on the PATH. */
  program: string;
  /** Arguments added to the kind's, as a line. */
  args: string;
  /** Environment variables set over the app's: the name and its value. */
  env: Array<[string, string]>;
}

/** `base`, or the first of `base-2`, `base-3`, … that is not `taken`. */
function freeId(base: string, taken: readonly string[]): string {
  if (!taken.includes(base)) return base;
  let n = 2;
  while (taken.includes(`${base}-${n}`)) n += 1;
  return `${base}-${n}`;
}

/** A new agent of `kind`, its id the kind's name unless one of `taken` is. */
export function newDraft(kind: string, taken: readonly string[]): AgentDraft {
  return {
    id: freeId(kind, taken),
    name: "",
    kind,
    values: Object.fromEntries((kindOf(kind)?.values ?? []).map((v) => [v.key, ""])),
    defaults: [],
    program: "",
    args: "",
    env: [],
  };
}

/** `agent` as the editor holds it. */
export function draftOf(agent: Record<string, unknown>): AgentDraft {
  const kind = kindOf(agent.kind);
  const values: Record<string, string> = {};
  for (const value of kind?.values ?? []) {
    const at = agent[value.key];
    values[value.key] =
      value.kind === "command" ? joinCommand(Array.isArray(at) ? at.map(String) : []) : text(at);
  }
  const defaults = isObject(agent.defaults)
    ? Object.entries(agent.defaults).map(([k, v]): [string, string] => [k, text(v)])
    : [];
  const env = isObject(agent.env)
    ? Object.entries(agent.env).map(([k, v]): [string, string] => [k, text(v)])
    : [];
  return {
    id: text(agent.id),
    name: text(agent.name),
    kind: text(agent.kind),
    values,
    defaults,
    program: text(agent.program),
    args: joinCommand(strings(agent.args)),
    env,
  };
}

/**
 * The agent `draft` holds, as `agents.toml` writes it: what is empty left
 * out, and what the editor does not show of `was`, the agent it changes,
 * kept as it is, but for the values of a kind it no longer is.
 */
export function agentOf(
  draft: AgentDraft,
  was: Record<string, unknown> | undefined,
): Record<string, unknown> {
  const agent: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(was ?? {})) {
    if (
      !VALUE_KEYS.has(key) &&
      !["id", "name", "kind", "defaults", "program", "args", "env"].includes(key)
    ) {
      agent[key] = value;
    }
  }
  agent.id = draft.id.trim();
  const name = draft.name.trim();
  if (name) agent.name = name;
  agent.kind = draft.kind;
  for (const value of kindOf(draft.kind)?.values ?? []) {
    const typed = draft.values[value.key] ?? "";
    if (value.kind === "command") {
      const words = splitCommand(typed);
      if (words.length > 0) agent[value.key] = words;
    } else if (typed.trim()) {
      agent[value.key] = typed.trim();
    }
  }
  const defaults = Object.fromEntries(
    draft.defaults.map(([k, v]) => [k.trim(), v.trim()]).filter(([k, v]) => k !== "" && v !== ""),
  );
  if (Object.keys(defaults).length > 0) agent.defaults = defaults;
  const program = draft.program.trim();
  if (program) agent.program = program;
  const args = splitCommand(draft.args);
  if (args.length > 0) agent.args = args;
  const env = Object.fromEntries(
    draft.env.map(([k, v]) => [k.trim(), v]).filter(([k]) => k !== ""),
  );
  if (Object.keys(env).length > 0) agent.env = env;
  return agent;
}

/**
 * What an agent runs, as the host is asked to find its program: its kind,
 * and the program or the command it sets over the kind's own.
 */
export interface Runs {
  kind: string;
  program?: string;
  command?: string[];
}

/** Where the host found the program an agent runs. */
export interface FoundProgram {
  /** The program, as the agent runs it; none when it names none. */
  program: string | null;
  /** Where it is; none when it is not found. */
  path: string | null;
}

/** What `draft` runs, for the host to find its program. */
export function runsOf(draft: AgentDraft): Runs {
  const agent = agentOf(draft, undefined);
  const runs: Runs = { kind: draft.kind };
  if (typeof agent.program === "string") runs.program = agent.program;
  if (Array.isArray(agent.command)) runs.command = strings(agent.command);
  return runs;
}

/** Whether an agent is signed in, as its own program says; `unknown` when it did not say. */
export type SignInState = "signedIn" | "signedOut" | "unknown";

/**
 * What `draft` signs in with, as the host reads and runs its sign-in: its
 * kind, the account it keeps its sign-in in, its program and its
 * environment.
 */
export function signInOf(draft: AgentDraft): Record<string, unknown> {
  const agent = agentOf(draft, undefined);
  const account = (kindOf(draft.kind)?.values ?? []).filter((v) => placeOf(v) === "account");
  const keys = ["kind", ...account.map((v) => v.key), "program", "env"];
  return Object.fromEntries(keys.filter((key) => key in agent).map((key) => [key, agent[key]]));
}

/** What keeps `draft` from being saved, by the field it is in. */
export interface DraftProblem {
  field: string;
  message: string;
}

/** What keeps `draft` from being saved beside the agents of `taken` ids. */
export function draftProblems(draft: AgentDraft, taken: readonly string[]): DraftProblem[] {
  const problems: DraftProblem[] = [];
  const id = draft.id.trim();
  if (!id) problems.push({ field: "id", message: "Give the agent an id" });
  else if (!/^[A-Za-z0-9_-]+$/.test(id)) {
    problems.push({ field: "id", message: "Use only letters, digits, - and _" });
  } else if (taken.includes(id)) {
    problems.push({ field: "id", message: "Another agent has this id" });
  }
  const kind = kindOf(draft.kind);
  for (const value of kind?.values ?? []) {
    const typed = draft.values[value.key] ?? "";
    const empty = value.kind === "command" ? splitCommand(typed).length === 0 : !typed.trim();
    if (value.required && empty) {
      problems.push({
        field: value.key,
        message: `${kind?.label} needs a ${value.label.toLowerCase()}`,
      });
    }
  }
  const seen = new Set<string>();
  for (const [key] of draft.defaults) {
    const option = key.trim();
    if (!option) continue;
    if (seen.has(option)) {
      problems.push({ field: "defaults", message: `${option} is set twice` });
    }
    seen.add(option);
  }
  const names = new Set<string>();
  for (const [key] of draft.env) {
    const name = key.trim();
    if (!name) continue;
    if (names.has(name)) problems.push({ field: "env", message: `${name} is set twice` });
    names.add(name);
  }
  return problems;
}

/** The ids of the agents `file` lists but the one at `except`. */
export function takenIds(file: StartFile, except: number | null): string[] {
  return agentList(file).flatMap((agent, at) =>
    at !== except && isAgent(agent) && typeof agent.id === "string" ? [agent.id] : [],
  );
}

/**
 * The change that saves `draft` as the agent at `at` in the list, or adds
 * it at the end; the default agent follows an id that changes.
 */
export function savedAgent(file: StartFile, at: number | null, draft: AgentDraft): StartChange {
  const list = [...agentList(file)];
  const was = at === null ? undefined : list[at];
  const agent = agentOf(draft, isAgent(was) ? was : undefined);
  if (at === null) list.push(agent);
  else list[at] = agent;
  const change: StartChange = { agents: list };
  const before = isAgent(was) ? was.id : undefined;
  if (before !== undefined && before !== agent.id && file.defaultAgent === before) {
    change.defaultAgent = agent.id as string;
  }
  return change;
}

/** The change that takes the agent at `at` out, and the default agent with it. */
export function removedAgent(file: StartFile, at: number): StartChange {
  const list = agentList(file).filter((_, n) => n !== at);
  const was = agentList(file)[at];
  const change: StartChange = { agents: list.length > 0 ? list : null };
  if (isAgent(was) && was.id !== undefined && file.defaultAgent === was.id) {
    change.defaultAgent = null;
  }
  return change;
}

/** `list` with the item at `at` moved `step` places, never past either end. */
export function moved<T>(list: readonly T[], at: number, step: 1 | -1): T[] {
  const to = at + step;
  if (at < 0 || at >= list.length || to < 0 || to >= list.length) return [...list];
  const next = [...list];
  [next[at], next[to]] = [next[to] as T, next[at] as T];
  return next;
}

/** `list` with the item at `from` moved to `to`, the place it is dropped on. */
export function movedTo<T>(list: readonly T[], from: number, to: number): T[] {
  if (from < 0 || from >= list.length || to < 0 || to >= list.length) return [...list];
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item as T);
  return next;
}

/** Where the item at `at` is once the item at `from` moved to `to`. */
export function followed(at: number, from: number, to: number): number {
  if (at === from) return to;
  if (from < at && at <= to) return at - 1;
  if (to <= at && at < from) return at + 1;
  return at;
}

/** The change that adds `draft` at the end of the list, as the default agent when `asDefault`. */
export function addedAgent(file: StartFile, draft: AgentDraft, asDefault: boolean): StartChange {
  const change = savedAgent(file, null, draft);
  if (asDefault) change.defaultAgent = draft.id.trim();
  return change;
}

/**
 * The change that makes the agent `id` the default one, or, when `on` is
 * false, no longer the default; another agent that is stays so.
 */
export function withDefaultAgent(file: StartFile, id: string, on: boolean): StartChange {
  if (on) return { defaultAgent: id };
  return file.defaultAgent === id ? { defaultAgent: null } : {};
}

/**
 * The words of a command line, as a POSIX shell splits them: by blanks,
 * but for what quotes or a backslash keep together. Nothing is expanded.
 */
export function splitCommand(line: string): string[] {
  const words: string[] = [];
  let word = "";
  let started = false;
  let quote: "'" | '"' | null = null;
  for (let i = 0; i < line.length; i += 1) {
    const c = line[i] as string;
    if (quote) {
      if (c === quote) quote = null;
      else if (c === "\\" && quote === '"' && i + 1 < line.length) word += line[++i];
      else word += c;
    } else if (c === "'" || c === '"') {
      quote = c;
      started = true;
    } else if (c === "\\" && i + 1 < line.length) {
      word += line[++i];
      started = true;
    } else if (/\s/.test(c)) {
      if (started) words.push(word);
      word = "";
      started = false;
    } else {
      word += c;
      started = true;
    }
  }
  if (started) words.push(word);
  return words;
}

/** `words` as a command line that `splitCommand` splits into them. */
export function joinCommand(words: readonly string[]): string {
  return words
    .map((w) => (/^[A-Za-z0-9_@%+=:,./~-]+$/.test(w) ? w : `'${w.replaceAll("'", `'\\''`)}'`))
    .join(" ");
}

/** A command that prints folders. */
export interface FolderCommand {
  name: string;
  run: string[];
}

/** How many folders sessions started in lately are kept unless the file says. */
export const RECENT = 20;

/** The folder sources `file` sets, each its default when it sets none. */
export interface FolderSources {
  recent: number;
  pinned: string[];
  patterns: string[];
  commands: FolderCommand[];
}

/** The folder sources `file` sets. */
export function foldersOf(file: StartFile): FolderSources {
  const folders = isObject(file.folders) ? file.folders : {};
  const commands = Array.isArray(folders.commands) ? folders.commands : [];
  return {
    recent: typeof folders.recent === "number" ? folders.recent : RECENT,
    pinned: strings(folders.pinned),
    patterns: strings(folders.patterns),
    commands: commands.flatMap((c) =>
      isObject(c) && typeof c.name === "string" && Array.isArray(c.run)
        ? [{ name: c.name, run: strings(c.run) }]
        : [],
    ),
  };
}

const FOLDER_DEFAULTS: { [K in keyof FolderSources]: FolderSources[K] } = {
  recent: RECENT,
  pinned: [],
  patterns: [],
  commands: [],
};

/**
 * The change that sets the source `key` to `value`, keeping the rest of
 * `folders` as the file has it; a source set back to its default is taken
 * out, and `folders` with it once it is empty.
 */
export function withFolders<K extends keyof FolderSources>(
  file: StartFile,
  key: K,
  value: FolderSources[K],
): StartChange {
  const folders = withSetting(
    isObject(file.folders) ? file.folders : {},
    [key],
    value,
    FOLDER_DEFAULTS[key],
  );
  return { folders: Object.keys(folders).length > 0 ? folders : null };
}
