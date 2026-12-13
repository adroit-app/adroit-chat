import type { ContentBlock } from "./acp.ts";

/**
 * The text a suggested prompt offers the composer to write: none for no
 * suggestion, blank text, or one that carries anything but text, which a
 * draft of plain text could not send as the agent suggested it.
 */
export function suggestionText(suggestion: readonly ContentBlock[] | null): string | null {
  if (!suggestion) return null;
  let text = "";
  for (const block of suggestion) {
    if (block.type !== "text") return null;
    text += block.text;
  }
  return text.trim() === "" ? null : text;
}
