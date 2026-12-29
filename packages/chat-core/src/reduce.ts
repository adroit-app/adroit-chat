import type {
  BackgroundWork,
  ContentBlock,
  CreateElicitationRequest,
  CreateElicitationResponse,
  PlanUpdateContent,
  RequestPermissionOutcome,
  RequestPermissionRequest,
  SessionConfigOption,
  SessionUpdate,
  ToolCallUpdate,
  UpdateOf,
  UpdateSessionNotification,
} from "./acp.ts";
import type {
  Activity,
  AuthStatus,
  ContextBreakdown,
  PromptDelivery,
  QueuedPrompt,
} from "./connection.ts";
import { askSession } from "./asks.ts";
import { type ChatError, chatError } from "./errors.ts";
import { type McpEvent, reduceMcp } from "./mcp.ts";
import { startedSubagent } from "./layout.ts";
import { isProgress, progressIn } from "./progress.ts";
import { peerMessageIn } from "./peer.ts";
import {
  type AskEntry,
  AUTH_REQUIRED,
  type BackgroundEndEntry,
  type BackgroundResult,
  type ChatState,
  type CompactionEntry,
  type Entry,
  type Instant,
  type MessageEntry,
  type Resend,
  type SessionMessageEntry,
  type SignIn,
  type Span,
  type Subagent,
  type Submission,
  type TerminalView,
  type ToolEntry,
  type Transcript,
  type TurnEntry,
} from "./state.ts";
import { textOf } from "./text.ts";

/** Everything the Chat is told: what the agent sent, and what became of the requests it made. */
export type ChatEvent =
  /** What the agent sent, and when it came (ms since the epoch), which times its tool calls. */
  | { type: "update"; notification: UpdateSessionNotification; at?: number }
  /**
   * A prompt the user sent, and when they did (ms since the epoch), with how
   * it reaches the agent if it is queued, as the agent side honours it.
   */
  | {
      type: "prompt-sent";
      id: string;
      prompt: ContentBlock[];
      idempotencyKey: string;
      at: number;
      delivery?: PromptDelivery | null;
      /** What the host gave to go with it, never as the user's message. */
      context?: readonly string[];
    }
  /** The agent took a prompt in, and when it did (ms since the epoch). */
  | { type: "prompt-inserted"; id: string; messageId: string; at?: number }
  | { type: "prompt-failed"; id: string; error: ChatError }
  | { type: "sign-in-required"; reason: SignIn["reason"] }
  | { type: "sign-in-failed"; error: ChatError }
  | { type: "signed-in" }
  | { type: "retry-done" }
  | ({ type: "auth-status" } & AuthStatus)
  | { type: "prompt-dismissed"; id: string }
  | { type: "prompt-delivery-asked"; id: string; delivery: PromptDelivery }
  /** The agent side answered a change of delivery: how the prompt goes now. */
  | { type: "prompt-delivery-answered"; id: string; delivery: PromptDelivery | null }
  /** The prompts the agent side queues, as it last listed them. */
  | { type: "queue-changed"; queue: QueuedPrompt[] }
  /** What the agent told it is doing, and when it did (ms since the epoch). */
  | { type: "activity-changed"; activity: Activity | null; at?: number }
  | { type: "prompt-withdraw-asked"; id: string }
  | { type: "prompt-withdraw-refused"; id: string }
  | { type: "cancel-requested" }
  /** The connection to the agent closed, with why when it is known: nothing more comes from it. */
  | { type: "connection-closed"; error: string | null }
  /** The agent asked for a permission, and when it did (ms since the epoch). */
  | { type: "permission-asked"; id: string; request: RequestPermissionRequest; at?: number }
  | { type: "permission-answered"; id: string; outcome: RequestPermissionOutcome; at?: number }
  | { type: "elicitation-asked"; id: string; request: CreateElicitationRequest; at?: number }
  | { type: "elicitation-answered"; id: string; response: CreateElicitationResponse; at?: number }
  | { type: "ask-withdrawn"; id: string; at?: number }
  | { type: "config-change-sent"; configId: string; value: string | boolean }
  /** The agent's answer to the change: every option as it then stands. */
  | { type: "config-changed"; configOptions: SessionConfigOption[] }
  | { type: "config-change-failed"; configId: string; error: ChatError }
  | { type: "config-error-dismissed" }
  | McpEvent
  | { type: "context-asked" }
  | { type: "context-told"; breakdown: ContextBreakdown }
  | { type: "context-failed"; error: ChatError }
  /** The connection's earlier history was asked for. */
  | { type: "earlier-asked" }
  /** A run of the earlier history was told, and folded in already; whether more is left. */
  | { type: "earlier-told"; more: boolean }
  | { type: "earlier-failed"; error: ChatError };

/**
 * The Chat's state after `event`. A pure fold: the state holds nothing the
 * agent did not report, so replaying a session rebuilds it.
 */
export function reduce(state: ChatState, event: ChatEvent): ChatState {
  const next = letSignInGo(apply(state, event));
  const awaiting = awaitingAfter(state, event, next);
  const suggestion = suggestionAfter(state, event);
  const doing = doingAfter(state, event, next);
  const movedAt = movedAfter(state, event, { ...next, awaiting, doing });
  const done = doneAfter(state, event, { ...next, awaiting, doing });
  return next.awaiting === awaiting &&
    next.suggestion === suggestion &&
    next.doing === doing &&
    next.done === done &&
    next.movedAt === movedAt
    ? next
    : { ...next, awaiting, suggestion, doing, done, movedAt };
}

/**
 * What the agent is doing by its own word after `event`. Its turn's end ends
 * it even untold, as does what can only come after it: a reply being
 * written, a call newly made, an ask of its own.
 */
function doingAfter(before: ChatState, event: ChatEvent, after: ChatState): ChatState["doing"] {
  if (!isWorking(after)) return null;
  if (event.type === "activity-changed") {
    const type = event.activity?.type;
    return type === "thinking" || type === "tool_input" ? event.activity : null;
  }
  return before.doing && endsDoing(before, event, after) ? null : before.doing;
}

function endsDoing(before: ChatState, event: ChatEvent, after: ChatState): boolean {
  if (event.type === "permission-asked" || event.type === "elicitation-asked") {
    const { sessionId } = event.request as { sessionId?: string };
    return sessionId === undefined || sessionId === before.sessionId;
  }
  if (event.type !== "update" || event.notification.sessionId !== before.sessionId) return false;
  const { update } = event.notification;
  if (update.sessionUpdate === "agent_message_chunk") return true;
  if (update.sessionUpdate === "agent_message") {
    const { messageId, content } = update as UpdateOf<"agent_message">;
    const known = before.entries.some((e) => e.kind === "agent" && e.id === messageId);
    return !known && (content?.length ?? 0) > 0;
  }
  if (update.sessionUpdate !== "tool_call_update") return false;
  const { toolCallId } = update as { toolCallId: string };
  const known = before.entries.some((e) => e.kind === "tool" && e.id === toolCallId);
  return !known && !tellsProgress(update, after);
}

/** What the agent told until just now, after `event` took `before` to `after`. */
function doneAfter(before: ChatState, event: ChatEvent, after: ChatState): ChatState["done"] {
  if (!isWorking(after) || after.doing) return null;
  if (event.type === "activity-changed") {
    if (!before.doing) return before.done;
    return event.at === undefined ? null : { activity: before.doing, at: event.at };
  }
  if (event.type === "permission-asked" || event.type === "elicitation-asked") return null;
  const moved =
    event.type === "update" &&
    event.notification.sessionId === before.sessionId &&
    drawsAnswer(event.notification.update, after);
  return moved ? null : before.done;
}

