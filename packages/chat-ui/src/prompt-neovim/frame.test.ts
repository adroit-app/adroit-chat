import { describe, expect, test } from "vitest";
import { composed, type NeovimLine, nameAt, type Segment, segments, typed } from "./frame.ts";

/** A line as the host tells it, from the cells Neovim filled. */
function line(cells: string[], runs?: NeovimLine["runs"]): NeovimLine {
  return { text: cells.join(""), cells, ...(runs && { runs }) };
}

const cellsOf = (drawn: Segment[]) => drawn.reduce((sum, segment) => sum + segment.cells, 0);

describe("a name on the screen Neovim draws", () => {
  const written = line(["続", "", "#", "k", "2", " ", "#", "k", "2", "x"]);
  const name = (text: string, before = "", after = "") => ({ name: text, before, after });

  test("is found on each of its cells, counted past wide characters", () => {
    expect(
      [0, 1, 2, 3, 4, 5].map((column) => nameAt(written, column, [name("#k2", "続", " ")])?.name),
    ).toEqual([undefined, undefined, "#k2", "#k2", "#k2", undefined]);
    expect(nameAt(line(["a", "続", "", "b"]), 2, [name("続", "a", "b")])?.name).toBe("続");
  });

  test("is not the same letters within another word", () => {
    expect(nameAt(written, 7, [name("#k2", "続", " ")])).toBeUndefined();
    expect(nameAt(written, 7, [name("#k2", " ", "x")])?.name).toBe("#k2");
  });

  test("may have anything beside it past the screen's edge, and blank cells at the text's end", () => {
    expect(nameAt(line(["#", "k"]), 0, [name("#k", "a", "b")])?.name).toBe("#k");
    expect(nameAt(line(["#", "k", " "]), 0, [name("#k")])?.name).toBe("#k");
  });

  test("is none past the line's end", () => {
    expect(nameAt(written, 10, [name("#k2x")])).toBeUndefined();
    expect(nameAt(written, -1, [name("#k2")])).toBeUndefined();
  });
});

describe("a line Neovim draws", () => {
  test("keeps the columns after a wide character where Neovim has them", () => {
    const bold = { bold: true };
    expect(segments(line(["日", "", "a", "b"], [{ from: 2, to: 3, style: bold }]))).toEqual([
      { text: "日", cells: 2, wide: true },
      { text: "a", cells: 1, style: bold },
      { text: "b", cells: 1 },
    ]);
  });

  test("is drawn in the styles of its runs, counted in cells", () => {
    const bold = { bold: true };
    const cells = ["F", "i", "x", " ", "日", "", "本", "", " ", "n", "o", "w"];
    expect(segments(line(cells, [{ from: 4, to: 8, style: bold }]))).toEqual([
      { text: "Fix ", cells: 4 },
      { text: "日", cells: 2, wide: true, style: bold },
      { text: "本", cells: 2, wide: true, style: bold },
      { text: " now", cells: 4 },
    ]);
  });

  test("takes a character as wide as Neovim tells, whatever its code point", () => {
    expect(segments(line(["😀", "", "x"]))).toEqual([
      { text: "😀", cells: 2, wide: true },
      { text: "x", cells: 1 },
    ]);
    expect(segments(line(["é", "x"]), 1)).toEqual([
      { text: "é", cells: 1 },
      { text: "x", cells: 1, cursor: true },
    ]);
  });

  test("marks the wide character the cursor is on, both its cells", () => {
    expect(segments(line(["日", "", "本", "", "x"]), 2)).toEqual([
      { text: "日", cells: 2, wide: true },
      { text: "本", cells: 2, wide: true, cursor: true },
      { text: "x", cells: 1 },
    ]);
  });

  test("puts the cursor after a wide character on the cell after it", () => {
    expect(segments(line(["日", ""]), 2)).toEqual([
      { text: "日", cells: 2, wide: true },
      { text: " ", cells: 1, cursor: true },
    ]);
  });

  test("adds no cell for a cursor on the text", () => {
    for (const [cells, cursor] of [
      [["a", "b"], 1],
      [["日", "", "x"], 2],
      [["😀", "", "x"], 0],
    ] as const) {
      expect(cellsOf(segments(line([...cells]), cursor))).toBe(cells.length);
    }
  });

  test("reaches a cursor past the text across the blank cells before it", () => {
    expect(segments(line(["a"]), 3)).toEqual([
      { text: "a", cells: 1 },
      { text: "  ", cells: 2 },
      { text: " ", cells: 1, cursor: true },
    ]);
    expect(segments(line([]), 0)).toEqual([{ text: " ", cells: 1, cursor: true }]);
  });

  test("keeps the style of the run the cursor is in", () => {
    const red = { fg: "#ff0000" };
    expect(segments(line(["a", "b"], [{ from: 0, to: 2, style: red }]), 1)).toEqual([
      { text: "a", cells: 1, style: red },
      { text: "b", cells: 1, style: red, cursor: true },
    ]);
  });
});

describe("the command line Neovim tells", () => {
  test("marks the character the cursor is on, counted in characters", () => {
    expect(typed(":日本w", 2)).toEqual([
      { text: ":日" },
      { text: "本", cursor: true },
      { text: "w" },
    ]);
  });

  test("puts the cursor after the text on a cell of its own", () => {
    expect(typed(":w", 2)).toEqual([{ text: ":w" }, { text: " ", cursor: true }]);
  });
});

describe("what an input method composes", () => {
  test("puts each wide character on two cells, as Neovim will", () => {
    expect(composed("にほんご")).toEqual([
      { text: "に", cells: 2, wide: true },
      { text: "ほ", cells: 2, wide: true },
      { text: "ん", cells: 2, wide: true },
      { text: "ご", cells: 2, wide: true },
    ]);
  });

  test("puts a narrow character on one cell", () => {
    expect(composed("aｱ")).toEqual([
      { text: "a", cells: 1 },
      { text: "ｱ", cells: 1 },
    ]);
  });

  test("puts full-width forms, kanji and hangul on two cells", () => {
    expect(composed("Ａ漢한、").map((s) => s.cells)).toEqual([2, 2, 2, 2]);
  });

  test("keeps a character outside the basic plane whole", () => {
    expect(composed("𠮷")).toEqual([{ text: "𠮷", cells: 2, wide: true }]);
  });

  test("keeps a combining mark on the cells of the character it marks", () => {
    expect(composed("éが")).toEqual([
      { text: "é", cells: 1 },
      { text: "が", cells: 2, wide: true },
    ]);
  });

  test("puts an emoji an input method converts to on two cells", () => {
    expect(composed("🚀👍❤️")).toEqual([
      { text: "🚀", cells: 2, wide: true },
      { text: "👍", cells: 2, wide: true },
      { text: "❤️", cells: 2, wide: true },
    ]);
  });

  test("puts a pictograph outside the basic plane on two cells, and one inside it on one", () => {
    expect(composed("🌡🕶☺").map((s) => s.cells)).toEqual([2, 2, 1]);
  });
});
