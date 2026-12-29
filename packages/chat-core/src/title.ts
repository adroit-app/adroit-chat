import { promptBlocks } from "./peer.ts";
import type { Entry } from "./state.ts";
import { firstLine, textOf } from "./text.ts";

/**
 * The session's title as the Chat shows it: the name the user gave it here,
 * else the agent's title (`session_info_update`), else the first line of
 * the first prompt, else "New session".
 */
export function displayTitle(
  state: { title: string | null; entries: readonly Entry[] },
  local: string | null,
): string {
  if (local?.trim()) return local.trim();
  if (state.title?.trim()) return state.title.trim();
  for (const entry of state.entries) {
    const prompt = promptBlocks(entry);
    if (prompt) return firstLine(textOf(prompt)) || "New session";
  }
  return "New session";
}
