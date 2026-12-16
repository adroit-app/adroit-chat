/** Where a match starts or ends: the piece it is in, and the offset in that piece. */
export type Place = [piece: number, offset: number];

export interface Found {
  from: Place;
  /** Just past the match's last character. */
  to: Place;
}

/**
 * Finds `query` in text drawn as `pieces`, as a reader sees it run on:
 * a match may start in one piece and end in a later one. A query in lower
 * case finds any case; a capital in it makes it mind case.
 */
export function findIn(pieces: readonly string[], query: string): Found[] {
  if (query === "") return [];
  const whole = pieces.join("");
  const text = query === query.toLowerCase() ? lowered(whole) : whole;
  const starts: number[] = [];
  let at = 0;
  for (const piece of pieces) {
    starts.push(at);
    at += piece.length;
  }
  const place = (offset: number, end: boolean): Place => {
    // An end at a piece's boundary stays in the piece before it; a start goes to the one after.
    let piece = 0;
    for (let i = 0; i < pieces.length; i++) {
      const start = starts[i] ?? 0;
      const length = pieces[i]?.length ?? 0;
      if (length === 0) continue;
      if (end ? offset <= start + length : offset < start + length) {
        piece = i;
        break;
      }
    }
    return [piece, offset - (starts[piece] ?? 0)];
  };
  const found: Found[] = [];
  for (let i = text.indexOf(query); i >= 0; i = text.indexOf(query, i + query.length)) {
    found.push({ from: place(i, false), to: place(i + query.length, true) });
  }
  return found;
}

/**
 * `text` in lower case, every character kept to its length: one whose
 * lower case is longer (İ) stays as it is, so offsets still point into `text`.
 */
function lowered(text: string): string {
  let out = "";
  for (const char of text) {
    const lower = char.toLowerCase();
    out += lower.length === char.length ? lower : char;
  }
  return out;
}
