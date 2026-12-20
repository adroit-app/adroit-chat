import { type ChatError, type ContentBlock, chatError } from "@adroit-app/chat-core";

/** Why starting failed, with a way forward when Codex holds the session elsewhere. */
export function startError(raw: unknown): ChatError {
  const error = chatError(raw);
  if (error.code === -32602 && error.summary.includes("already has an active writer")) {
    return {
      ...error,
      summary:
        "This session is open elsewhere. Close it there before continuing it, or continue a copy of it.",
    };
  }
  return error;
}

/**
 * An agent the host can start, as the start form offers it: one the user
 * set up, or a kind of agent as it runs by itself.
 */
export interface StartAgent {
  /** The agent's id, which the start choice carries. */
  id: string;
  /** The user's name for it, when they gave one. */
  name?: string | null;
  /** Which agent it runs, by its kind's name (`claude`, `codex`, `acp`, …). */
  kind?: string | null;
  /** How the agent is named: its name, or its kind's. */
  label: string;
  description?: string;
}

/** How each kind of agent is named. */
export const KIND_LABELS: Readonly<Record<string, string>> = {
  claude: "Claude Code",
  codex: "Codex",
  gemini: "Gemini CLI",
  qwen: "Qwen Code",
  opencode: "OpenCode",
  goose: "Goose",
  antigravity: "Antigravity CLI",
  pi: "Pi",
  acp: "ACP agent",
};

/** The kind `agent` runs, for an agent whose label does not already say it. */
export function agentKind(agent: StartAgent): string | null {
  if (!agent.kind) return null;
  const kind = KIND_LABELS[agent.kind] ?? agent.kind;
  return kind === agent.label ? null : kind;
}

/**
 * The agent the form starts on, among `agents`: the one the host chose, the
 * one the last session started with, the default agent, or the first.
 */
export function preselectedAgent(
  agents: readonly StartAgent[],
  options: {
    chosen: string | null | undefined;
    recent: readonly FolderChoice[];
    defaultAgent: string | null | undefined;
  },
): string | null {
  const offered = (id: string | null | undefined) =>
    id != null && agents.some((a) => a.id === id) ? id : null;
  return (
    offered(options.chosen) ??
    options.recent.map((f) => offered(f.agent)).find((id) => id !== null) ??
    offered(options.defaultAgent) ??
    agents[0]?.id ??
    null
  );
}

/** What the form holds, as the user left it. */
export interface StartFields {
  /** The agent a new session runs. */
  agent: string | null;
  /** The folder it works in; empty for the scratch folder. */
  cwd: string;
}

/** A session picked to continue. */
export interface SessionPick {
  id: string;
  /** Continue a copy of it, leaving it as it is. */
  fork: boolean;
}

/** What the session is started with besides where and with which agent. */
export interface StartWith {
  /** A session to continue; none starts a new one. */
  session?: SessionPick | null;
  /** The first prompt, as ACP content; none to start with none. */
  prompt?: ContentBlock[] | null;
  /** The settings to start with, as the screen shows them, by option id. */
  options?: Record<string, string>;
}

/** What the user chose, for the host to start the session as. */
export interface StartChoice {
  agent: string;
  /** The folder; none for the scratch folder. */
  cwd: string | null;
  /** The first prompt, as ACP content; none to start with none. */
  prompt: ContentBlock[] | null;
  /** A session to continue; none starts a new one. */
  resume: string | null;
  /** Continue a copy of the session `resume` names, leaving it as it is (ACP's `session/fork`). */
  fork: boolean;
  /** The settings to start with, as the screen shows them, by option id. */
  options: Record<string, string>;
}

/** The choice that starts a session as `fields` and `start` say, or what is missing for one. */
export function startChoice(
  agents: readonly StartAgent[],
  fields: StartFields,
  { session = null, prompt = null, options = {} }: StartWith = {},
): { choice: StartChoice; problem: null } | { choice: null; problem: string } {
  const agent = agents.find((a) => a.id === fields.agent);
  if (!agent) return { choice: null, problem: "Choose an agent" };
  const resume = session?.id.trim() || null;
  return {
    choice: {
      agent: agent.id,
      cwd: fields.cwd.trim() || null,
      prompt: prompt?.length ? prompt : null,
      resume,
      fork: Boolean(resume && session?.fork),
      options,
    },
    problem: null,
  };
}

/** Why a prompt does not start the session once `names` can no longer be as picked. */
export function picksLost(names: readonly string[]): string {
  return `What was picked for ${names.join(", ")} is no longer offered.`;
}

