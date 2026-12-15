/** How many rows at the end of the conversation are drawn, and how many more each time the view nears the first drawn. */
export const DRAWN_ROWS = 60;

/**
 * Which rows of the conversation are drawn: those at its end while the view
 * follows it; from a row further up once the view leaves the end, which
 * stays the first drawn as more come at the end, so what is read is never
 * taken from under the reader.
 */
export class DrawnRows {
  /** How many rows at the end are drawn: more once they did not fill the view. */
  #end = DRAWN_ROWS;
  /** The first row drawn, once the view left the end; none while only the end is. */
  #from: number | null = null;

  /** The rows of `rows` to draw. */
  slice<T>(rows: readonly T[]): readonly T[] {
    const hidden = this.hidden(rows.length);
    return hidden === 0 ? rows : rows.slice(hidden);
  }

  /** How many of `total` rows, from the first, are not drawn. */
  hidden(total: number): number {
    const end = Math.max(0, total - this.#end);
    // Rows folded away, as a compaction does, never leave fewer than the end drawn.
    return this.#from === null ? end : Math.min(this.#from, end);
  }

  /** Draws `DRAWN_ROWS` more of `total` rows before the first drawn; whether there were any. */
  earlier(total: number): boolean {
    const first = this.hidden(total);
    if (first === 0) return false;
    this.#from = Math.max(0, first - DRAWN_ROWS);
    return true;
  }

  /**
   * Draws `DRAWN_ROWS` more rows at the end from now on, for an end too short
   * to fill the view, which could then never be scrolled back from; whether
   * any of `total` rows were left to draw.
   */
  widen(total: number): boolean {
    if (this.hidden(total) === 0) return false;
    this.#end += DRAWN_ROWS;
    return true;
  }

  /** Keeps the first row drawn of `total` rows the first drawn, as more come at the end. */
  hold(total: number): void {
    this.#from ??= this.hidden(total);
  }

  /** Draws every row. */
  all(): void {
    this.#from = 0;
  }

  /** Back to drawing only the end; whether any row drawn for reading back was let go. */
  letGo(): boolean {
    if (this.#from === null) return false;
    this.#from = null;
    return true;
  }
}
