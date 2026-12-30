/** Something a text names that the host can open, in UTF-16 code units of the text. */
export interface FoundReference {
  readonly from: number;
  readonly to: number;
  /** What it leads to, told beside the pointer. */
  readonly title?: string;
}

/**
 * What the host knows by a name written in text, such as another session by
 * its code. The Chat links what `find` finds and asks to `open` what the user
 * clicks. Another object given in its place has every text looked through again.
 */
export interface TextReferences {
  /** The references in `text`, in order. Asked at every key and every word a reply streams in. */
  find(text: string): readonly FoundReference[];
  /** Opens the one clicked, by its name as written. */
  open(reference: string): void;
}

export interface ReferenceOptions {
  /** The part of the text to look in; what is around it only tells whether a name is cut off there. */
  from?: number;
  to?: number;
  /** More text may follow, so a name at the end may be unfinished. */
  growing?: boolean;
}

/** The references `known` finds in `text`, none overlapping another. */
export function referencesIn(
  text: string,
  known: Pick<TextReferences, "find">,
  { from = 0, to = text.length, growing = false }: ReferenceOptions = {},
): FoundReference[] {
  let free = from;
  return known.find(text).filter((found) => {
    const whole = found.from >= free && found.from < found.to && found.to <= to;
    if (!whole || (growing && found.to === text.length)) return false;
    free = found.to;
    return true;
  });
}
