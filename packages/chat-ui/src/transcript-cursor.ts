/** Where the items are, as a move needs to know them. */
export interface CursorPlace {
  /** How many items the transcript draws. */
  count: number;
  /** The item at the top of the view, where a cursor not yet placed starts; none in an empty view. */
  inView: number | null;
}

/**
 * The cursor on one item of the transcript, by its place among the items
 * drawn, and the items selected from where a selection started to it.
 */
export class TranscriptCursor {
  #at: number | null = null;
  #anchor: number | null = null;

  get at(): number | null {
    return this.#at;
  }

  get selecting(): boolean {
    return this.#anchor !== null;
  }

  /** The items selected, first to last; the cursor's alone with no selection; none without a cursor. */
  get selected(): { from: number; to: number } | null {
    if (this.#at === null) return null;
    const anchor = this.#anchor ?? this.#at;
    return { from: Math.min(anchor, this.#at), to: Math.max(anchor, this.#at) };
  }

  /** Moves `by` items; first moved, it lands where the view is, or on the last item. */
  move(by: 1 | -1, place: CursorPlace): void {
    if (place.count === 0) return;
    if (this.#at === null) {
      this.#at = place.inView ?? place.count - 1;
      return;
    }
    this.to(this.#at + by, place.count);
  }

  /** Goes to item `index`, kept within the `count` there are. */
  to(index: number, count: number): void {
    this.#at = count === 0 ? null : Math.min(Math.max(index, 0), count - 1);
  }

  /** Starts selecting from the item the cursor is on. */
  select(): void {
    if (this.#at !== null) this.#anchor = this.#at;
  }

  unselect(): void {
    this.#anchor = null;
  }

  /** Lets go of the items: on none, selecting none. */
  clear(): void {
    this.#at = null;
    this.#anchor = null;
  }

  /** Keeps the cursor and the selection within the `count` items drawn now. */
  fit(count: number): void {
    if (this.#at !== null) this.to(this.#at, count);
    if (this.#anchor !== null) this.#anchor = Math.min(this.#anchor, Math.max(count - 1, 0));
  }
}