/** When the conversation last moved, after `event` took `before` to `after`. */
function movedAfter(before: ChatState, event: ChatEvent, after: ChatState): number | null {
  switch (event.type) {
    case "prompt-sent":
    case "prompt-inserted": {
      const awaited = before.awaiting === null && after.awaiting !== null && !isWorking(after);
      return awaited ? (event.at ?? null) : before.movedAt;
    }
    case "activity-changed":
      return after.doing === before.doing ? before.movedAt : (event.at ?? null);
    case "permission-asked":
    case "elicitation-asked":
    case "permission-answered":
    case "elicitation-answered":
    case "ask-withdrawn": {
      const ask = after.entries.find((e) => e.kind === "ask" && e.id === event.id);
      const own = ask?.kind === "ask" && askSession(ask, after) === after.sessionId;
      return own ? (event.at ?? null) : before.movedAt;
    }
    case "update": {
      const at = event.at ?? null;
      const { sessionId, update } = event.notification;
      if (sessionId !== before.sessionId) {
        return runsInForeground(before) && !runsInForeground(after) ? at : before.movedAt;
      }
      if (update.sessionUpdate === "state_update") {
        const begun = !isWorking(before) && isWorking(after);
        if (!begun || before.awaiting !== null) return before.movedAt;
        return lastTurn(after)?.times?.startedAt ?? at;
      }
      return drawsAnswer(update, after) ? at : before.movedAt;
    }
    default:
      return before.movedAt;
  }
}

/**
 * Whether `update`, told already in `state`, moves the conversation: a
 * terminal's output may be a background shell's, and a thought known only by
 * its count is not drawn.
 */
function drawsAnswer(update: SessionUpdate, state: ChatState): boolean {
  switch (update.sessionUpdate) {
    case "terminal_update":
    case "terminal_output_chunk":
      return false;
    case "agent_thought":
    case "agent_thought_chunk": {
      const { messageId } = update as { messageId: string };
      const thought = state.entries.findLast((e) => e.kind === "thought" && e.id === messageId);
      return thought?.kind === "thought" && isReadable(thought);
    }
    default:
      return ANSWERS.has(update.sessionUpdate) && !tellsProgress(update, state);
  }
}

/** Whether a thought has text to read, rather than only a count of its tokens. */
export function isReadable(thought: MessageEntry): boolean {
  return !thought.tally && textOf(thought.content).trim() !== "";
}

/**
 * Whether a tool, a subagent or a compaction of the turn under way runs, its
 * row then moving by itself. What the agent lists in the background, and work
 * that tells its progress, run beside the turn.
 */
export function runsInForeground(state: ChatState): boolean {
  if (!isWorking(state)) return false;
  const listed = new Set(
    (state.background ?? []).map(workOf).flatMap((w) => (w?.type === "subagent" ? [w.id] : [])),
  );
  const listedTools = new Set(
    (state.background ?? []).flatMap((w) =>
      w.type === "tool_call" ? [(w as { toolCallId: string }).toolCallId] : [],
    ),
  );
  for (let i = state.entries.length - 1; i >= 0; i--) {
    const e = state.entries[i];
    if (e?.kind === "turn") return false;
    if (e?.kind === "compaction" && isCompacting(e)) return true;
    if (e?.kind === "tool" && listedTools.has(e.id)) continue;
    const session = e?.kind === "subagent" ? e.id : e?.kind === "tool" ? startedSubagent(e) : null;
    if (session !== null) {
      if (listed.has(session)) continue;
      const subagent = state.subagents[session];
      if (subagent && isWorking(subagent)) return true;
    }
    const called = e?.kind === "tool" && !isProgress(e);
    if (called && (e.status === "pending" || e.status === "in_progress")) return true;
  }
  return false;
}

export function isCompacting(entry: CompactionEntry): boolean {
  return (entry.status === null || entry.status === "in_progress") && entry.error === null;
}

/**
 * `state` without the sign-in asked for once the agent worked in a turn after
 * what asked for it, since it then has the sign-in. A prompt the agent refused
 * is offered to send again; one it took in is not, having come before that work.
 */
function letSignInGo(state: ChatState): ChatState {
  const { signIn, entries } = state;
  if (!signIn?.turnSince) return state;
  const turn = entries.findLastIndex((e) => e.kind === "turn");
  const worked = entries
    .slice(turn + 1)
    .some(
      (e) => e.kind === "agent" || e.kind === "thought" || (e.kind === "tool" && !isProgress(e)),
    );
  if (!worked) return state;
  return signIn.refused
    ? signedIn(state, signIn.retry)
    : { ...signedIn(state, null), lastSubmission: without(state.lastSubmission, signIn.retry) };
}

/** `state` signed in, with `retry` offered to send again, or else what was offered already. */
function signedIn(state: ChatState, retry: Resend | null): ChatState {
  return {
    ...state,
    signIn: null,
    retry: retry ?? state.retry,
    account: state.account ? { ...state.account, signedIn: true } : null,
  };
}

/** `submission`, or none when it is the one `settled` sends. */
function without(submission: Resend | null, settled: Resend | null): Resend | null {
  return submission?.idempotencyKey === settled?.idempotencyKey ? null : submission;
}

/**
 * The prompt suggested after `event`: the agent's most likely one, kept
 * until it withdraws it or the user moves on, as the agent offers it only
 * while nothing runs and no prompt waits.
 */
function suggestionAfter(before: ChatState, event: ChatEvent): ChatState["suggestion"] {
  switch (event.type) {
    case "prompt-sent":
    case "cancel-requested":
    case "connection-closed":
      return null;
    case "update": {
      const { sessionId, update } = event.notification;
      if (sessionId !== before.sessionId) return before.suggestion;
      if (update.sessionUpdate === "prompt_suggestions_update") {
        const { suggestions } = update as UpdateOf<"prompt_suggestions_update">;
        return suggestions[0]?.prompt ?? null;
      }
      const started =
        update.sessionUpdate === "state_update" &&
        (update.state === "running" || update.state === "requires_action");
      return started ? null : before.suggestion;
    }
    default:
      return before.suggestion;
  }
}

/** What the agent sends in answering a prompt, as against lines of the session around it. */
const ANSWERS: ReadonlySet<string> = new Set([
  "agent_message",
  "agent_message_chunk",
  "agent_thought",
  "agent_thought_chunk",
  "tool_call_update",
  "tool_call_content_chunk",
  "terminal_update",
  "terminal_output_chunk",
  "plan_update",
  "subagent_update",
  "compaction_update",
  "compaction_summary_chunk",
]);

/** The prompt still awaited after `event` took `before` to `after`; the first one awaited stays so. */
function awaitingAfter(before: ChatState, event: ChatEvent, after: ChatState): string | null {
  switch (event.type) {
    case "prompt-sent": {
      const sending = after.pending.some((p) => p.id === event.id && p.sending);
      return before.awaiting ?? (sending ? event.id : null);
    }
    case "prompt-inserted": {
      const taken = before.pending.find((p) => p.id === event.id);
      return before.awaiting ?? (taken !== undefined && !taken.sending ? event.id : null);
    }
    case "prompt-failed":
      return before.awaiting === event.id ? null : before.awaiting;
    case "permission-asked":
    case "elicitation-asked":
    case "connection-closed":
      return null;
    case "update": {
      const { sessionId, update } = event.notification;
      if (sessionId !== before.sessionId) return before.awaiting;
      if (ANSWERS.has(update.sessionUpdate) && !tellsProgress(update, after)) return null;
      const ended = update.sessionUpdate === "state_update" && update.state === "idle";
      return ended && isWorking(before) ? null : before.awaiting;
    }
    default:
      return before.awaiting;
  }
}

/** Whether `update`, told already in `state`, is about a progress row. */
function tellsProgress(update: SessionUpdate, state: ChatState): boolean {
  if (!("toolCallId" in update)) return false;
  const { toolCallId } = update;
  return state.entries.some((e) => e.id === toolCallId && isProgress(e));
}

