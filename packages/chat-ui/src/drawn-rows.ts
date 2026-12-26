/** How many rows at the end of the conversation are drawn. */
export const DRAWN_ROWS = 60;

/** How many more are drawn each time the view nears the first drawn: few enough to be drawn between two frames. */
export const EARLIER_ROWS = 12;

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
  /** What the rows last placed go by. */
  #keys: readonly string[] = [];

  /**
   * Takes the rows as they are now, each by its key. History that came in
   * before them moves the first row drawn along with them: what came is drawn
   * as the view nears it, not all at once.
   */
  place(keys: readonly string[]): void {
    const was = this.#keys;
    this.#keys = keys;
    const from = this.#from;
    if (from === null || keys[from] === was[from]) return;
    const at = new Map(keys.map((key, index) => [key, index]));
    // The first drawn may go on from what came, and have another key for it.
    for (let i = from; i < was.length; i++) {
      const now = at.get(was[i] as string);
      if (now === undefined) continue;
      this.#from = Math.max(0, now - (i - from));
      return;
    }
  }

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

  /** Draws `EARLIER_ROWS` more of `total` rows before the first drawn; whether there were any. */
  earlier(total: number): boolean {
    const first = this.hidden(total);
    if (first === 0) return false;
    this.#from = Math.max(0, first - EARLIER_ROWS);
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
