import { describe, expect, test } from "vitest";
import { TranscriptCursor } from "./transcript-cursor.ts";

describe("the transcript's cursor", () => {
  test("is on nothing until it is moved", () => {
    const cursor = new TranscriptCursor();
    expect(cursor.at).toBeNull();
  });

  test("first moved, it lands on the item the view starts at, or the last one", () => {
    const cursor = new TranscriptCursor();
    cursor.move(1, { count: 5, inView: 2 });
    expect(cursor.at).toBe(2);
    const fresh = new TranscriptCursor();
    fresh.move(-1, { count: 5, inView: null });
    expect(fresh.at).toBe(4);
  });

  test("moves item by item and stops at either end", () => {
    const cursor = new TranscriptCursor();
    cursor.to(0, 3);
    cursor.move(-1, { count: 3, inView: 0 });
    expect(cursor.at).toBe(0);
    cursor.move(1, { count: 3, inView: 0 });
    cursor.move(1, { count: 3, inView: 0 });
    cursor.move(1, { count: 3, inView: 0 });
    expect(cursor.at).toBe(2);
  });

  test("goes to an item, kept within the items there are", () => {
    const cursor = new TranscriptCursor();
    cursor.to(9, 3);
    expect(cursor.at).toBe(2);
    cursor.to(0, 0);
    expect(cursor.at).toBeNull();
  });

  test("selects from where it was to where it moves, either way", () => {
    const cursor = new TranscriptCursor();
    cursor.to(2, 6);
    cursor.select();
    cursor.move(1, { count: 6, inView: 0 });
    cursor.move(1, { count: 6, inView: 0 });
    expect(cursor.selected).toEqual({ from: 2, to: 4 });
    cursor.to(0, 6);
    expect(cursor.selected).toEqual({ from: 0, to: 2 });
  });

  test("without a selection selects only the item it is on", () => {
    const cursor = new TranscriptCursor();
    cursor.to(3, 6);
    expect(cursor.selected).toEqual({ from: 3, to: 3 });
    expect(cursor.selecting).toBe(false);
  });

  test("a selection ends, the cursor staying where it is", () => {
    const cursor = new TranscriptCursor();
    cursor.to(1, 6);
    cursor.select();
    cursor.to(3, 6);
    cursor.unselect();
    expect(cursor.selecting).toBe(false);
    expect(cursor.at).toBe(3);
  });

  test("let go, it is on nothing and selects nothing", () => {
    const cursor = new TranscriptCursor();
    cursor.to(1, 6);
    cursor.select();
    cursor.clear();
    expect(cursor.at).toBeNull();
    expect(cursor.selecting).toBe(false);
    expect(cursor.selected).toBeNull();
  });

  test("items taken away keep it on the last that is left", () => {
    const cursor = new TranscriptCursor();
    cursor.to(5, 6);
    cursor.fit(3);
    expect(cursor.at).toBe(2);
  });
});