function apply(state: ChatState, event: ChatEvent): ChatState {
  switch (event.type) {
    case "update":
      return applyNotification(state, event.notification, event.at);
    case "prompt-sent": {
      const ahead = state.pending.some((p) => p.id !== event.id && p.error === null);
      const before = state.pending.find((p) => p.id === event.id);
      const sending = !isWorking(state) && !ahead;
      const submission = {
        id: event.id,
        prompt: event.prompt,
        idempotencyKey: event.idempotencyKey,
        at: before?.at ?? event.at,
        delivery: sending ? null : (event.delivery ?? null),
        asking: false,
        error: null,
        sending,
        ...(event.context?.length ? { context: event.context } : {}),
      };
      const known = before !== undefined;
      return {
        ...state,
        pending: known
          ? state.pending.map((p) => (p.id === event.id ? submission : p))
          : [...state.pending, submission],
      };
    }
    case "prompt-inserted": {
      const sent = state.pending.find((p) => p.id === event.id);
      const pending = state.pending.filter((p) => p.id !== event.id);
      const lastSubmission = sent ? resendOf(sent) : state.lastSubmission;
      state = { ...state, lastSubmission };
      const reported = state.entries.some((e) => e.kind === "user" && e.id === event.messageId);
      if (reported || !sent) return { ...state, pending };
      // The agent reports the message too; until it does, it reads as sent.
      const user: MessageEntry = {
        kind: "user",
        id: event.messageId,
        content: sent.prompt,
        at: { time: sent.at, agent: false },
      };
      const next = seat({ ...state, entries: [...state.entries, user] }, state.entries);
      const { entries } = next;
      return {
        ...next,
        pending,
        entries: event.at === undefined ? entries : closeThought(entries, event.at),
      };
    }
    case "prompt-failed": {
      const failed = state.pending.find((p) => p.id === event.id);
      if (event.error.code === AUTH_REQUIRED && failed) {
        // Sent again from the sign-in, not from the list of prompts not taken in.
        return {
          ...state,
          pending: state.pending.filter((p) => p !== failed),
          signIn: {
            reason: state.signIn?.reason ?? "signed_out",
            retry: resendOf(failed),
            error: null,
            refused: true,
          },
        };
      }
      return {
        ...state,
        pending: state.pending.map((p) =>
          p.id === event.id ? { ...p, error: event.error, sending: false } : p,
        ),
      };
    }
    case "sign-in-required":
      return { ...state, signIn: { reason: event.reason, retry: null, error: null } };
    case "sign-in-failed":
      return state.signIn ? { ...state, signIn: { ...state.signIn, error: event.error } } : state;
    case "signed-in":
      return signedIn(state, state.signIn?.retry ?? null);
    case "config-change-sent":
      return {
        ...state,
        configChange: { configId: event.configId, value: event.value },
        configError: null,
      };
    case "config-changed":
      return { ...state, configOptions: event.configOptions, configChange: null };
    case "config-change-failed":
      return {
        ...state,
        configChange: null,
        configError: { configId: event.configId, error: event.error },
      };
    case "config-error-dismissed":
      return { ...state, configError: null };
    case "context-asked":
      return {
        ...state,
        breakdown: { reading: true, told: state.breakdown?.told ?? null, error: null },
      };
    case "context-told":
      return { ...state, breakdown: { reading: false, told: event.breakdown, error: null } };
    case "context-failed":
      return {
        ...state,
        breakdown: { reading: false, told: state.breakdown?.told ?? null, error: event.error },
      };
    case "mcp-asked":
    case "mcp-told":
    case "mcp-failed":
    case "mcp-change-asked":
    case "mcp-changed":
    case "mcp-change-failed":
      return { ...state, mcp: reduceMcp(state.mcp, event) };
    case "retry-done":
      return {
        ...state,
        retry: null,
        lastSubmission: without(state.lastSubmission, state.retry),
      };
    case "auth-status": {
      const accounts = event.accounts ?? [];
      const active = accounts.find((a) => a.active) ?? accounts[0];
      const signedIn = event.state === "authenticated" || event.state === "not_required";
      return { ...state, account: { signedIn, label: signedIn ? (active?.label ?? null) : null } };
    }
    case "prompt-dismissed":
      return { ...state, pending: state.pending.filter((p) => p.id !== event.id) };
    case "prompt-delivery-asked":
      return withSubmission(state, event.id, { delivery: event.delivery, asking: true });
    case "prompt-delivery-answered":
      return withSubmission(state, event.id, { delivery: event.delivery, asking: false });
    case "queue-changed": {
      const listed = new Map(event.queue.map((q) => [q.idempotencyKey, q.delivery]));
      return {
        ...state,
        pending: state.pending.map((p) => {
          const delivery = listed.get(p.idempotencyKey);
          // One the user asked to change is settled by the answer, not by a listing sent before it.
          return delivery === undefined || p.asking ? p : { ...p, delivery };
        }),
      };
    }
    case "activity-changed":
      return state;
    case "prompt-withdraw-asked":
      return withSubmission(state, event.id, { asking: true });
    case "prompt-withdraw-refused":
      return withSubmission(state, event.id, { asking: false });
    case "cancel-requested":
      if (isWorking(state)) return { ...state, cancelling: true };
      return listsUnnamed(state) ? { ...state, stopAsked: true } : state;
    case "connection-closed":
      return cutOff(state, event.error);
    case "permission-asked": {
      const subject = event.request.subject;
      const withSubject =
        subject?.type === "tool_call" && "toolCall" in subject
          ? withToolPatched(
              state,
              event.request.sessionId,
              subject.toolCall as ToolCallUpdate,
              event.at,
            )
          : state;
      return appendAsk(withSubject, {
        kind: "ask",
        id: event.id,
        ask: { type: "permission", request: event.request },
        answer: null,
        ...(event.at !== undefined ? { at: event.at } : {}),
      });
    }
    case "elicitation-asked":
      return appendAsk(state, {
        kind: "ask",
        id: event.id,
        ask: { type: "elicitation", request: event.request },
        answer: null,
        ...(event.at !== undefined ? { at: event.at } : {}),
      });
    case "permission-answered":
      return answer(state, event.id, { type: "permission", outcome: event.outcome });
    case "elicitation-answered":
      return answer(state, event.id, { type: "elicitation", response: event.response });
    case "ask-withdrawn":
      return answer(state, event.id, { type: "withdrawn" });
    case "earlier-asked":
      return { ...state, earlier: { status: "loading" } };
    case "earlier-told":
      return { ...state, earlier: { status: event.more ? "more" : "start" } };
    case "earlier-failed":
      return { ...state, earlier: { status: "failed", error: event.error } };
  }
}

/**
 * `state` with nothing left running, since no word of how it goes can come
 * any more: the turns running failed with `error`, and other work is cut off,
 * which says neither that it finished nor when it stopped.
 */
function cutOff(state: ChatState, error: string | null): ChatState {
  const background = state.background ?? [];
  const working = [state, ...Object.values(state.subagents)].filter(isWorking);
  const stopped = working.reduce<ChatState>(
    (s, { sessionId }) =>
      applyNotification(s, {
        sessionId,
        update: {
          sessionUpdate: "state_update",
          state: "idle",
          stopReason: "error",
          error: { code: -32603, message: error ?? "The agent has stopped" },
        } as SessionUpdate,
      }),
    state,
  );
  const cut = new Set([
    ...working.map((t) => t.sessionId),
    ...background.map(workOf).flatMap((w) => (w?.type === "subagent" ? [w.id] : [])),
  ]);
  const subagents = Object.fromEntries(
    Object.entries(stopped.subagents).map(([id, s]): [string, Subagent] => [
      id,
      { ...withoutRunning(s), ...(cut.has(id) ? { cutOff: true } : {}) },
    ]),
  );
  const rest = withoutRunning(stopped);
  const ends = endsOf(background, [], mintedId(stopped), undefined);
  return withResults({
    ...rest,
    entries: [...rest.entries, ...ends],
    subagents,
    plans: Object.fromEntries(
      Object.entries(stopped.plans).map(([id, plan]) => [id, withoutDoing(plan)]),
    ),
    background: null,
    backgroundSince: {},
    serial: stopped.serial + 1,
  });
}

/** `transcript` with its tool calls, compactions and terminals not over cut off. */
function withoutRunning<T extends Transcript>(transcript: T): T {
  return {
    ...transcript,
    entries: transcript.entries.map((e): Entry => {
      if (e.kind === "tool" && (e.status === "pending" || e.status === "in_progress")) {
        return { ...e, status: "cancelled" };
      }
      if (e.kind === "compaction" && e.status === "in_progress") return { ...e, status: "failed" };
      return e;
    }),
    terminals: Object.fromEntries(
      Object.entries(transcript.terminals).map(([id, t]): [string, TerminalView] => [
        id,
        t.exitStatus === null ? { ...flushed(t), cutOff: true } : t,
      ]),
    ),
  };
}