/** A session an agent has in the chosen folder, offered to continue. */
export interface SessionChoice {
  id: string;
  title?: string | null;
  /** When it last changed, in RFC 3339. */
  updatedAt?: string | null;
  /** Another window of the host holds it. */
  open?: boolean;
  /**
   * It changed so recently that it may still be running elsewhere, as in a
   * terminal, where continuing it here too would corrupt it.
   */
  live?: boolean;
}

/** The sessions an agent has in a folder, and whether it can continue a copy of one. */
export interface SessionList {
  sessions: SessionChoice[];
  /** The agent forks sessions (ACP's `session/fork`). */
  forks: boolean;
}

/** What a host listed: a bare list is the sessions of an agent that does not fork them. */
export function sessionList(listed: SessionChoice[] | SessionList): SessionList {
  return Array.isArray(listed) ? { sessions: listed, forks: false } : listed;
}

/**
 * How a session is offered: bring forward the window that holds it,
 * continue a copy of it, or continue it.
 */
export type SessionAction = "show" | "fork" | "continue";

/**
 * The ways to continue `session`, the first the one to take: a session
 * that may still run elsewhere is copied when its agent forks.
 */
export function sessionActions(
  session: SessionChoice,
  options: { forks: boolean; canShow: boolean },
): SessionAction[] {
  if (session.open && options.canShow) return ["show"];
  if (session.live && !session.open && options.forks) return ["fork", "continue"];
  return ["continue"];
}

/** What picking `session` does: the way it is offered first, or a copy when `copy` asks for one the agent makes. */
export function pickedAction(
  session: SessionChoice,
  options: { forks: boolean; canShow: boolean },
  copy: boolean,
): SessionAction {
  const [first = "continue"] = sessionActions(session, options);
  return copy && first !== "show" && options.forks ? "fork" : first;
}

function updatedAt(session: SessionChoice): number {
  const at = Date.parse(session.updatedAt ?? "");
  return Number.isNaN(at) ? -Infinity : at;
}

/**
 * The sessions the picker lists, newest first, narrowed by `query` in their
 * title, "Untitled" for none, or their id; `named` first, listed or not.
 */
export function pickerRows(
  sessions: readonly SessionChoice[],
  query: string,
  named: string | null = null,
): SessionChoice[] {
  const wanted = query.trim().toLowerCase();
  const rows = sessions
    .filter(
      (s) =>
        !wanted ||
        (s.title || "Untitled").toLowerCase().includes(wanted) ||
        s.id.toLowerCase().includes(wanted),
    )
    .sort((a, b) => updatedAt(b) - updatedAt(a) || 0);
  if (!named) return rows;
  const at = rows.findIndex((s) => s.id === named);
  if (at >= 0) {
    const [row] = rows.splice(at, 1);
    return row ? [row, ...rows] : rows;
  }
  return wanted ? rows : [{ id: named }, ...rows];
}

/** How the Continues field names `session`: its title, where it runs or when it last changed. */
export function continuesLabel(session: SessionChoice, now: number): string {
  const when = session.open ? "open in another window" : ago(session.updatedAt, now);
  return [session.title || `Untitled (${shortId(session.id)})`, when].filter(Boolean).join(" · ");
}

/** A folder offered to work in, as a session started there. */
export interface FolderChoice {
  path: string;
  /** The agent that last ran there. */
  agent?: string | null;
  /** When it was last used, in RFC 3339. */
  usedAt?: string | null;
}

/** A folder offered under the folder field. */
export interface FolderOption {
  /** The scratch folder, a folder used lately, or one that completes a typed path. */
  kind: "scratch" | "recent" | "completion";
  /** The folder; empty for the scratch folder. */
  path: string;
  name: string;
  /** The folder it is in, written from home. */
  parent: string;
  agent: string | null;
  usedAt: string | null;
}

/** `path` written from `~` when it is in `home`. */
export function homePath(path: string, home: string | null): string {
  if (!home) return path;
  if (path === home) return "~";
  return path.startsWith(`${home}/`) ? `~${path.slice(home.length)}` : path;
}

function expandHome(path: string, home: string | null): string {
  if (!home) return path;
  if (path === "~") return home;
  return path.startsWith("~/") ? `${home}${path.slice(1)}` : path;
}

function samePath(path: string, home: string | null): string {
  const expanded = expandHome(path.trim(), home);
  return expanded.length > 1 ? expanded.replace(/\/+$/, "") : expanded;
}

