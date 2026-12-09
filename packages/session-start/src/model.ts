import { type ChatError, chatError } from "@adroit-app/chat-core";

/** Why starting failed, with a way forward when Codex holds the session elsewhere. */
export function startError(raw: unknown): ChatError {
  const error = chatError(raw);
  if (error.code === -32602 && error.summary.includes("already has an active writer")) {
    return {
      ...error,
      summary:
        "This session is open elsewhere. Close it there before choosing Continue, or choose Fork and continue to open a copy.",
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
  /** The agent is a command the user writes. */
  command?: boolean;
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
 * The agent has sessions the form asks the host for: one of a kind does;
 * a command of no kind is unknown to the host until it runs.
 */
export function continuesSessions(agent: StartAgent): boolean {
  return Boolean(agent.kind);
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
  cwd: string;
  /** The session the form was opened to continue, offered first among the sessions. */
  resume: string;
  command: string;
}

/** A session to continue, with the agent it belongs to. */
export interface SessionPick {
  agent: string;
  id: string;
  /** Continue a copy of it, leaving it as it is. */
  fork: boolean;
}

/** What the user chose: the `start` event's detail. */
export interface StartChoice {
  agent: string;
  cwd: string;
  /** A session to continue; none starts a new one. */
  resume: string | null;
  /** The command of an agent that is one. */
  command: string | null;
  /** Continue a copy of the session `resume` names, leaving it as it is (ACP's `session/fork`). */
  fork: boolean;
}

/**
 * The choice that starts a new session as `fields` say, or continues
 * `session` with its own agent; or what is missing for one.
 */
export function startChoice(
  agents: readonly StartAgent[],
  fields: StartFields,
  session: SessionPick | null = null,
): { choice: StartChoice; problem: null } | { choice: null; problem: string } {
  const agent = agents.find((a) => a.id === (session?.agent ?? fields.agent));
  if (!agent) return { choice: null, problem: "Choose an agent" };
  const cwd = fields.cwd.trim();
  if (!cwd) return { choice: null, problem: "Choose the folder the agent works in" };
  const command = agent.command ? fields.command.trim() : "";
  if (agent.command && !command) {
    return { choice: null, problem: "Write the command that starts the agent" };
  }
  const resume = session?.id.trim() ?? "";
  const fork = Boolean(resume) && Boolean(session?.fork);
  return {
    choice: { agent: agent.id, cwd, resume: resume || null, command: command || null, fork },
    problem: null,
  };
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

/** Where the listing of one agent's sessions in the chosen folder stands. */
export type Listing =
  | { state: "asking" }
  | ({ state: "listed" } & SessionList)
  | { state: "refused"; why: unknown };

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

/** A session offered in the chosen folder, with its agent and how it is continued. */
export interface SessionRow {
  agent: StartAgent;
  session: SessionChoice;
  /** The session the form was opened to continue. */
  named: boolean;
  actions: SessionAction[];
}

function newestFirst(a: SessionRow, b: SessionRow): number {
  const at = (row: SessionRow) => {
    const t = Date.parse(row.session.updatedAt ?? "");
    return Number.isNaN(t) ? -Infinity : t;
  };
  const [x, y] = [at(a), at(b)];
  return x === y ? 0 : y > x ? 1 : -1;
}

/**
 * Every agent's sessions in the chosen folder, newest first. The session
 * the form was opened for is offered first once its agent's listing leaves
 * it out.
 */
export function sessionRows(
  agents: readonly StartAgent[],
  listings: ReadonlyMap<string, Listing>,
  named: { agent: string; id: string } | null,
  canShow: boolean,
): SessionRow[] {
  const rows: SessionRow[] = [];
  for (const agent of agents) {
    const listing = listings.get(agent.id);
    if (listing?.state !== "listed") continue;
    for (const session of listing.sessions) {
      rows.push({
        agent,
        session,
        named: named?.agent === agent.id && named.id === session.id,
        actions: sessionActions(session, { forks: listing.forks, canShow }),
      });
    }
  }
  rows.sort(newestFirst);
  const owner = named ? agents.find((a) => a.id === named.agent) : undefined;
  if (named && owner && listings.get(owner.id)?.state !== "asking" && !rows.some((r) => r.named)) {
    rows.unshift({ agent: owner, session: { id: named.id }, named: true, actions: ["continue"] });
  }
  return rows;
}

/** How many sessions an agent listed; nothing for none, or until it has. */
export function sessionCount(listing: Listing | undefined): number | null {
  if (listing?.state !== "listed") return null;
  return listing.sessions.length || null;
}

/** How many sessions every agent listed together; nothing for none, or until each has answered. */
export function folderSessionCount(listings: ReadonlyMap<string, Listing>): number | null {
  const all = [...listings.values()];
  if (all.some((l) => l.state === "asking")) return null;
  const total = all.reduce((n, l) => n + (l.state === "listed" ? l.sessions.length : 0), 0);
  return total || null;
}

/** The agents whose listing was refused, with why. */
export function refusals(
  agents: readonly StartAgent[],
  listings: ReadonlyMap<string, Listing>,
): { agent: StartAgent; why: unknown }[] {
  return agents.flatMap((agent) => {
    const listing = listings.get(agent.id);
    return listing?.state === "refused" ? [{ agent, why: listing.why }] : [];
  });
}

/** A folder offered to work in. */
export interface FolderChoice {
  path: string;
  /** How the folder is shown; its last part when left out. */
  name?: string | null;
  /** Shown after the folder. */
  description?: string | null;
  /** The agent that last ran there, for a folder a session started in. */
  agent?: string | null;
  /** When it was last used, in RFC 3339. */
  usedAt?: string | null;
}

/**
 * Where a group of folders comes from: a folder source the host sets, the
 * folders the chosen agent has sessions in, or the folders that complete
 * what is typed.
 */
export type FolderSource =
  | { kind: "recent" }
  | { kind: "pinned" }
  | { kind: "patterns" }
  | { kind: "command"; name: string }
  | { kind: "sessions" };

/** The folders one source offers, or why it offers none. */
export interface FolderGroup {
  source: FolderSource;
  folders: FolderChoice[];
  /** Why the source offers nothing: the last line a failed command printed to its standard error. */
  failure?: string | null;
}

/** A folder under the folder field. */
export interface FolderSuggestion {
  path: string;
  name: string;
  description: string | null;
  agent: string | null;
  usedAt: string | null;
  /** It completes the typed path, and picking it goes on into it. */
  completion: boolean;
}

/** A group under the folder field. */
export interface ShownGroup {
  source: FolderSource | { kind: "completion" };
  folders: FolderSuggestion[];
  failure: string | null;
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

/** The last part of `path`, by which a folder is named unless its source names it. */
export function folderName(path: string): string {
  const parts = path.split("/").filter(Boolean);
  return parts.at(-1) ?? path;
}

/**
 * The groups the folder field offers: the host's recent folders, unless the
 * sources hold their own, which then take when and by which agent from the
 * host's; the sources' groups; and last the folders the agent has sessions in.
 */
export function offeredGroups(options: {
  recent: readonly FolderChoice[];
  sources: readonly FolderGroup[];
  sessions: readonly FolderChoice[] | FolderGroup;
}): FolderGroup[] {
  const own = options.sources.some((g) => g.source.kind === "recent");
  const known = new Map(options.recent.map((f) => [samePath(f.path, null), f]));
  const sources = options.sources.map((group) =>
    group.source.kind === "recent"
      ? {
          ...group,
          folders: group.folders.map((folder) => {
            const was = known.get(samePath(folder.path, null));
            return was
              ? { ...folder, agent: was.agent ?? null, usedAt: was.usedAt ?? null }
              : folder;
          }),
        }
      : group,
  );
  const sessions: FolderGroup =
    "source" in options.sessions
      ? options.sessions
      : { source: { kind: "sessions" }, folders: [...options.sessions] };
  const recent: FolderGroup[] = own
    ? []
    : [{ source: { kind: "recent" }, folders: [...options.recent] }];
  return [...recent, ...sources, sessions];
}

/**
 * The groups to show under the folder field, each folder in the first
 * group that offers it. Until the field is edited every group is shown,
 * and a failed source with why; once it is, the folders whose path or name
 * holds what is typed, then the folders that complete it.
 */
export function folderGroups(options: {
  groups: readonly FolderGroup[];
  completions: readonly string[];
  typed: string;
  edited: boolean;
  home: string | null;
}): ShownGroup[] {
  const { home, edited } = options;
  const seen = new Set<string>();
  const wanted = samePath(options.typed, home).toLowerCase();
  const typedName = options.typed.trim().toLowerCase();
  const shown: ShownGroup[] = [];
  for (const group of options.groups) {
    const folders: FolderSuggestion[] = [];
    for (const folder of group.folders) {
      const key = samePath(folder.path, home);
      if (seen.has(key)) continue;
      seen.add(key);
      const name = folder.name || folderName(folder.path);
      const matches =
        !edited || key.toLowerCase().includes(wanted) || name.toLowerCase().includes(typedName);
      if (!matches) continue;
      folders.push({
        path: folder.path,
        name,
        description: folder.description ?? null,
        agent: folder.agent ?? null,
        usedAt: folder.usedAt ?? null,
        completion: false,
      });
    }
    const failure = edited ? null : (group.failure ?? null);
    if (folders.length > 0 || failure) shown.push({ source: group.source, folders, failure });
  }
  if (edited) {
    const completions = options.completions
      .filter((path) => !seen.has(samePath(path, home)))
      .map((path) => ({
        path,
        name: folderName(path),
        description: null,
        agent: null,
        usedAt: null,
        completion: true,
      }));
    if (completions.length > 0) {
      shown.push({ source: { kind: "completion" }, folders: completions, failure: null });
    }
  }
  return shown;
}

/** What is typed names a folder by its path rather than filtering by name. */
export function isPath(typed: string): boolean {
  const t = typed.trim();
  return t.startsWith("/") || t.startsWith("~");
}

/**
 * The folder the filter chooses: a typed path itself, as typed, or the
 * first folder shown for a name; none for nothing typed or shown.
 */
export function filteredChoice(shown: readonly ShownGroup[], typed: string): string | null {
  const t = typed.trim();
  if (!t) return null;
  if (isPath(t)) return t;
  return shown.flatMap((g) => g.folders)[0]?.path ?? null;
}

/** The row among `rows` of the folder `cwd` names, written from home or not; -1 for none. */
export function activeFolder(
  rows: readonly { path: string }[],
  cwd: string,
  home: string | null,
): number {
  const chosen = samePath(cwd, home);
  return chosen ? rows.findIndex((r) => samePath(r.path, home) === chosen) : -1;
}

/** The folder `path` is in, written from home. */
export function folderParent(path: string, home: string | null): string {
  const full = samePath(path, home);
  const cut = full.lastIndexOf("/");
  return homePath(cut > 0 ? full.slice(0, cut) : "/", home);
}

/** The chosen folder by its name, `name` when its source gave one, and its full path; none for no folder. */
export function folderHeading(
  cwd: string,
  home: string | null,
  name?: string | null,
): { name: string; path: string } | null {
  const path = samePath(cwd, home);
  return path ? { name: name || folderName(path), path } : null;
}

/** How a group under the folder field is titled; `agent` names the chosen agent. */
export function groupTitle(source: ShownGroup["source"], agent: string): string {
  switch (source.kind) {
    case "recent":
      return "Recent";
    case "pinned":
      return "Pinned";
    case "patterns":
      return "Patterns";
    case "command":
      return source.name;
    case "sessions":
      return `Sessions of ${agent}`;
    case "completion":
      return "Inside the typed folder";
  }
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
