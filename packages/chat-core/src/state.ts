import type {
  AvailableCommand,
  BackgroundWork,
  ContentBlock,
  Cost,
  CreateElicitationRequest,
  CreateElicitationResponse,
  NoticeSeverity,
  PlanUpdateContent,
  RequestPermissionOutcome,
  RequestPermissionRequest,
  SessionConfigOption,
  TerminalExitStatus,
  ToolCallContent,
  ToolCallLocation,
  ToolCallStatus,
  ToolKind,
  Usage,
} from "./acp.ts";
import type { ConfigChange } from "./config.ts";
import type { Activity, ContextBreakdown, PromptDelivery } from "./connection.ts";
import type { McpServers } from "./mcp.ts";
import type { ChatError } from "./errors.ts";
import type { PeerMessage } from "./peer.ts";
import type { Progress } from "./progress.ts";

/**
 * When something happened, in ms since the epoch: as the agent told it
 * (`_meta.acpAdapter.at`), or, when it told none, when this Chat saw it.
 */
export interface Instant {
  time: number;
  agent: boolean;
}

/**
 * When something started and ended, in ms since the epoch: as the agent told
 * them (`_meta.acpAdapter.startedAt` and `endedAt`), or, when it told none,
 * when this Chat saw it start and end. `null` for an end not yet come, or a
 * time the agent did not record.
 */
export interface Span {
  startedAt: number | null;
  endedAt: number | null;
  agent: boolean;
}

/** A message, by the `messageId` the agent gave it, and what it holds so far. */
export interface MessageEntry {
  kind: "user" | "agent" | "thought";
  id: string;
  content: ContentBlock[];
  /** How many tokens a thought ran to, when the agent counts it without saying it (acp-adapter). */
  thinkingTokens?: number;
  /** A thought known only by its count: nothing of it to read. */
  tally?: boolean;
  /** When the agent took a user's prompt; none when not known, as in a replay without times. */
  at?: Instant;
  /** How long a thought ran; none when not known. */
  times?: Span;
  /**
   * A user's prompt no turn that begins after it answers: taken into a turn
   * already running, or left after the last turn of a replayed history.
   */
  takenIn?: true;
  /** What another session said, when it came as a user's prompt (`_meta.adroitChat.message`). */
  message?: PeerMessage;
}

/** A message sent between sessions, as a subagent's task from its parent. */
export interface SessionMessageEntry {
  kind: "session-message";
  id: string;
  senderSessionId: string | null;
  recipientSessionId: string | null;
  content: ContentBlock[];
}

export interface ToolEntry {
  kind: "tool";
  /** The ACP tool call id. */
  id: string;
  title: string;
  /** The agent's own name for the tool, when it says. */
  name: string | null;
  toolKind: ToolKind;
  status: ToolCallStatus;
  content: ToolCallContent[];
  locations: ToolCallLocation[];
  rawInput: unknown;
  rawOutput: unknown;
  /**
   * When the call started and ended (ms since the epoch): the agent's own
   * times when it gave them, otherwise when this Chat saw it start and end.
   * None for a call first seen already finished, as in a replay.
   */
  times?: Span;
  /** How far its work is, when it tells (`_meta.adroitChat.progress`): the call is a progress row then. */
  progress?: Progress;
  /** What the call says to another session, when it tells (`_meta.adroitChat.message`). */
  message?: PeerMessage;
}

/** How a stretch of foreground work went. */
export type TurnOutcome = "running" | "ended" | "cancelled" | "failed";

/** A stretch of foreground work, from the agent reporting it active to reporting it idle. */
export interface TurnEntry {
  kind: "turn";
  id: string;
  outcome: TurnOutcome;
  /** The stop reason the agent gave, as it gave it. */
  stopReason: string | null;
  usage: Usage | null;
  /** Why it failed; none unless it did. */
  error: ChatError | null;
  /** Tokens the agent thought in this turn without saying what, when it counted them. */
  thinkingTokens: number | null;
  /** When the turn started and ended; none when not known. */
  times?: Span;
}

export type AskRequest =
  | { type: "permission"; request: RequestPermissionRequest }
  | { type: "elicitation"; request: CreateElicitationRequest };

export type AskAnswer =
  | { type: "permission"; outcome: RequestPermissionOutcome }
  | { type: "elicitation"; response: CreateElicitationResponse }
  /** The agent stopped waiting on it before the user answered here. */
  | { type: "withdrawn" };

export interface AskEntry {
  kind: "ask";
  id: string;
  ask: AskRequest;
  /** How it was answered; none while it waits. */
  answer: AskAnswer | null;
  /** When the agent asked, as this Chat saw it (ms since the epoch). */
  at?: number;
}

export interface NoticeEntry {
  kind: "notice";
  id: string;
  severity: NoticeSeverity;
  title: string;
  description: string | null;
}

export interface CompactionEntry {
  kind: "compaction";
  id: string;
  status: string | null;
  summary: ContentBlock[];
  error: string | null;
  /** How long it ran; none when not known. */
  times?: Span;
}

/** Where a subagent was announced; what it did is in `ChatState.subagents`. */
export interface SubagentEntry {
  kind: "subagent";
  id: string;
}

