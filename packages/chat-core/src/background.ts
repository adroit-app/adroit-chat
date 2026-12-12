import { isWorking, lastTurn, workOf } from "./reduce.ts";
import type { BackgroundEndEntry, ChatState, Span, Subagent, TerminalView } from "./state.ts";

/** How long a finished line stays in the background list after its work left it, in ms. */
export const BACKGROUND_LINGER = 5_000;

/** How a piece of background work stands. */
export type BackgroundState = "running" | "done" | "failed";

/** One line of the work running in the background. */
export interface BackgroundLine {
  type: "subagent" | "terminal";
  /** The subagent's session id, or the terminal's id. */
  id: string;
  /** The subagent's title, or the shell's command; none when not known. */
  name: string | null;
  /** What it is doing now: a subagent's latest step, or what it was given, or a shell's last line of output; none once finished. */
  doing: string | null;
  state: BackgroundState;
  /** How long it has run, or ran, in ms; none when not known. */
  elapsed: number | null;
}

/**
 * The work running in the background, a line each, in the order the agent
 * lists it; then the work that left the list less than `BACKGROUND_LINGER`
 * before `now`, finished.
 */
export function backgroundLines(state: ChatState, now: number): BackgroundLine[] {
  const listed = (state.background ?? []).flatMap((w) => {
    const work = workOf(w);
    return work ? [work] : [];
  });
  const running = listed.flatMap((work) => {
    const line = lineOf(state, work, now);
    return line ? [{ ...line, state: "running" as const }] : [];
  });
  const shown = new Set(listed.map((w) => `${w.type}:${w.id}`));
  const finished = state.entries.flatMap((e) => {
    if (e.kind !== "background-end" || !e.at || now - e.at.time >= BACKGROUND_LINGER) return [];
    if (shown.has(`${e.work.type}:${e.work.id}`)) return [];
    const line = lineOf(state, e.work, now);
    if (!line || line.state === "running") return [];
    shown.add(`${e.work.type}:${e.work.id}`);
    return [{ ...line, doing: null }];
  });
  return [...running, ...finished];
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

/** How the work `entry` saw leave the background ended; none while it still runs. */
export function backgroundEnd(state: ChatState, entry: BackgroundEndEntry): BackgroundEnd | null {
  const line = lineOf(state, entry.work, entry.at?.time ?? 0);
  if (!line || line.state === "running") return null;
  const endedAt =
    entry.work.type === "subagent"
      ? (state.subagents[entry.work.id]?.times?.endedAt ?? entry.at?.time ?? null)
      : (entry.at?.time ?? null);
  return { name: line.name, state: line.state, elapsed: line.elapsed, endedAt };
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
    state: running ? "running" : lastTurn(subagent)?.outcome === "failed" ? "failed" : "done",
    elapsed: spanned(subagent.times, now),
  };
}

function terminalLine(terminal: TerminalView, now: number): BackgroundLine {
  const running = terminal.exitStatus === null;
  const lines = terminal.output.split("\n").filter((l) => l.trim() !== "");
  return {
    type: "terminal",
    id: terminal.id,
    name: terminal.command,
    doing: running ? (lines[lines.length - 1]?.trim() ?? null) : null,
    state: running ? "running" : terminalFailed(terminal) ? "failed" : "done",
    elapsed: terminal.durationMs ?? spanned(terminal.times, now),
  };
}

/** A shell failed when the agent says so, or its exit code is not zero. */
function terminalFailed(terminal: TerminalView): boolean {
  const code = terminal.exitStatus?.exitCode;
  return terminal.ended === "failed" || (typeof code === "number" && code !== 0);
}

function spanned(times: Span | undefined, now: number): number | null {
  if (!times || times.startedAt === null) return null;
  return (times.endedAt ?? now) - times.startedAt;
}