/** `plan` with the items it was on back to be done. */
function withoutDoing(plan: PlanUpdateContent): PlanUpdateContent {
  const { entries } = plan as { entries?: Array<{ status: string }> };
  if (!entries) return plan;
  return {
    ...plan,
    entries: entries.map((e) => (e.status === "in_progress" ? { ...e, status: "pending" } : e)),
  } as PlanUpdateContent;
}

/** The id `state` hands out next for an entry of its own. */
function mintedId(state: ChatState): string {
  return `${state.ids}${state.serial}`;
}

/** `submission` to send again as it was: its prompt, key and context. */
function resendOf(submission: Submission): Resend {
  return {
    prompt: submission.prompt,
    idempotencyKey: submission.idempotencyKey,
    ...(submission.context ? { context: submission.context } : {}),
  };
}

/** Whether the agent reports foreground work, running or waiting on the user. */
export function isWorking(transcript: Transcript): boolean {
  return transcript.activity === "running" || transcript.activity === "requires_action";
}

/**
 * Whether a cancel has something to stop: the work in the foreground, or what
 * the agent runs between turns and cannot name. Work it names, left running
 * in the background, is not a cancel's to stop.
 */
export function canStop(state: ChatState): boolean {
  return isWorking(state) || listsUnnamed(state);
}

function listsUnnamed(state: ChatState): boolean {
  return state.background?.some((w) => w.type === UNREPORTED_WORK) ?? false;
}

/** The type acp-adapter lists work as that it cannot account for. */
export const UNREPORTED_WORK = "_acp-adapter/unreported-work";

/**
 * The prompts waiting at the foot of the conversation, in the order they were
 * written: those sent while the agent worked, or behind one not yet taken in,
 * and those it did not take in. One on its way while nothing ran reads as the
 * user's message instead.
 */
export function queued(state: ChatState): Submission[] {
  return state.pending.filter((p) => !p.sending);
}

function withSubmission(state: ChatState, id: string, patch: Partial<Submission>): ChatState {
  return { ...state, pending: state.pending.map((p) => (p.id === id ? { ...p, ...patch } : p)) };
}

/** The latest stretch of foreground work, running or not. */
export function lastTurn(transcript: Transcript): TurnEntry | undefined {
  return lastTurnOf(transcript.entries);
}

function appendAsk(state: ChatState, ask: AskEntry): ChatState {
  const entries = [...state.entries, ask];
  return { ...state, entries: ask.at === undefined ? entries : closeThought(entries, ask.at) };
}

function answer(state: ChatState, id: string, answer: AskEntry["answer"]): ChatState {
  return {
    ...state,
    entries: state.entries.map((e) => (e.kind === "ask" && e.id === id ? { ...e, answer } : e)),
  };
}

function applyNotification(
  state: ChatState,
  notification: UpdateSessionNotification,
  at?: number,
): ChatState {
  let next = settled(applyUpdate(state, notification, at), notification.update);
  const { sessionId, update } = notification;
  if (sessionId !== state.sessionId || update.sessionUpdate !== "state_update") return next;
  if (next.stopAsked && (isWorking(next) || !listsUnnamed(next))) {
    next = { ...next, stopAsked: false };
  }
  if (authRequired(update)) {
    // The agent tells its state again, the failure with it, as its background work changes.
    if (state.signedOut) return next;
    return {
      ...next,
      signedOut: true,
      signIn: state.signIn?.refused
        ? { reason: "signed_out", retry: state.signIn.retry, error: null, refused: true }
        : { reason: "signed_out", retry: state.lastSubmission, error: null },
    };
  }
  if (isWorking(next)) {
    const begun = lastTurn(state)?.outcome !== "running";
    return {
      ...next,
      signedOut: false,
      signIn: begun && state.signIn ? { ...state.signIn, turnSince: true } : state.signIn,
    };
  }
  const ended = isWorking(state) && next.activity === "idle";
  return ended ? { ...next, lastSubmission: null } : next;
}

/** A turn that ended because the agent needs the user to sign in. */
function authRequired(update: UpdateSessionNotification["update"]): boolean {
  const u = update as {
    sessionUpdate: string;
    state?: string;
    stopReason?: string | null;
    error?: { code?: number } | null;
  };
  return (
    u.sessionUpdate === "state_update" &&
    u.state === "idle" &&
    u.stopReason === "error" &&
    u.error?.code === AUTH_REQUIRED
  );
}

function applyUpdate(
  state: ChatState,
  notification: UpdateSessionNotification,
  at?: number,
): ChatState {
  const { sessionId, update } = notification;
  const serial = state.serial + 1;
  if (sessionId !== state.sessionId) {
    const known = state.subagents[sessionId];
    const subagent = known ?? newSubagent(sessionId);
    const moved: Subagent = {
      ...subagent,
      ...applyToTranscript(subagent, update, mintedId(state), at),
    };
    const next = withSubagentTimes(subagent, moved, null, liveFor(state, subagent, at));
    return withSubagent(known ? state : announce(state, sessionId, at), next, serial);
  }
  switch (update.sessionUpdate) {
    case "plan_update": {
      const { plan } = update as UpdateOf<"plan_update">;
      return { ...state, plans: { ...state.plans, [plan.planId]: plan } };
    }
    case "plan_removed": {
      const { planId } = update as UpdateOf<"plan_removed">;
      if (!(planId in state.plans)) return state;
      const { [planId]: _, ...plans } = state.plans;
      return { ...state, plans };
    }
    case "available_commands_update":
      return {
        ...state,
        commands: (update as UpdateOf<"available_commands_update">).availableCommands,
        commandsReported: true,
      };
    case "config_option_update":
      return {
        ...state,
        configOptions: (update as UpdateOf<"config_option_update">).configOptions,
      };
    case "session_info_update": {
      const { title } = update as UpdateOf<"session_info_update">;
      return title === undefined ? state : { ...state, title };
    }
    case "usage_update": {
      const u = update as UpdateOf<"usage_update">;
      const last = state.context;
      const context = {
        used: u.used === undefined ? (last?.used ?? null) : u.used,
        size: u.size === undefined ? (last?.size ?? null) : u.size,
        cost: u.cost === undefined ? (last?.cost ?? null) : u.cost,
      };
      // acp-adapter counts the turn's thinking with its usage; the count is the turn's.
      const thought = thinkingTokens(u._meta);
      const turn = lastTurn(state);
      if (thought === null || !turn) return { ...state, context };
      return {
        ...state,
        context,
        entries: state.entries.map((e) => (e === turn ? { ...turn, thinkingTokens: thought } : e)),
      };
    }
    case "subagent_update": {
      const u = update as UpdateOf<"subagent_update">;
      const known = state.subagents[u.sessionId];
      const before = known ?? newSubagent(u.sessionId);
      const moved: Subagent = {
        ...before,
        ...(u.title !== undefined ? { title: u.title } : {}),
        ...(u.description !== undefined ? { description: u.description } : {}),
        ...(u.state ? { activity: u.state.state } : {}),
      };
      // A subagent that stops after its parent did still ended now: judge by how it was.
      const live = liveFor(state, isWorking(before) ? before : moved, at);
      const subagent = withSubagentTimes(known ? before : null, moved, u._meta, live);
      return withSubagent(known ? state : announce(state, u.sessionId, at), subagent, serial);
    }
    default: {
      const transcript = applyToTranscript(state, update, mintedId(state), at);
      const settled = transcript.activity === "idle" && state.activity !== "idle";
      const background =
        update.sessionUpdate === "state_update"
          ? (((update as UpdateOf<"state_update">).background as ChatState["background"]) ?? null)
          : state.background;
      const subagents =
        update.sessionUpdate === "replay_complete"
          ? Object.fromEntries(
              Object.entries(state.subagents).map(([k, s]) => [
                k,
                { ...withoutOwnTimes(s), entries: historyPrompts(s.entries) },
              ]),
            )
          : state.subagents;
      const ends =
        update.sessionUpdate === "state_update" && state.background && background
          ? endsOf(state.background, background, mintedId(state), at)
          : [];
      return {
        ...state,
        ...transcript,
        ...(ends.length > 0 ? { entries: [...transcript.entries, ...ends] } : {}),
        subagents,
        background,
        backgroundSince:
          update.sessionUpdate === "replay_complete"
            ? {}
            : background === state.background
              ? state.backgroundSince
              : sinceOf(state.backgroundSince, background, at),

        cancelling: settled ? false : state.cancelling,
        serial,
      };
    }
  }
}

