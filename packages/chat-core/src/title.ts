import type { Entry } from "./state.ts";
import { firstLine, textOf } from "./text.ts";

/**
 * The session's title as the Chat shows it: the name the user gave it here,
 * else the agent's title (`session_info_update`), else the first line of
 * the first prompt, else "New session".
 */
export function displayTitle(
  state: { title: string | null; entries: readonly Pick<Entry, "kind">[] },
  local: string | null,
): string {
  if (local?.trim()) return local.trim();
  if (state.title?.trim()) return state.title.trim();
  const first = state.entries.find((e) => e.kind === "user") as
    | (Entry & { kind: "user" })
    | undefined;
  const line = first ? firstLine(textOf(first.content)).trim() : "";
  return line || "New session";
}
