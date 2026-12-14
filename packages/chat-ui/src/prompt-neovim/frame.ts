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

/** The command line's `text` with the character at `cursor`, counted in characters, marked. */
export function typed(text: string, cursor: number): Array<{ text: string; cursor?: boolean }> {
  const chars = [...text];
  return [
    { text: chars.slice(0, cursor).join("") },
    { text: chars[cursor] ?? " ", cursor: true },
    { text: chars.slice(cursor + 1).join("") },
  ].filter((part) => part.text !== "");
}