/**
 * `state` with the tool call `update` is about patched in the transcript of
 * `sessionId`: the parent's, or a subagent's. Tool call ids are the session's
 * own, so a subagent's call may share an id with one of the parent's.
 */
function withToolPatched(
  state: ChatState,
  sessionId: string,
  update: ToolCallUpdate,
  at?: number,
): ChatState {
  const patch = (entries: Entry[]) => {
    const next = upsertTool(entries, update.toolCallId, (known) => patchTool(known, update));
    return at === undefined ? next : closeThought(next, at);
  };
  if (sessionId === state.sessionId) return { ...state, entries: patch(state.entries) };
  const known = state.subagents[sessionId];
  const subagent = known ?? newSubagent(sessionId);
  return withSubagent(
    known ? state : announce(state, sessionId, at),
    { ...subagent, entries: patch(subagent.entries) },
    state.serial,
  );
}

function newSubagent(sessionId: string): Subagent {
  return {
    sessionId,
    title: null,
    description: null,
    activity: "idle",
    entries: [],
    terminals: {},
  };
}

function announce(state: ChatState, sessionId: string, at?: number): ChatState {
  const entries: Entry[] = [...state.entries, { kind: "subagent", id: sessionId }];
  return { ...state, entries: at === undefined ? entries : closeThought(entries, at) };
}

function withSubagent(state: ChatState, subagent: Subagent, serial: number): ChatState {
  return { ...state, serial, subagents: { ...state.subagents, [subagent.sessionId]: subagent } };
}

/**
 * What `update` changes of a transcript; `id` names an entry that has no id of
 * its own, and `at` is when the update came, which times what the agent did
 * not.
 */
function applyToTranscript(
  transcript: Transcript,
  update: SessionUpdate,
  id: string,
  at?: number,
): Transcript {
  // Only work going on now is timed by this Chat: what arrives while nothing
  // runs is history, as a replay without turns tells it.
  const live = at !== undefined && isWorking(transcript) ? at : undefined;
  const next = changed(transcript, update, id, at, live);
  return at === undefined ? next : { ...next, entries: closeThought(next.entries, at) };
}

function changed(
  transcript: Transcript,
  update: SessionUpdate,
  id: string,
  at: number | undefined,
  live: number | undefined,
): Transcript {
  const { entries, terminals } = transcript;
  switch (update.sessionUpdate) {
    case "state_update": {
      const u = update as UpdateOf<"state_update">;
      return { ...transcript, activity: u.state, entries: applyState(transcript, u, id, at) };
    }
    case "replay_complete": {
      // Everything before the marker was history: a time taken here is not when it happened.
      return {
        ...transcript,
        entries: historyPrompts(entries.map(withoutOwnTimes)),
        terminals: Object.fromEntries(
          Object.entries(terminals).map(([k, t]) => [k, t.times?.agent === false ? untimed(t) : t]),
        ),
      };
    }
    case "user_message_chunk":
    case "agent_message_chunk":
    case "agent_thought_chunk": {
      const u = update as UpdateOf<"agent_message_chunk">;
      const kind = messageKind(update.sessionUpdate);
      const next = seated(kind, transcript, (e) =>
        upsertMessage(
          e,
          kind,
          u.messageId,
          (c) => [...c, u.content],
          (m) => withPeerMessage(stamped(m, null, live), u),
        ),
      );
      return {
        ...next,
        entries: withTokens(next.entries, u.messageId, thinkingTokens(u._meta), entries),
      };
    }
    case "user_message":
    case "agent_message":
    case "agent_thought": {
      const u = update as UpdateOf<"agent_message">;
      const kind = messageKind(update.sessionUpdate);
      return seated(kind, transcript, (e) =>
        upsertMessage(
          e,
          kind,
          u.messageId,
          (c) => (u.content === undefined ? c : (u.content ?? [])),
          (m) => withPeerMessage(stamped(m, u._meta, live), u),
        ),
      );
    }
    case "session_message": {
      const u = update as UpdateOf<"session_message">;
      return {
        ...transcript,
        entries: upsertSessionMessage(entries, u.messageId, (m) => ({
          ...m,
          ...(u.senderSessionId !== undefined ? { senderSessionId: u.senderSessionId } : {}),
          ...(u.recipientSessionId !== undefined
            ? { recipientSessionId: u.recipientSessionId }
            : {}),
          ...(u.content !== undefined ? { content: u.content ?? [] } : {}),
        })),
      };
    }
    case "session_message_chunk": {
      const u = update as UpdateOf<"session_message_chunk">;
      return {
        ...transcript,
        entries: upsertSessionMessage(entries, u.messageId, (m) => ({
          ...m,
          content: [...m.content, u.content],
        })),
      };
    }
    case "tool_call_update": {
      const u = update as UpdateOf<"tool_call_update">;
      return {
        ...transcript,
        entries: upsertTool(entries, u.toolCallId, (t, fresh) =>
          timed(patchTool(t, u), t, fresh, u, at),
        ),
      };
    }
    case "tool_call_content_chunk": {
      const u = update as UpdateOf<"tool_call_content_chunk">;
      return {
        ...transcript,
        entries: upsertTool(entries, u.toolCallId, (t) => ({
          ...t,
          content: [...t.content, u.content],
        })),
      };
    }
    case "terminal_update": {
      const u = update as UpdateOf<"terminal_update">;
      const known = terminals[u.terminalId] ?? {
        id: u.terminalId,
        command: null,
        output: "",
        exitStatus: null,
      };
      const told = (u._meta?.acpAdapter ?? {}) as { status?: unknown; durationMs?: unknown };
      const exits = u.exitStatus != null && known.exitStatus === null;
      const times = known.times
        ? exits && at !== undefined && !known.times.agent
          ? { ...known.times, endedAt: at }
          : known.times
        : terminals[u.terminalId] === undefined && live !== undefined
          ? { startedAt: live, endedAt: null, agent: false }
          : undefined;
      const next: TerminalView = {
        ...(u.output != null ? withoutHeld(known) : known),
        ...(u.command !== undefined ? { command: u.command } : {}),
        ...(u.output != null ? snapshot(u.output.data) : {}),
        ...(u.exitStatus !== undefined ? { exitStatus: u.exitStatus } : {}),
        ...(times ? { times } : {}),
        ...(typeof told.durationMs === "number" ? { durationMs: told.durationMs } : {}),
        ...(typeof told.status === "string" ? { ended: told.status } : {}),
      };
      return {
        ...transcript,
        terminals: {
          ...terminals,
          [u.terminalId]: next.exitStatus === null ? next : flushed(next),
        },
      };
    }
    case "terminal_output_chunk": {
      const u = update as UpdateOf<"terminal_output_chunk">;
      const known = terminals[u.terminalId] ?? {
        id: u.terminalId,
        command: null,
        output: "",
        exitStatus: null,
      };
      return {
        ...transcript,
        terminals: {
          ...terminals,
          [u.terminalId]: chunked(known, u.data),
        },
      };
    }
    case "notice": {
      const u = update as UpdateOf<"notice">;
      return {
        ...transcript,
        entries: [
          ...entries,
          {
            kind: "notice",
            id,
            severity: u.severity,
            title: u.title,
            description: u.description ?? null,
          },
        ],
      };
    }
    case "compaction_update": {
      const u = update as UpdateOf<"compaction_update">;
      return {
        ...transcript,
        entries: upsertCompaction(entries, u.compactionId, (c) => {
          const next = {
            ...c,
            ...(u.status !== undefined ? { status: u.status } : {}),
            ...(u.summary !== undefined ? { summary: u.summary ?? [] } : {}),
            ...(u.error !== undefined ? { error: u.error } : {}),
          };
          const over = (next.status !== null && next.status !== "in_progress") || !!next.error;
          return withSpan(next, span(c.times, u._meta, over ? at : live, !over, over));
        }),
      };
    }
    case "compaction_summary_chunk": {
      const u = update as UpdateOf<"compaction_summary_chunk">;
      return {
        ...transcript,
        entries: upsertCompaction(entries, u.compactionId, (c) =>
          withSpan(
            { ...c, summary: [...c.summary, u.content] },
            span(c.times, null, live, true, false),
          ),
        ),
      };
    }
    default:
      return transcript;
  }
}

