import type { BackgroundWork } from "./acp.ts";
import {
  backgroundKeys,
  isWorking,
  subagentResult,
  terminalResult,
  UNREPORTED_WORK,
  workOf,
} from "./reduce.ts";
import type {
  BackgroundEndEntry,
  BackgroundResult,
  ChatState,
  Span,
  Subagent,
  TerminalView,
} from "./state.ts";

/** How long a finished line stays in the background list after its work left it, in ms. */
export const BACKGROUND_LINGER = 5_000;

/** How a piece of background work stands; `ended` when the connection closed before it was over. */
export type BackgroundState = "running" | "done" | "failed" | "ended";

/** One line of the work running in the background. */
export interface BackgroundLine {
  /** A subagent, a shell, or any other work the agent lists. */
  type: "subagent" | "terminal" | "other";
  /** Other work's type as the agent lists it (`tool_call`, `_acp-adapter/task`, …). */
  kind?: string;
  /** The subagent's session id, the terminal's id, or what tells other work apart in the list. */
  id: string;
  /** The subagent's title, the shell's command, or the other work's title or description; none when not known. */
  name: string | null;
  /** What it is doing now: a subagent's latest step, or what it was given, or a shell's last line of output; none once finished. */
  doing: string | null;
  state: BackgroundState;
  /** How long it has run, or ran, in ms; none when not known. */
  elapsed: number | null;
  /** What a task last reported doing; absent until it reports something. */
  progress?: TaskProgress;
  /** Why the agent cannot say what unreported work is; absent when it gives no reason the Chat knows. */
  reason?: UnreportedReason;
  /** The user asked to stop this work, which the agent cannot name, and it is listed yet. */
  stopAsked?: true;
}

/** What a background task last reported doing, each part none when not told. */
export interface TaskProgress {
  /** A one-line status. */
  summary: string | null;
  /** The tool the task called last. */
  lastTool: string | null;
  /** What the task has spent so far, as far as the agent counts it. */
  usage: {
    totalTokens: number | null;
    toolUses: number | null;
    durationMs: number | null;
  } | null;
}

/**
 * Why the agent lists work it cannot account for: it says something runs
 * but names no task (`native_running`), it lost track of its work
 * (`uncertain`), or it reported work before and can account for none now
 * (`coverage_lost`).
 */
export type UnreportedReason = "native_running" | "uncertain" | "coverage_lost";

/**
 * The work running in the background, a line each, in the order the agent
 * lists it; then the work that left the list less than `BACKGROUND_LINGER`
 * before `now`, finished. Without a list, as v1 has none, the running lines
 * are the subagents still working once the foreground is not.
 */
export function backgroundLines(state: ChatState, now: number): BackgroundLine[] {
  const running = runningLines(state, now);
  const shown = new Set(running.map((l) => `${l.type}:${l.id}`));
  const finished = state.entries.flatMap((e) => {
    if (e.kind !== "background-end" || !e.at || now - e.at.time >= BACKGROUND_LINGER) return [];
    if (shown.has(`${e.work.type}:${e.work.id}`)) return [];
    const line = lineOf(state, e.work, now);
    if (!line || !e.result) return [];
    shown.add(`${e.work.type}:${e.work.id}`);
    return [{ ...line, doing: null, state: e.result.state, elapsed: elapsedOf(e.result) }];
  });
  return [...running, ...finished];
}

/** How much work runs in the background: as many as its list shows running. */
export function backgroundRunning(state: ChatState): number {
  return runningLines(state, 0).length;
}

function runningLines(state: ChatState, now: number): BackgroundLine[] {
  if (!state.background) {
    if (isWorking(state)) return [];
    return Object.values(state.subagents)
      .filter(isWorking)
      .map((s) => subagentLine(s, now));
  }
  const keys = backgroundKeys(state.background);
  return state.background.map((w, i) => {
    const key = keys[i] ?? "";
    const since = state.backgroundSince[key];
    const listedFor = since === undefined ? null : now - since;
    const work = workOf(w);
    const line = work
      ? (lineOf(state, work, now) ?? { ...UNKNOWN, ...work })
      : otherLine(state, w, key, now);
    return { ...line, state: "running", elapsed: line.elapsed ?? listedFor };
  });
}

const UNKNOWN = { name: null, doing: null, state: "running", elapsed: null } as const;