/** How a run of background work ended. */
export interface BackgroundResult {
  /** `ended` when the connection closed before the work was over: how it went is not known. */
  state: "done" | "failed" | "ended";
  /** When it ran, if timed. */
  times?: Span;
  /** How long it ran, in ms, as the agent told it. */
  durationMs?: number;
}

/**
 * Background work that left the agent's list of what runs in the background:
 * where, in the transcript, it was seen to finish.
 */
export interface BackgroundEndEntry {
  kind: "background-end";
  id: string;
  /** The work: a subagent by its session's id, or a terminal by its own. */
  work: { type: "subagent" | "terminal"; id: string };
  /** When it left the list. */
  at?: Instant;
  /** How it ended, once it has: as of that end, whatever runs under its name later. */
  result?: BackgroundResult;
  /** Whether the work has run again since, so `result` no longer follows it. */
  closed?: true;
}

export type Entry =
  | MessageEntry
  | SessionMessageEntry
  | ToolEntry
  | TurnEntry
  | AskEntry
  | NoticeEntry
  | CompactionEntry
  | SubagentEntry
  | BackgroundEndEntry;

/** A display-only terminal the agent owns, which tool calls refer to. */
export interface TerminalView {
  id: string;
  command: string | null;
  output: string;
  exitStatus: TerminalExitStatus | null;
  /** When it ran, as this Chat saw it start and end while live; none when not known. */
  times?: Span;
  /** How long it ran, as the agent timed it (`_meta.acpAdapter.durationMs`). */
  durationMs?: number;
  /** The bytes at the output's end of a character not yet whole, base64-encoded, for the next chunk to complete. */
  undecoded?: string;
  /** How it ended, as the agent told it (`_meta.acpAdapter.status`): `completed`, `failed`, `stopped`, `killed`. */
  ended?: string;
  /** The connection closed before it exited. */
  cutOff?: true;
}

/** What a session does: the foreground state, and its transcript. */
export interface Transcript {
  entries: Entry[];
  terminals: Record<string, TerminalView>;
  /** `idle`, `running`, `requires_action`, `unknown`, or what the agent said. */
  activity: string;
}

/** A session this one created and owns, and what it did. */
export interface Subagent extends Transcript {
  sessionId: string;
  title: string | null;
  description: string | null;
  /** How long it ran, from when it was announced; none when not known. */
  times?: Span;
  /** The connection closed while it worked, or while the agent listed it in the background. */
  cutOff?: true;
}

/** A prompt the user sent, and the key every attempt to send it carries. */
export interface Submission {
  id: string;
  prompt: ContentBlock[];
  idempotencyKey: string;
  /** When the user first sent it, in ms since the epoch. */
  at: number;
  /**
   * How it reaches the agent once queued, as the agent side last said or as
   * asked since; null where the agent side does not deliver per prompt.
   */
  delivery: PromptDelivery | null;
  /**
   * A change the user asked for, of its delivery or to take it back, waits
   * on the agent side's answer; nothing more is asked of it meanwhile.
   */
  asking: boolean;
  /** Why the last attempt to send it did not reach the transcript. */
  error: ChatError | null;
  /** What the host gave to go with it, never as the user's message; none when it gave none. */
  context?: readonly string[];
  /**
   * Sent while nothing ran, waited on the user, or waited to be taken in:
   * the agent takes it next, so it reads as the user's message on its way,
   * not as queued. Fixed when sent, so the turn it starts does not queue it.
   */
  sending: boolean;
}

/** JSON-RPC's `auth_required`: the agent needs the user to sign in. */
export const AUTH_REQUIRED = -32000;

/** A way to sign in the agent offers, as ACP's `authMethods` lists it. */
export interface SignInMethod {
  id: string;
  name: string;
  description?: string | null;
  /** `terminal` runs the agent with `args` for the user; `agent` (or none) is the agent's own. */
  type?: string;
  args?: string[];
  env?: Record<string, string>;
  /** What the agent says of the method beyond ACP's fields (ACP's `_meta`). */
  _meta?: Record<string, unknown> | null;
}

/**
 * Whether signing in with `method` asks the user for an API key: its `_meta`
 * names one under `api-key`, as Gemini CLI marks its key method. ACP has no
 * field for it; the key goes back under the same name.
 */
export function takesApiKey(method: SignInMethod): boolean {
  return method.type !== "terminal" && method._meta?.["api-key"] != null;
}

/** A prompt to send again as it was, under its own key. */
export interface Resend {
  prompt: ContentBlock[];
  idempotencyKey: string;
  /** The context it was first sent with. */
  context?: readonly string[];
}

/** The agent waits for the user to sign in. */
export interface SignIn {
  /** Not signed in when the session opened, or signed out since. */
  reason: "not_signed_in" | "signed_out";
  /** The prompt that failed for want of sign-in, to send again once signed in. */
  retry: Resend | null;
  /** Why the last attempt to sign in failed. */
  error: ChatError | null;
  /** The agent refused `retry`, rather than failing in a turn after it took it in. */
  refused?: true;
  /** A turn began since, in which any work of the agent's shows that it has the sign-in. */
  turnSince?: true;
}

