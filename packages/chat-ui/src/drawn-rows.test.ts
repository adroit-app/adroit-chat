import { describe, expect, test } from "vitest";
import { DRAWN_ROWS, DrawnRows } from "./drawn-rows.ts";

const rows = (n: number) => Array.from({ length: n }, (_, i) => i);

describe("DrawnRows", () => {
  test("draws a short conversation whole", () => {
    const drawn = new DrawnRows();
    expect(drawn.slice(rows(3))).toEqual([0, 1, 2]);
    expect(drawn.hidden(3)).toBe(0);
  });

  test("draws only the end of a long one", () => {
    const drawn = new DrawnRows();
    const all = rows(DRAWN_ROWS * 3);
    expect(drawn.slice(all)).toEqual(all.slice(-DRAWN_ROWS));
    expect(drawn.hidden(all.length)).toBe(DRAWN_ROWS * 2);
  });

  test("draws earlier rows a batch at a time, until none are left", () => {
    const drawn = new DrawnRows();
    const total = DRAWN_ROWS * 2 + 5;
    expect(drawn.earlier(total)).toBe(true);
    expect(drawn.hidden(total)).toBe(5);
    expect(drawn.earlier(total)).toBe(true);
    expect(drawn.hidden(total)).toBe(0);
    expect(drawn.earlier(total)).toBe(false);
  });

  test("keeps drawing the same rows as more come at the end", () => {
    const drawn = new DrawnRows();
    drawn.earlier(DRAWN_ROWS * 3);
    // The rows read back stay drawn: the window is counted from the end, and grows with it.
    expect(drawn.hidden(DRAWN_ROWS * 3 + 1)).toBe(DRAWN_ROWS);
  });

  test("holds the first row drawn once the view leaves the end, before any earlier row is asked for", () => {
    const drawn = new DrawnRows();
    drawn.hold(DRAWN_ROWS * 2);
    expect(drawn.hidden(DRAWN_ROWS * 2 + 3)).toBe(DRAWN_ROWS);
    // Held already: a later hold does not move the first row drawn.
    drawn.hold(DRAWN_ROWS * 2 + 3);
    expect(drawn.hidden(DRAWN_ROWS * 2 + 3)).toBe(DRAWN_ROWS);
    expect(drawn.letGo()).toBe(true);
  });

  test("widens the end drawn, for good, while it does not fill the view", () => {
    const drawn = new DrawnRows();
    const total = DRAWN_ROWS * 2 + 5;
    expect(drawn.widen(total)).toBe(true);
    expect(drawn.hidden(total)).toBe(5);
    drawn.letGo();
    expect(drawn.hidden(total)).toBe(5);
    expect(drawn.widen(total)).toBe(true);
    expect(drawn.widen(total)).toBe(false);
  });

  test("draws them all when asked", () => {
    const drawn = new DrawnRows();
    drawn.all();
    expect(drawn.hidden(DRAWN_ROWS * 10)).toBe(0);
  });

  test("lets go of the rows drawn for reading back, telling whether there were any", () => {
    const drawn = new DrawnRows();
    expect(drawn.letGo()).toBe(false);
    drawn.earlier(DRAWN_ROWS * 3);
    expect(drawn.letGo()).toBe(true);
    expect(drawn.hidden(DRAWN_ROWS * 3)).toBe(DRAWN_ROWS * 2);
    drawn.all();
    expect(drawn.letGo()).toBe(true);
    expect(drawn.hidden(DRAWN_ROWS * 3)).toBe(DRAWN_ROWS * 2);
  });
});
