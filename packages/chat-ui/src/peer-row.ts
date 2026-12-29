import { firstLine, type PeerMessage, type ToolEntry } from "@adroit-app/chat-core";
import type { IconName } from "./icons.ts";

/** How a message's row is coloured: `waits` when the peer waits on someone, `queued` before the agent has it. */
export type PeerTone = "running" | "cancelled" | "paused" | "failed" | "waits" | "queued" | "done";

/**
 * The mark of a message's row. One a tool call sent goes by the `status` of
 * the call until it is completed; one received has none.
 */
export function peerMark(
  { state }: PeerMessage,
  status: ToolEntry["status"] | null,
): { icon: IconName; tone: PeerTone } {
  switch (status) {
    case "pending":
    case "in_progress":
      return { icon: "loader", tone: "running" };
    case "cancelled":
      return { icon: "ban", tone: "cancelled" };
    case "paused":
      return { icon: "playerPause", tone: "paused" };
    case "failed":
      return { icon: "x", tone: "failed" };
  }
  switch (state) {
    case "asks":
      return { icon: "helpCircle", tone: "waits" };
    case "quiet":
      return { icon: "clock", tone: "waits" };
    case "failed":
      return { icon: "x", tone: "failed" };
    case "queued":
      return { icon: "clock", tone: "queued" };
    default:
      return { icon: "check", tone: "done" };
  }
}

/** What a message's row says, part by part, and whole for a screen reader, which sees no arrow. */
export function peerLine({ direction, peer, label = "", text }: PeerMessage): {
  code: string;
  name: string;
  label: string;
  text: string;
  spoken: string;
} {
  const code = `#${peer.code}`;
  const name = peer.name ?? "";
  const line = firstLine(text);
  const who = [direction === "in" ? "From" : "To", code, name].filter((p) => p !== "").join(" ");
  const what = [label, line].filter((p) => p !== "").join(" · ");
  return { code, name, label, text: line, spoken: what === "" ? who : `${who}: ${what}` };
}
