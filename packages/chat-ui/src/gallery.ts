/** The most tiles a prompt's images take in a row, sent or still to send. */
export const TILES = 5;

/**
 * How `count` images lie in a row of at most `tiles`: how many are shown
 * whole, and how many the last tile stands for when they do not all fit.
 */
export function tileRow(count: number, tiles = TILES): { shown: number; more: number } {
  if (count <= tiles) return { shown: count, more: 0 };
  return { shown: tiles - 1, more: count - (tiles - 1) };
}

/** The image `delta` steps from `index` among `count`, held at the first and the last. */
export function stepped(index: number, delta: number, count: number): number {
  return Math.min(Math.max(index + delta, 0), count - 1);
}

/** Where a strip `view` wide scrolls to bring `item` to its middle, within the strip's ends. */
export function centredScroll(
  item: { left: number; width: number },
  view: { width: number; scrollWidth: number },
): number {
  const middle = item.left - (view.width - item.width) / 2;
  return Math.min(Math.max(middle, 0), Math.max(view.scrollWidth - view.width, 0));
}