/** The turns after `update`: one opens when work starts, and closes when the agent is idle. */
function applyState(
  transcript: Transcript,
  update: UpdateOf<"state_update">,
  id: string,
  at: number | undefined,
): Entry[] {
  const { entries } = transcript;
  const active = update.state === "running" || update.state === "requires_action";
  const told = toldAt((update as { _meta?: Meta })._meta);
  const when: Instant | null =
    told !== null
      ? { time: told, agent: true }
      : at !== undefined
        ? { time: at, agent: false }
        : null;
  if (active) {
    if (lastTurn(transcript)?.outcome === "running") return entries;
    const turn: TurnEntry = {
      kind: "turn",
      id,
      outcome: "running",
      stopReason: null,
      usage: null,
      error: null,
      thinkingTokens: null,
    };
    return [
      ...entries,
      when ? { ...turn, times: { startedAt: when.time, endedAt: null, agent: when.agent } } : turn,
    ];
  }
  if (update.state !== "idle") return entries;
  const open = lastTurn(transcript);
  if (open?.outcome !== "running") return entries;
  const idle = update as {
    stopReason?: string | null;
    usage?: TurnEntry["usage"];
    error?: unknown;
  };
  const stopReason = idle.stopReason ?? null;
  const failed = stopReason === "error" ? chatError(idle.error, "The turn failed") : null;
  const error =
    failed?.code === AUTH_REQUIRED ? { ...failed, summary: "Sign-in required" } : failed;
  const closed: TurnEntry = {
    ...open,
    outcome: stopReason === "cancelled" ? "cancelled" : stopReason === "error" ? "failed" : "ended",
    stopReason,
    usage: idle.usage ?? null,
    error,
    thinkingTokens:
      thinkingTokens((update as { _meta?: Record<string, unknown> | null })._meta) ??
      open.thinkingTokens,
  };
  if (when) {
    closed.times = {
      startedAt: open.times?.startedAt ?? null,
      endedAt: when.time,
      agent: (open.times?.agent ?? true) && when.agent,
    };
  }
  return entries.map((e) => (e === open ? closed : e));
}

/** `transcript` with its entries `upsert` changed, a user's prompt then seated as {@link seat} seats it. */
function seated<T extends Transcript>(
  kind: MessageEntry["kind"],
  transcript: T,
  upsert: (entries: Entry[]) => Entry[],
): T {
  const next = { ...transcript, entries: upsert(transcript.entries) };
  return kind === "user" ? seat(next, transcript.entries) : next;
}

/**
 * `transcript` after a prompt was told last, which `before` did not hold.
 * When the turn running began before the agent took that prompt in, as
 * acp-adapter begins one, and has no prompt of its own nor any work yet, the
 * turn moves after it: a turn then follows its prompt whichever the agent
 * told first. The turn is moved rather than the prompt, since what came
 * between them, such as a compaction, came before the prompt. Otherwise a
 * prompt told while a turn runs is taken into that turn where it stands.
 */
function seat<T extends Transcript>(transcript: T, before: readonly Entry[]): T {
  const { entries } = transcript;
  const last = entries.length - 1;
  const told = entries[last];
  if (told?.kind !== "user" || before.some((e) => e.kind === "user" && e.id === told.id)) {
    return transcript;
  }
  const at = toldBefore(entries, last);
  const turn = entries[at];
  if (turn?.kind === "turn" && turn.outcome === "running" && !hasPrompt(entries, at)) {
    return { ...transcript, entries: [...entries.slice(0, at), ...entries.slice(at + 1), turn] };
  }
  if (lastTurnOf(entries)?.outcome !== "running") return transcript;
  return { ...transcript, entries: [...entries.slice(0, last), { ...told, takenIn: true }] };
}

/**
 * Whether the turn at `index` has its prompt: one told right before it, with
 * nothing the agent did between, that no turn took in before.
 */
function hasPrompt(entries: readonly Entry[], index: number): boolean {
  const before = entries[toldBefore(entries, index)];
  return before?.kind === "user" && !before.takenIn;
}

/** `entries` replayed, with each prompt after the last turn taken in: the history answered it, not the next live turn. */
function historyPrompts(entries: Entry[]): Entry[] {
  let last = -1;
  entries.forEach((e, i) => {
    if (e.kind === "turn") last = i;
  });
  return entries.map((e, i) =>
    i > last && e.kind === "user" && !e.takenIn ? { ...e, takenIn: true } : e,
  );
}

/** The index of the entry before `index`, notices, compactions and progress rows passed over. */
function toldBefore(entries: readonly Entry[], index: number): number {
  let i = index - 1;
  const aside = (e: Entry | undefined) =>
    e?.kind === "notice" || e?.kind === "compaction" || isProgress(e);
  while (i >= 0 && aside(entries[i])) i--;
  return i;
}

function messageKind(tag: string): MessageEntry["kind"] {
  return tag.startsWith("user") ? "user" : tag.startsWith("agent_thought") ? "thought" : "agent";
}

function upsertMessage(
  entries: Entry[],
  kind: MessageEntry["kind"],
  id: string,
  content: (current: ContentBlock[]) => ContentBlock[],
  stamp: (message: MessageEntry) => MessageEntry = (m) => m,
): Entry[] {
  const index = entries.findIndex((e) => e.kind === kind && e.id === id);
  if (index < 0) return [...entries, stamp({ kind, id, content: content([]) })];
  return entries.map((e, i) =>
    i === index && e.kind === kind ? stamp({ ...e, content: content(e.content) }) : e,
  );
}

function upsertSessionMessage(
  entries: Entry[],
  id: string,
  change: (m: SessionMessageEntry) => SessionMessageEntry,
): Entry[] {
  const index = entries.findIndex((e) => e.kind === "session-message" && e.id === id);
  if (index < 0) {
    return [
      ...entries,
      change({
        kind: "session-message",
        id,
        senderSessionId: null,
        recipientSessionId: null,
        content: [],
      }),
    ];
  }
  return entries.map((e, i) => (i === index && e.kind === "session-message" ? change(e) : e));
}

function upsertCompaction(
  entries: Entry[],
  id: string,
  change: (c: Extract<Entry, { kind: "compaction" }>) => Extract<Entry, { kind: "compaction" }>,
): Entry[] {
  const index = entries.findIndex((e) => e.kind === "compaction" && e.id === id);
  if (index < 0) {
    return [...entries, change({ kind: "compaction", id, status: null, summary: [], error: null })];
  }
  return entries.map((e, i) => (i === index && e.kind === "compaction" ? change(e) : e));
}

function upsertTool(
  entries: Entry[],
  id: string,
  make: (known: ToolEntry, fresh: boolean) => ToolEntry,
): Entry[] {
  const index = entries.findIndex((e) => e.kind === "tool" && e.id === id);
  if (index < 0) return [...entries, make(blankTool(id), true)];
  return entries.map((e, i) => (i === index && e.kind === "tool" ? make(e, false) : e));
}

const FINISHED = ["completed", "failed", "cancelled"];

/** Whether `tool` is over, however it went. */
export function isOver(tool: ToolEntry): boolean {
  return FINISHED.includes(tool.status);
}

/**
 * `tool` with its times: the agent's `_meta.acpAdapter.startedAt`/`endedAt`
 * when it sends them; otherwise when it came (`at`) first and finished.
 */
