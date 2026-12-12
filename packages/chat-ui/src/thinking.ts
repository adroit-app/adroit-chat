/**
 * Whether a block of thinking is shown open: what the user chose for it, if
 * they did; otherwise open while the agent is still thinking it and folded
 * once done, or folded throughout when the host folds thinking.
 */
export function thinkingOpen(block: {
  running: boolean;
  foldThinking: boolean;
  chosen: boolean | undefined;
}): boolean {
  return block.chosen ?? (block.running && !block.foldThinking);
}
