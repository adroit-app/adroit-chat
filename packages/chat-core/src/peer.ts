import type { ContentBlock } from "./acp.ts";
import { isProgress } from "./progress.ts";
import type { Entry, MessageEntry, ToolEntry } from "./state.ts";

/** Another session of the host's, as the host names it. */
export interface Peer {
  id: string;
  /** Its short code, without the `#` it is shown with. */
  code: string;
  name: string | null;
}

const STATES = ["asks", "quiet", "failed", "queued"] as const;

/** A message between this session and another, as `_meta.adroitChat.message` last told it. */
export interface PeerMessage {
  direction: "in" | "out";
  peer: Peer;
  /** What was said, as Markdown, without what the host wrote around it for the agent. */
  text: string;
  /** What kind of message it is, in a word or two. */
  label?: string;
  state?: (typeof STATES)[number];
  /** The user's own words, passed on by the peer. */
  words?: true;
}

/** The message an update carries; none when it carries none, or one that does not read. */
export function peerMessageIn(update: object): PeerMessage | null {
  const told = recordIn(recordIn(recordIn(recordIn(update)?._meta)?.adroitChat)?.message);
  const peer = recordIn(told?.peer);
  if (!told || !peer) return null;
  const { direction, text, label, state, words } = told;
  const { id, code, name } = peer;
  if (direction !== "in" && direction !== "out") return null;
  if (typeof id !== "string" || typeof code !== "string" || typeof text !== "string") return null;
  if (name !== null && typeof name !== "string") return null;
  if (label !== undefined && typeof label !== "string") return null;
  if (state !== undefined && !isState(state)) return null;
  if (words !== undefined && words !== true) return null;
  return {
    direction,
    peer: { id, code, name },
    text,
    ...(label === undefined ? {} : { label }),
    ...(state === undefined ? {} : { state }),
    ...(words ? { words } : {}),
  };
}

/** A prompt or a tool call drawn as the row of a message between sessions. */
export type PeerEntry = (MessageEntry | ToolEntry) & { message: PeerMessage };

/** Whether `entry` is the row of a message between sessions, neither the user's prompt nor a plain tool call. */
export function isPeerRow(entry: Entry | undefined): entry is PeerEntry {
  if (entry?.kind === "tool") return entry.message !== undefined && !isProgress(entry);
  return entry?.kind === "user" && entry.message !== undefined && !entry.message.words;
}

/**
 * What the user said in `entry`; null when it is no prompt of theirs. Words
 * another session passed on are told as they were said, in place of the text
 * the agent was given around them.
 */
export function promptBlocks(entry: Entry): ContentBlock[] | null {
  if (entry.kind !== "user" || isPeerRow(entry)) return null;
  if (!entry.message) return entry.content;
  return [
    { type: "text", text: entry.message.text },
    ...entry.content.filter((block) => block.type !== "text"),
  ];
}

const isState = (value: unknown): value is (typeof STATES)[number] =>
  STATES.some((state) => state === value);

function recordIn(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}