function timed(
  tool: ToolEntry,
  known: ToolEntry,
  fresh: boolean,
  update: { _meta?: Record<string, unknown> | null },
  at: number | undefined,
): ToolEntry {
  const meta = (update._meta?.acpAdapter ?? null) as {
    startedAt?: unknown;
    endedAt?: unknown;
  } | null;
  if (typeof meta?.startedAt === "number") {
    const endedAt = typeof meta.endedAt === "number" ? meta.endedAt : null;
    return { ...tool, times: { startedAt: meta.startedAt, endedAt, agent: true } };
  }
  const finished = isOver(tool);
  if (known.times?.agent || at === undefined) return tool;
  if (fresh) {
    return finished ? tool : { ...tool, times: { startedAt: at, endedAt: null, agent: false } };
  }
  if (known.times && known.times.endedAt === null && finished) {
    return { ...tool, times: { ...known.times, endedAt: at } };
  }
  return tool;
}

function blankTool(id: string): ToolEntry {
  return {
    kind: "tool",
    id,
    title: "",
    name: null,
    toolKind: "other",
    status: "pending",
    content: [],
    locations: [],
    rawInput: undefined,
    rawOutput: undefined,
  };
}

function patchTool(tool: ToolEntry, update: ToolCallUpdate): ToolEntry {
  const progress = progressIn(update);
  const begun = tool.progress?.startedAt;
  const message = peerMessageIn(update);
  return {
    ...tool,
    ...(update.title != null ? { title: update.title } : {}),
    ...(update.name != null ? { name: update.name } : {}),
    ...(update.kind != null ? { toolKind: update.kind } : {}),
    ...(update.status != null ? { status: update.status } : {}),
    ...(update.content !== undefined ? { content: update.content ?? [] } : {}),
    ...(update.locations !== undefined ? { locations: update.locations ?? [] } : {}),
    ...(update.rawInput !== undefined ? { rawInput: update.rawInput } : {}),
    ...(update.rawOutput !== undefined ? { rawOutput: update.rawOutput } : {}),
    ...(progress
      ? { progress: begun === undefined ? progress : { startedAt: begun, ...progress } }
      : {}),
    ...(message ? { message } : {}),
  };
}

/** `message` with what `update` tells another session said in it; only a prompt can be one's. */
function withPeerMessage(message: MessageEntry, update: object): MessageEntry {
  const told = message.kind === "user" ? peerMessageIn(update) : null;
  return told ? { ...message, message: told } : message;
}

/** The thought tally acp-adapter puts in a chunk's `_meta`. */
function thinkingTokens(meta: Record<string, unknown> | null | undefined): number | null {
  const tokens = (meta?.acpAdapter as { thinkingTokens?: unknown } | undefined)?.thinkingTokens;
  return typeof tokens === "number" ? tokens : null;
}

/**
 * `entries` with thought `id` a tally of `tokens`, counted on the turn running:
 * a tally that grows replaces what it counted before.
 */
function withTokens(entries: Entry[], id: string, tokens: number | null, before: Entry[]): Entry[] {
  if (tokens === null) return entries;
  const known = before.find((e): e is MessageEntry => e.kind === "thought" && e.id === id);
  const delta = tokens - (known?.thinkingTokens ?? 0);
  let turn: TurnEntry | undefined;
  for (let i = entries.length - 1; i >= 0; i--) {
    const e = entries[i];
    if (e?.kind === "turn") {
      turn = e;
      break;
    }
  }
  return entries.map((e) => {
    if (e.kind === "thought" && e.id === id) return { ...e, thinkingTokens: tokens, tally: true };
    if (e === turn && turn.outcome === "running") {
      return { ...turn, thinkingTokens: (turn.thinkingTokens ?? 0) + delta };
    }
    return e;
  });
}

type Meta = Record<string, unknown> | null | undefined;

/** The times acp-adapter tells in an update's `_meta`: `at`, `startedAt` and `endedAt`. */
function toldTimes(meta: Meta): { at?: number; startedAt?: number; endedAt?: number } {
  const told = (meta?.acpAdapter ?? null) as Record<string, unknown> | null;
  const number = (key: string) => (typeof told?.[key] === "number" ? told[key] : undefined);
  return { at: number("at"), startedAt: number("startedAt"), endedAt: number("endedAt") };
}

function toldAt(meta: Meta): number | null {
  return toldTimes(meta).at ?? null;
}

/**
 * A span after an update: the agent's times when it tells any, since each of
 * its updates repeats every time it knows; otherwise as seen at `at`, opened
 * (`start`) or closed (`end`). `at` is undefined where nothing is to be timed.
 */
function span(
  known: Span | undefined,
  meta: Meta,
  at: number | undefined,
  start: boolean,
  end: boolean,
): Span | undefined {
  const told = toldTimes(meta);
  if (told.startedAt !== undefined || told.endedAt !== undefined) {
    return { startedAt: told.startedAt ?? null, endedAt: told.endedAt ?? null, agent: true };
  }
  if (known?.agent || at === undefined) return known;
  if (start) {
    if (!known) return { startedAt: at, endedAt: null, agent: false };
    return known.endedAt === null ? known : { ...known, endedAt: null };
  }
  if (end && known && known.endedAt === null) return { ...known, endedAt: at };
  return known;
}

function withSpan<T extends { times?: Span }>(entry: T, times: Span | undefined): T {
  return times ? { ...entry, times } : entry;
}

/** `message` with when it was said: a user's prompt its instant, a thought its span. */
function stamped(message: MessageEntry, meta: Meta, live: number | undefined): MessageEntry {
  if (message.kind === "user") {
    const told = toldAt(meta);
    if (told !== null) return { ...message, at: { time: told, agent: true } };
    return message.at || live === undefined
      ? message
      : { ...message, at: { time: live, agent: false } };
  }
  if (message.kind === "thought")
    return withSpan(message, span(message.times, meta, live, true, false));
  return message;
}

/**
 * `entries` with each thought timed here ended at `at` once something follows
 * it or its turn is over: a thought has no update of its own that says it
 * ended, and a late chunk can open one again behind others.
 */
function closeThought(entries: Entry[], at: number): Entry[] {
  const running = lastTurnOf(entries)?.outcome === "running";
  const last = entries.findLastIndex((e) => !isProgress(e));
  const open = (e: Entry, i: number) =>
    e.kind === "thought" &&
    e.times !== undefined &&
    !e.times.agent &&
    e.times.endedAt === null &&
    (i < last || !running);
  if (!entries.some(open)) return entries;
  return entries.map((e, i) =>
    open(e, i) && e.kind === "thought" && e.times
      ? { ...e, times: { ...e.times, endedAt: at } }
      : e,
  );
}

function lastTurnOf(entries: readonly Entry[]): TurnEntry | undefined {
  for (let i = entries.length - 1; i >= 0; i--) {
    const entry = entries[i];
    if (entry?.kind === "turn") return entry;
  }
  return undefined;
}

/** `entry` without the times this Chat took itself; the agent's own stay. */
function withoutOwnTimes<T extends Entry | Subagent>(entry: T): T {
  const own = entry as { at?: Instant; times?: Span };
  if (own.at && !own.at.agent) {
    const { at: _, ...rest } = own;
    return withoutOwnTimes(rest as T);
  }
  if (own.times && !own.times.agent) {
    const { times: _, ...rest } = own;
    return rest as T;
  }
  const ended = entry as { result?: BackgroundResult };
  if (ended.result?.times && !ended.result.times.agent) {
    const { times: _, ...result } = ended.result;
    return { ...entry, result };
  }
  return entry;
}

/** When the subagent's work is timed here: it came at `at` while it or its parent works. */
function liveFor(state: ChatState, subagent: Subagent, at: number | undefined): number | undefined {
  return at !== undefined && (isWorking(state) || isWorking(subagent)) ? at : undefined;
}

/**
 * `next` with how long the subagent ran: from when it was announced (`known`
 * none) or set to work again, until it is idle.
 */
function withSubagentTimes(
  known: Subagent | null,
  next: Subagent,
  meta: Meta,
  live: number | undefined,
): Subagent {
  const start = !known || (isWorking(next) && !isWorking(known));
  const end = known !== null && isWorking(known) && next.activity === "idle";
  const { cutOff: _, ...again } = next;
  return withSpan(isWorking(next) ? again : next, span(next.times, meta, live, start, end));
}