/** Other work the agent lists, named and timed from what it carries. */
function otherLine(
  state: ChatState,
  work: BackgroundWork,
  key: string,
  now: number,
): BackgroundLine {
  const fields = work as Record<string, unknown>;
  const text = (field: string) => {
    const value = fields[field];
    return typeof value === "string" && value !== "" ? value : null;
  };
  const line = { ...UNKNOWN, type: "other" as const, kind: work.type, id: key };
  if (work.type === "tool_call") {
    const id = text("toolCallId");
    const tool = state.entries.find((e) => e.kind === "tool" && e.id === id);
    if (tool?.kind !== "tool") return line;
    return { ...line, name: tool.title || null, elapsed: spanned(tool.times, now) };
  }
  if (work.type === UNREPORTED_WORK) {
    const { reason } = fields;
    return {
      ...line,
      ...(isReason(reason) ? { reason } : {}),
      ...(state.stopAsked ? { stopAsked: true } : {}),
    };
  }
  const description = text("description") ?? text("title");
  const taskType = text("taskType");
  const named = { ...line, name: description ?? taskType, doing: description ? taskType : null };
  if (work.type !== "_acp-adapter/task") return named;
  const startedAt = numberIn(recordIn(recordIn(fields._meta)?.acpAdapter)?.startedAt);
  const progress = progressOf(fields.progress);
  return {
    ...named,
    ...(startedAt === null ? {} : { elapsed: now - startedAt }),
    ...(progress ? { progress } : {}),
  };
}

const UNREPORTED_REASONS = ["native_running", "uncertain", "coverage_lost"] as const;

const isReason = (value: unknown): value is UnreportedReason =>
  UNREPORTED_REASONS.some((r) => r === value);

/** A task's progress as its latest report tells it; none when it tells nothing readable. */
function progressOf(value: unknown): TaskProgress | null {
  const progress = recordIn(value);
  if (!progress) return null;
  const textIn = (v: unknown) => (typeof v === "string" && v !== "" ? v : null);
  const usage = recordIn(progress.usage);
  const spent = usage && {
    totalTokens: numberIn(usage.totalTokens),
    toolUses: numberIn(usage.toolUses),
    durationMs: numberIn(usage.durationMs),
  };
  const told = {
    summary: textIn(progress.summary),
    lastTool: textIn(progress.lastTool),
    usage: spent && Object.values(spent).some((n) => n !== null) ? spent : null,
  };
  return Object.values(told).some((v) => v !== null) ? told : null;
}

function recordIn(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function numberIn(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** How background work that left the list ended, for the transcript's line. */
export interface BackgroundEnd {
  name: string | null;
  state: Exclude<BackgroundState, "running">;
  /** How long it ran, in ms; none when not known. */
  elapsed: number | null;
  /** When it finished, in ms since the epoch; none when not known. */
  endedAt: number | null;
}

/** How the run of work `entry` saw leave the background ended; none until it has. */
export function backgroundEnd(state: ChatState, entry: BackgroundEndEntry): BackgroundEnd | null {
  const result = entry.result;
  if (!result) return null;
  const endedAt =
    entry.work.type === "subagent"
      ? (result.times?.endedAt ?? entry.at?.time ?? null)
      : (entry.at?.time ?? null);
  const line = lineOf(state, entry.work, endedAt ?? 0);
  return { name: line?.name ?? null, state: result.state, elapsed: elapsedOf(result), endedAt };
}

/**
 * How the subagent or terminal `work` stands at `now`, as its line in the
 * background list says; none when it is not known.
 */
export function backgroundLine(
  state: ChatState,
  work: { type: "subagent" | "terminal"; id: string },
  now: number,
): BackgroundLine | null {
  return lineOf(state, work, now);
}

function lineOf(
  state: ChatState,
  work: { type: "subagent" | "terminal"; id: string },
  now: number,
): BackgroundLine | null {
  if (work.type === "subagent") {
    const subagent = state.subagents[work.id];
    return subagent ? subagentLine(subagent, now) : null;
  }
  const terminal = state.terminals[work.id];
  return terminal ? terminalLine(terminal, now) : null;
}

function subagentLine(subagent: Subagent, now: number): BackgroundLine {
  const running = isWorking(subagent);
  const steps = subagent.entries.filter((e) => e.kind === "tool");
  return {
    type: "subagent",
    id: subagent.sessionId,
    name: subagent.title,
    doing: running ? (steps[steps.length - 1]?.title ?? subagent.description) : null,
    state: running ? "running" : subagentResult(subagent),
    elapsed: spanned(subagent.times, running ? now : null),
  };
}

function terminalLine(terminal: TerminalView, now: number): BackgroundLine {
  const result = terminalResult(terminal);
  const running = result === null;
  const lines = terminal.output.split("\n").filter((l) => l.trim() !== "");
  return {
    type: "terminal",
    id: terminal.id,
    name: terminal.command,
    doing: running ? (lines[lines.length - 1]?.trim() ?? null) : null,
    state: result ?? "running",
    elapsed: terminal.durationMs ?? spanned(terminal.times, running ? now : null),
  };
}

/** How long a run took, as the agent told it or as it was timed. */
function elapsedOf(result: BackgroundResult): number | null {
  const { times } = result;
  if (result.durationMs !== undefined) return result.durationMs;
  return times?.startedAt != null && times.endedAt !== null
    ? times.endedAt - times.startedAt
    : null;
}

/** How long `times` span, up to `now` while the work runs; none once it is over with no known end. */
function spanned(times: Span | undefined, now: number | null): number | null {
  const until = times?.endedAt ?? now;
  if (!times || times.startedAt === null || until === null) return null;
  return until - times.startedAt;
}