/** The last part of `path`, by which a folder is named. */
export function folderName(path: string): string {
  const parts = path.split("/").filter(Boolean);
  return parts.at(-1) ?? path;
}

/** The folder `path` is in, written from home. */
export function folderParent(path: string, home: string | null): string {
  const full = samePath(path, home);
  const cut = full.lastIndexOf("/");
  return homePath(cut > 0 ? full.slice(0, cut) : "/", home);
}

/** What is typed names a folder by its path rather than filtering by name. */
export function isPath(typed: string): boolean {
  const t = typed.trim();
  return t.startsWith("/") || t.startsWith("~");
}

const SCRATCH = "Scratch";

/**
 * The folders the field offers: the scratch folder, then the folders used
 * lately, the scratch folder among them left out; narrowed by what is
 * typed in their name or path, and after a typed path the folders that
 * complete it.
 */
export function folderOptions(options: {
  recent: readonly FolderChoice[];
  completions: readonly string[];
  typed: string;
  home: string | null;
  scratch: string | null;
}): FolderOption[] {
  const { home } = options;
  const typed = options.typed.trim();
  const wanted = samePath(typed, home).toLowerCase();
  const name = typed.toLowerCase();
  const scratch = options.scratch ? samePath(options.scratch, home) : null;
  const seen = new Set<string>(scratch ? [scratch] : []);
  const shown: FolderOption[] = [];
  if (!typed || (!isPath(typed) && SCRATCH.toLowerCase().includes(name))) {
    shown.push({
      kind: "scratch",
      path: "",
      name: SCRATCH,
      parent: "",
      agent: null,
      usedAt: null,
    });
  }
  for (const folder of options.recent) {
    const key = samePath(folder.path, home);
    if (seen.has(key)) continue;
    seen.add(key);
    const named = folderName(key);
    if (typed && !key.toLowerCase().includes(wanted) && !named.toLowerCase().includes(name)) {
      continue;
    }
    shown.push({
      kind: "recent",
      path: folder.path,
      name: named,
      parent: folderParent(key, home),
      agent: folder.agent ?? null,
      usedAt: folder.usedAt ?? null,
    });
  }
  if (isPath(typed)) {
    for (const path of options.completions) {
      if (seen.has(samePath(path, home))) continue;
      shown.push({
        kind: "completion",
        path,
        name: folderName(path),
        parent: folderParent(path, home),
        agent: null,
        usedAt: null,
      });
    }
  }
  return shown;
}

/** The chosen folder by its name and its path from home; no folder, or the scratch folder, is Scratch. */
export function folderHeading(
  cwd: string,
  home: string | null,
  scratch: string | null,
): { name: string; path: string; scratch: boolean } {
  const path = samePath(cwd, home);
  const scratchPath = scratch ? samePath(scratch, home) : null;
  if (!path || path === scratchPath) {
    return { name: SCRATCH, path: scratchPath ? homePath(scratchPath, home) : "", scratch: true };
  }
  return { name: folderName(path), path: homePath(path, home), scratch: false };
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

function count(n: number, unit: string): string {
  return `${n} ${unit}${n === 1 ? "" : "s"} ago`;
}

/** How long before `now` (milliseconds since the epoch) `time` was, in words; nothing for no time. */
export function ago(time: string | null | undefined, now: number): string {
  const at = Date.parse(time ?? "");
  if (Number.isNaN(at)) return "";
  const past = now - at;
  if (past < MINUTE) return "just now";
  if (past < HOUR) return count(Math.floor(past / MINUTE), "minute");
  if (past < DAY) return count(Math.floor(past / HOUR), "hour");
  if (past < 2 * DAY) return "yesterday";
  if (past < 14 * DAY) return count(Math.floor(past / DAY), "day");
  if (past < 60 * DAY) return count(Math.floor(past / (7 * DAY)), "week");
  if (past < 365 * DAY) return count(Math.floor(past / (30 * DAY)), "month");
  return count(Math.floor(past / (365 * DAY)), "year");
}

/** An id short enough to tell sessions apart at a glance. */
export function shortId(id: string): string {
  return id.slice(0, 8);
}

/**
 * The suggestion `step` (1 down, -1 up) moves to from `current` among
 * `length`, round at either end; -1 for none.
 */
export function nextSuggestion(current: number, step: 1 | -1, length: number): number {
  if (length === 0) return -1;
  if (current < 0) return step === 1 ? 0 : length - 1;
  return (current + step + length) % length;
}
