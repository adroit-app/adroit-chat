import { type Activity, type CurrentActivity, tokens } from "@adroit-app/chat-core";
import { type IconName, kindIcon } from "./icons.ts";
import { fileName } from "./read.ts";

/** How long nothing arrives, in ms, before the line says the agent works: quick steps show none. */
export const WORKING_AFTER = 1000;

/** The line at the conversation's end that says what the agent is doing. */
export interface ActivityLine {
  icon: IconName;
  title: string;
  /** How far it is, such as the lines written; empty when not known. */
  detail: string;
  /** What the title shortens, whole. */
  hint: string | null;
  /** Since when, in ms since the epoch; none when not known. */
  since: number | null;
}

/**
 * The line for `activity`. Where that has none, what was `held` keeps its
 * line until the agent would be said to work, so that it does not blink
 * between the end of one activity and the telling of the next.
 */
export function activityLine(
  activity: CurrentActivity | null,
  now: number,
  held: { activity: Activity; at: number } | null = null,
): ActivityLine | null {
  const line = lineOf(activity, now);
  if (line || !held || now - held.at >= WORKING_AFTER) return line;
  return lineOf(held.activity, now);
}

function lineOf(activity: CurrentActivity | null, now: number): ActivityLine | null {
  if (!activity) return null;
  const since = activity.startedAt;
  switch (activity.type) {
    case "working":
      return since !== null && now - since < WORKING_AFTER
        ? null
        : { icon: "sparkles", title: "Working…", detail: "", hint: null, since };
    case "thinking": {
      const detail = activity.tokens ? `${tokens(activity.tokens)} tokens` : "";
      return { icon: "brain", title: "Thinking", detail, hint: null, since };
    }
    case "tool_input": {
      const { kind, name, path, lines } = activity;
      const icon = kindIcon(kind);
      if (kind === "edit" && path) {
        const title = `Writing ${fileName(path)}`;
        return { icon, title, detail: lineCount(lines), hint: path, since };
      }
      if (kind === "execute") {
        return { icon, title: "Writing a command", detail: lineCount(lines), hint: null, since };
      }
      return { icon, title: `Preparing ${shortName(name)}`, detail: "", hint: name, since };
    }
  }
}

function lineCount(lines: number | undefined): string {
  return lines ? `${lines.toLocaleString("en-US")} ${lines === 1 ? "line" : "lines"}` : "";
}

/** An MCP tool's own name, without the server it is on (`mcp__<server>__<tool>`). */
function shortName(name: string): string {
  return name.replace(/^mcp__.+?__(?=.)/, "");
}