/** Who the agent is signed in as, as it last reported. */
export interface Account {
  signedIn: boolean;
  label: string | null;
}

/** The context window and the cost as last reported; null for a value the agent has not reported or has cleared. */
export interface ContextUsage {
  used: number | null;
  size: number | null;
  cost: Cost | null;
}

/** What fills the context window, as last read from the agent, and how reading it goes. */
export interface ContextReading {
  /** It was asked for and the agent has not answered yet. */
  reading: boolean;
  /** What the agent last told; kept while it is read again. */
  told: ContextBreakdown | null;
  /** Why the last reading failed. */
  error: ChatError | null;
}

export interface ChatState extends Transcript {
  sessionId: string;
  subagents: Record<string, Subagent>;
  /** Plans by id, in the order they were first reported. */
  plans: Record<string, PlanUpdateContent>;
  /** Work running apart from the foreground, as last reported; none when not reported. */
  background: BackgroundWork[] | null;
  /** When each piece of the listed background work was first seen listed, in ms since the epoch, by `backgroundKeys`. */
  backgroundSince: Record<string, number>;
  context: ContextUsage | null;
  /** What fills the context window; none before it was first asked for. */
  breakdown: ContextReading | null;
  /** The agent's MCP servers; none before they were first asked for. */
  mcp: McpServers | null;
  commands: AvailableCommand[];
  /** The agent has sent a list of its commands, if an empty one. */
  commandsReported: boolean;
  /** The session's settings as the agent reports them (ACP's config options), as last reported. */
  configOptions: SessionConfigOption[];
  /** A change to a config option sent to the agent and not yet answered; one at a time. */
  configChange: ConfigChange | null;
  /** Why the last change to a config option did not take: the agent refused it, or it failed. */
  configError: { configId: string; error: ChatError } | null;
  title: string | null;
  /**
   * Prompts sent and not yet inserted: the agent holds them while it works,
   * or the request failed. Mirrors the agent's queue; it is not one.
   */
  pending: Submission[];
  /**
   * The prompt, by its submission's id, that the agent has yet to answer:
   * sent while nothing ran, or taken in from the queue, with no word,
   * thought, tool call or ask since and its turn not ended. None when no
   * prompt waits on the agent.
   */
  awaiting: string | null;
  /**
   * What the agent last told it is doing (`ChatClient.activityChanged`);
   * none once that is over, or the turn it was told in.
   */
  doing: Activity | null;
  /**
   * What it told last, and when it told that it is over, until anything else
   * comes; none when its turn, or what followed from it, ended it.
   */
  done: { activity: Activity; at: number } | null;
  /**
   * When the conversation last moved, in ms since the epoch: a prompt went
   * out, or the agent wrote, called, asked, or told what it is doing. None
   * when not known.
   */
  movedAt: number | null;
  /** A cancel was asked for the running work and the agent has not reported it idle. */
  cancelling: boolean;
  /** A stop was asked, between turns, of work the agent lists but cannot name, and it is listed yet. */
  stopAsked: boolean;
  /** The agent waits for the user to sign in; none while it does not. */
  signIn: SignIn | null;
  /** The agent last told its state as a turn failed for want of sign-in. */
  signedOut: boolean;
  /** A prompt offered to send again now that the user signed in. */
  retry: Resend | null;
  account: Account | null;
  /**
   * The last prompt the agent took in, which a sign-in may need to send
   * again; none once a turn ended on it otherwise, or the user was done with it.
   */
  lastSubmission: Resend | null;
  /**
   * The prompt the agent predicts the user sends next, its most likely, as
   * it last suggested; none once it withdrew it or the user moved on: sent
   * a prompt, or work started or was cancelled.
   */
  suggestion: ContentBlock[] | null;
  /**
   * How much of the session's history before what was told the connection
   * can still tell (`ChatConnection.earlier`); none where it tells none.
   */
  earlier: Earlier | null;
  /** The next number this state hands out for an id of its own. */
  serial: number;
  /** What the ids this state hands out begin with, so that those of history told later stay apart. */
  ids: string;
}

/**
 * The session's history before what was told: `more` may be left, `loading`
 * is being asked for, `start` was reached, and `failed` could not be told, with why.
 */
export type Earlier =
  { status: "more" | "loading" | "start" } | { status: "failed"; error: ChatError };

export function initialState(sessionId: string): ChatState {
  return {
    sessionId,
    entries: [],
    terminals: {},
    activity: "idle",
    subagents: {},
    plans: {},
    background: null,
    backgroundSince: {},
    context: null,
    breakdown: null,
    mcp: null,
    commands: [],
    commandsReported: false,
    configOptions: [],
    configChange: null,
    configError: null,
    title: null,
    pending: [],
    awaiting: null,
    doing: null,
    done: null,
    movedAt: null,
    cancelling: false,
    stopAsked: false,
    signIn: null,
    signedOut: false,
    retry: null,
    account: null,
    lastSubmission: null,
    suggestion: null,
    earlier: null,
    serial: 0,
    ids: "e",
  };
}
