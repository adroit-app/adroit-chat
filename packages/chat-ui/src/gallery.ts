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
