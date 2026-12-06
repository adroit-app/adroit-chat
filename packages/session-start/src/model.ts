/** An agent the host can start, as the start form offers it. */
export interface StartAgent {
  id: string;
  label: string;
  description?: string;
  /** What the agent calls a session to continue, when it can continue one. */
  resume?: string;
  /** The agent is a command the user writes. */
  command?: boolean;
}

/**
 * How a session that may still run elsewhere is continued: a copy of it,
 * which leaves it as it is, or the session itself.
 */
export type Takeover = "fork" | "resume";

/** What the form holds, as the user left it. */
export interface StartFields {
  agent: string | null;
  cwd: string;
  resume: string;
  command: string;
  /** How a session that may still run elsewhere is continued; a copy when left out. */
  takeover?: Takeover;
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
 * The choice `fields` make among `agents`, or what is missing for one.
 * `forkOffered` says the form offers to continue a copy of the session to
 * continue, which it is unless the user chose to continue the session itself.
 */
export function startChoice(
  agents: readonly StartAgent[],
  fields: StartFields,
  forkOffered = false,
): { choice: StartChoice; problem: null } | { choice: null; problem: string } {
  const agent = agents.find((a) => a.id === fields.agent);
  if (!agent) return { choice: null, problem: "Choose an agent" };
  const cwd = fields.cwd.trim();
  if (!cwd) return { choice: null, problem: "Choose the folder the agent works in" };
  const command = agent.command ? fields.command.trim() : "";
  if (agent.command && !command) {
    return { choice: null, problem: "Write the command that starts the agent" };
  }
  const resume = agent.resume ? fields.resume.trim() : "";
  const fork = Boolean(resume) && forkOffered && (fields.takeover ?? "fork") === "fork";
  return {
    choice: { agent: agent.id, cwd, resume: resume || null, command: command || null, fork },
    problem: null,
  };
}

/** A session the chosen agent has in the chosen folder, offered to continue. */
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
 * The listed session `resume` names, when it may still be running elsewhere
 * and no window of the host holds it; none otherwise.
 */
export function liveSession(
  sessions: readonly SessionChoice[],
  resume: string,
): SessionChoice | null {
  const id = resume.trim();
  const session = sessions.find((s) => s.id === id);
  return session?.live && !session.open ? session : null;
}

/**
 * The sessions to offer for what is typed in the session field: those whose
 * title or id holds it, most recent first. Once the field holds the id of
 * the one session it matches, there is nothing left to offer.
 */
export function sessionSuggestions(
  sessions: readonly SessionChoice[],
  typed: string,
): SessionChoice[] {
  const wanted = typed.trim().toLowerCase();
  const matching = sessions.filter(
    (s) => s.id.toLowerCase().includes(wanted) || (s.title ?? "").toLowerCase().includes(wanted),
  );
  if (matching.length === 1 && matching[0]?.id === typed.trim()) return [];
  return matching
    .map((session) => {
      const at = Date.parse(session.updatedAt ?? "");
      return { session, at: Number.isNaN(at) ? -Infinity : at };
    })
    .sort((a, b) => (a.at === b.at ? 0 : b.at > a.at ? 1 : -1))
    .map(({ session }) => session);
}

/** A folder offered to work in. */
export interface FolderChoice {
  path: string;
  /** The agent that last ran there, for a folder the host started a session in. */
  agent?: string | null;
  /** When it was last used, in RFC 3339. */
  usedAt?: string | null;
}

/**
 * Where a folder offered comes from: the host's recent folders, those the
 * agent has sessions in, or the folders that complete what is typed.
 */
export type FolderKind = "recent" | "sessions" | "completion";

/** A folder under the folder field. */
export interface FolderSuggestion {
  path: string;
  kind: FolderKind;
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

function time(at: string | null | undefined): number {
  const parsed = Date.parse(at ?? "");
  return Number.isNaN(parsed) ? -Infinity : parsed;
}

/**
 * The folders to offer under the folder field: the host's recent folders and
 * those the agent has sessions in, each once and newest first, then the
 * folders that complete what is typed. Until the field is edited every
 * folder is offered; once it is, those whose path holds what is typed. Once
 * the field holds the one folder it matches, there is nothing left to offer.
 */
export function folderSuggestions(options: {
  recent: readonly FolderChoice[];
  sessions: readonly FolderChoice[];
  completions: readonly string[];
  typed: string;
  edited: boolean;
  home: string | null;
}): FolderSuggestion[] {
  const { home } = options;
  const known = new Map<string, FolderSuggestion>();
  const add = (folder: FolderChoice, kind: FolderKind) => {
    const key = samePath(folder.path, home);
    const was = known.get(key);
    const usedAt = folder.usedAt ?? null;
    if (!was) {
      known.set(key, { path: folder.path, kind, agent: folder.agent ?? null, usedAt });
    } else if (time(usedAt) > time(was.usedAt)) {
      was.usedAt = usedAt;
    }
  };
  for (const folder of options.recent) add(folder, "recent");
  for (const folder of options.sessions) add(folder, "sessions");
  const wanted = samePath(options.typed, home).toLowerCase();
  const folders = [...known.entries()]
    .filter(([key]) => !options.edited || key.toLowerCase().includes(wanted))
    .map(([, folder]) => folder)
    .sort((a, b) => {
      const [at, bt] = [time(a.usedAt), time(b.usedAt)];
      return at === bt ? 0 : bt > at ? 1 : -1;
    });
  const completions: FolderSuggestion[] = options.edited
    ? options.completions
        .filter((path) => !known.has(samePath(path, home)))
        .map((path) => ({ path, kind: "completion", agent: null, usedAt: null }))
    : [];
  const shown = [...folders, ...completions];
  const only = shown.length === 1 ? shown[0] : undefined;
  if (only && samePath(only.path, home) === samePath(options.typed, home)) return [];
  return shown;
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