/**
 * Terminal output bytes, which ACP sends base64-encoded, as UTF-8 text, and
 * the bytes at their end of a character not yet whole, base64-encoded.
 */
function decoded(data: string): { text: string; rest: string } {
  const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
  const whole = wholeLength(bytes);
  return {
    text: new TextDecoder().decode(bytes.subarray(0, whole)),
    rest: btoa(String.fromCharCode(...bytes.subarray(whole))),
  };
}

/** How many of `bytes` end on a whole UTF-8 character: all but the start of one cut off. */
function wholeLength(bytes: Uint8Array): number {
  for (let back = 1; back <= Math.min(3, bytes.length); back++) {
    const byte = bytes[bytes.length - back] as number;
    if ((byte & 0xc0) === 0x80) continue;
    const size = byte >= 0xf0 ? 4 : byte >= 0xe0 ? 3 : byte >= 0xc0 ? 2 : 1;
    return size > back ? bytes.length - back : bytes.length;
  }
  return bytes.length;
}

/** What a terminal holds after a snapshot of its whole output. */
function snapshot(data: string): Pick<TerminalView, "output" | "undecoded"> {
  const { text, rest } = decoded(data);
  return { output: text, ...(rest !== "" ? { undecoded: rest } : {}) };
}

/** `terminal` with the bytes it held decoded as they are, since no chunk will complete them. */
function flushed(terminal: TerminalView): TerminalView {
  if (!terminal.undecoded) return terminal;
  const bytes = Uint8Array.from(atob(terminal.undecoded), (c) => c.charCodeAt(0));
  return { ...withoutHeld(terminal), output: terminal.output + new TextDecoder().decode(bytes) };
}

function withoutHeld(terminal: TerminalView): TerminalView {
  const { undecoded: _, ...rest } = terminal;
  return rest;
}

/** `terminal` with the chunk `data` after what it held, a character it completes joined whole. */
function chunked(terminal: TerminalView, data: string): TerminalView {
  const held = terminal.undecoded ? atob(terminal.undecoded) : "";
  const { text, rest } = decoded(btoa(held + atob(data)));
  return {
    ...withoutHeld(terminal),
    output: terminal.output + text,
    ...(rest !== "" ? { undecoded: rest } : {}),
  };
}

function untimed(terminal: TerminalView): TerminalView {
  const { times: _, ...rest } = terminal;
  return rest;
}

/** Where each subagent and terminal `before` listed and `after` does not left the background. */
function endsOf(
  before: readonly BackgroundWork[],
  after: readonly BackgroundWork[],
  id: string,
  at: number | undefined,
): BackgroundEndEntry[] {
  const still = new Set(after.map(workOf).map((w) => w && `${w.type}:${w.id}`));
  return before.flatMap((listed) => {
    const work = workOf(listed);
    if (!work || still.has(`${work.type}:${work.id}`)) return [];
    return [
      {
        kind: "background-end" as const,
        id: `${id}:${work.type}:${work.id}`,
        work,
        ...(at !== undefined ? { at: { time: at, agent: false } } : {}),
      },
    ];
  });
}

/** A subagent or terminal the agent lists as background work; none for work of another kind. */
export function workOf(work: BackgroundWork): { type: "subagent" | "terminal"; id: string } | null {
  if (work.type === "subagent")
    return { type: "subagent", id: (work as { sessionId: string }).sessionId };
  if (work.type === "terminal")
    return { type: "terminal", id: (work as { terminalId: string }).terminalId };
  return null;
}

/**
 * What tells each piece of listed background work apart from the rest: the
 * subagent, terminal or tool call it is, or the task id other work carries,
 * else its place among the work of its type that carries none, so work of
 * another type leaving the list does not make it new.
 */
export function backgroundKeys(background: readonly BackgroundWork[]): string[] {
  const unnamed = new Map<string, number>();
  return background.map((work) => {
    const fields = work as Record<string, unknown>;
    const field = (key: string) => {
      const value = fields[key];
      return typeof value === "string" && value !== "" ? value : null;
    };
    const id =
      work.type === "subagent"
        ? field("sessionId")
        : work.type === "terminal"
          ? field("terminalId")
          : work.type === "tool_call"
            ? field("toolCallId")
            : field("taskId");
    if (id !== null) return `${work.type}:${id}`;
    const place = unnamed.get(work.type) ?? 0;
    unnamed.set(work.type, place + 1);
    return `${work.type}:#${place}`;
  });
}

/** When each piece of `background` was first seen listed: as `since` had it, else `at`. */
function sinceOf(
  since: Record<string, number>,
  background: BackgroundWork[] | null,
  at: number | undefined,
): Record<string, number> {
  const next: Record<string, number> = {};
  for (const key of backgroundKeys(background ?? [])) {
    const first = since[key] ?? at;
    if (first !== undefined) next[key] = first;
  }
  return next;
}

/** Updates that can end background work, or list it. */
const ENDING = new Set(["state_update", "subagent_update", "terminal_update"]);

/**
 * `state` with each line where background work left the list following how
 * that run ended, until the work runs again: the line keeps the run it saw.
 */
function settled(state: ChatState, update: SessionUpdate): ChatState {
  return ENDING.has(update.sessionUpdate) ? withResults(state) : state;
}

function withResults(state: ChatState): ChatState {
  const latest = new Map<string, number>();
  state.entries.forEach((e, i) => {
    if (e.kind === "background-end") latest.set(`${e.work.type}:${e.work.id}`, i);
  });
  let entries: Entry[] | null = null;
  state.entries.forEach((e, i) => {
    if (e.kind !== "background-end" || e.closed) return;
    const result = workResult(state, e.work);
    const runsAgain = latest.get(`${e.work.type}:${e.work.id}`) !== i || (!result && e.result);
    const next: BackgroundEndEntry = runsAgain
      ? { ...e, closed: true }
      : result && !sameResult(result, e.result)
        ? { ...e, result }
        : e;
    if (next === e) return;
    entries ??= [...state.entries];
    entries[i] = next;
  });
  return entries ? { ...state, entries } : state;
}

function sameResult(a: BackgroundResult, b: BackgroundResult | undefined): boolean {
  return (
    b !== undefined &&
    a.state === b.state &&
    a.durationMs === b.durationMs &&
    a.times?.startedAt === b.times?.startedAt &&
    a.times?.endedAt === b.times?.endedAt &&
    a.times?.agent === b.times?.agent
  );
}

/** How the subagent or terminal `work` ended; none while it runs or is not known. */
function workResult(
  state: ChatState,
  work: { type: "subagent" | "terminal"; id: string },
): BackgroundResult | null {
  if (work.type === "subagent") {
    const subagent = state.subagents[work.id];
    if (!subagent || isWorking(subagent)) return null;
    return {
      state: subagentResult(subagent),
      ...(subagent.times ? { times: subagent.times } : {}),
    };
  }
  const terminal = state.terminals[work.id];
  const result = terminal ? terminalResult(terminal) : null;
  if (!terminal || result === null) return null;
  return {
    state: result,
    ...(terminal.times ? { times: terminal.times } : {}),
    ...(terminal.durationMs !== undefined ? { durationMs: terminal.durationMs } : {}),
  };
}

/** How a subagent no longer at work ended. */
export function subagentResult(subagent: Subagent): BackgroundResult["state"] {
  if (subagent.cutOff) return "ended";
  return lastTurn(subagent)?.outcome === "failed" ? "failed" : "done";
}

/** How a shell ended; none while it runs. */
export function terminalResult(terminal: TerminalView): BackgroundResult["state"] | null {
  if (terminal.exitStatus !== null) return terminalFailed(terminal) ? "failed" : "done";
  return terminal.cutOff ? "ended" : null;
}

/** A shell failed when the agent says so, or its exit code is not zero. */
export function terminalFailed(terminal: TerminalView): boolean {
  const code = terminal.exitStatus?.exitCode;
  return terminal.ended === "failed" || (typeof code === "number" && code !== 0);
}
