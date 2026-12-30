/** How a stretch of a line is drawn. */
export interface NeovimStyle {
  fg?: string;
  bg?: string;
  sp?: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  undercurl?: boolean;
  strikethrough?: boolean;
  reverse?: boolean;
}

export interface NeovimLine {
  text: string;
  /**
   * The text of each cell, as Neovim filled them: the second cell of a
   * character two cells wide is empty.
   */
  cells: string[];
  /** Columns `from` up to `to`, counted in cells, drawn in `style`. */
  runs?: Array<{ from: number; to: number; style: NeovimStyle }>;
}

export type NeovimMode = "normal" | "insert" | "visual" | "replace" | "cmdline" | "operator";

/** What Neovim shows now, as a `draw` notice tells it. */
export interface NeovimFrame {
  lines: NeovimLine[];
  /** The cell the cursor is in, the column counted in cells. */
  cursor: { line: number; column: number } | null;
  mode: NeovimMode;
  popup: {
    items: Array<{ word: string; kind: string; menu: string }>;
    /** `-1` when none is. */
    selected: number;
    line: number;
    column: number;
  } | null;
  cmdline: { text: string; cursor: number } | null;
  message: string | null;
}

/** A stretch of a line drawn alike, on as many cells as Neovim gave it. */
export interface Segment {
  text: string;
  cells: number;
  /** A character two cells wide. */
  wide?: boolean;
  style?: NeovimStyle;
  cursor?: boolean;
}

/** A character a monospace font may lack, which a fallback font draws in a width of its own. */
const UNSURE = /[^\x20-\x7e]/u;

/**
 * `line` in the segments it is drawn in: each in the style of the run its
 * first cell is in, the character in the cell `cursor` marked, and a cursor
 * past the text on a blank cell of its own. A wide character, one a font may
 * lack, and the cursor's are each a segment apart, so each can be held to
 * the cells Neovim gave it.
 */
export function segments(line: NeovimLine, cursor?: number): Segment[] {
  const out: Segment[] = [];
  const styleAt = (cell: number) =>
    line.runs?.find((run) => run.from <= cell && cell < run.to)?.style;
  let lastApart = true;
  let cell = 0;
  while (cell < line.cells.length) {
    // An empty cell without a wide character before it is left blank.
    const text = line.cells[cell] || " ";
    const wide = line.cells[cell + 1] === "";
    const width = wide ? 2 : 1;
    const style = styleAt(cell);
    const here = cursor !== undefined && cell <= cursor && cursor < cell + width;
    const apart = wide || here || UNSURE.test(text);
    const last = out.at(-1);
    if (last && !apart && !lastApart && last.style === style) {
      last.text += text;
      last.cells += 1;
    } else {
      out.push({
        text,
        cells: width,
        ...(wide && { wide: true }),
        ...(style && { style }),
        ...(here && { cursor: true }),
      });
    }
    lastApart = apart;
    cell += width;
  }
  if (cursor !== undefined && cursor >= cell) {
    if (cursor > cell) out.push({ text: " ".repeat(cursor - cell), cells: cursor - cell });
    out.push({ text: " ", cells: 1, cursor: true });
  }
  return out;
}

/** A name in the text, with the characters beside it, empty at the text's ends. */
export interface WrittenName {
  name: string;
  before: string;
  after: string;
}

/** Whether `drawn`, beside a name on the screen, may be `written`: at the screen's edge anything may. */
function mayBe(written: string, drawn: string): boolean {
  return drawn === "" || drawn === written || (written.trim() === "" && drawn.trim() === "");
}

/**
 * Which of `names` is written in `line` on the cell `column`, counted in
 * cells. The same letters within another word are not it. One that wraps
 * onto another line of the screen is not found.
 */
export function nameAt<Name extends WrittenName>(
  line: NeovimLine,
  column: number,
  names: Iterable<Name>,
): Name | undefined {
  if (column < 0 || column >= line.cells.length) return undefined;
  // Cells a wide character's second one leaves empty stand on the character before.
  const upTo = (cell: number) => line.cells.slice(0, cell).join("").length;
  const at = line.cells[column] === "" ? upTo(column) - 1 : upTo(column);
  const text = line.cells.join("");
  for (const written of names) {
    const { name, before, after } = written;
    for (let from = text.indexOf(name); from !== -1; from = text.indexOf(name, from + 1)) {
      const to = from + name.length;
      const same = mayBe(before, text.charAt(from - 1)) && mayBe(after, text.charAt(to));
      if (same && from <= at && at < to) return written;
    }
  }
  return undefined;
}

/** The command line's `text` with the character at `cursor`, counted in characters, marked. */
export function typed(text: string, cursor: number): Array<{ text: string; cursor?: boolean }> {
  const chars = [...text];
  return [
    { text: chars.slice(0, cursor).join("") },
    { text: chars[cursor] ?? " ", cursor: true },
    { text: chars.slice(cursor + 1).join("") },
  ].filter((part) => part.text !== "");
}

/**
 * The characters East Asian Width calls wide or full-width, emoji shown as
 * emoji, and pictographs outside the basic plane: those Neovim puts on two cells.
 */
const WIDE =
  /^(?:[\u{1100}-\u{115f}\u{2e80}-\u{303e}\u{3041}-\u{33ff}\u{3400}-\u{4dbf}\u{4e00}-\u{9fff}\u{a000}-\u{a4cf}\u{ac00}-\u{d7a3}\u{f900}-\u{faff}\u{fe30}-\u{fe4f}\u{ff00}-\u{ff60}\u{ffe0}-\u{ffe6}\u{20000}-\u{2fffd}\u{30000}-\u{3fffd}]|\p{Emoji_Presentation}|(?=[\u{1f000}-\u{1faff}])\p{Extended_Pictographic}|\p{Extended_Pictographic}\u{fe0f})/u;

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/**
 * What an input method composes, a character as a reader sees it to a
 * segment, combining marks and all, on the cells Neovim will put it on
 * once it is committed.
 */
export function composed(text: string): Segment[] {
  return [...graphemes.segment(text)].map(({ segment }) =>
    WIDE.test(segment) ? { text: segment, cells: 2, wide: true } : { text: segment, cells: 1 },
  );
}
