import { describe, expect, test } from "vitest";
import { centredScroll, stepped, tileRow } from "./gallery.ts";

describe("tileRow", () => {
  test.each([0, 1, 4, 5])("shows all of %i images whole", (count) => {
    expect(tileRow(count)).toEqual({ shown: count, more: 0 });
  });

  test("from six on, shows four and lets the fifth tile stand for the rest", () => {
    expect(tileRow(6)).toEqual({ shown: 4, more: 2 });
    expect(tileRow(20)).toEqual({ shown: 4, more: 16 });
  });

  test("never takes more tiles than it is given", () => {
    expect(tileRow(3, 2)).toEqual({ shown: 1, more: 2 });
    expect(tileRow(2, 2)).toEqual({ shown: 2, more: 0 });
  });
});

describe("stepped", () => {
  test("moves to the next or the previous image", () => {
    expect(stepped(1, 1, 5)).toBe(2);
    expect(stepped(1, -1, 5)).toBe(0);
  });

  test("stops at the first and the last image", () => {
    expect(stepped(0, -1, 5)).toBe(0);
    expect(stepped(4, 1, 5)).toBe(4);
  });
});

describe("centredScroll", () => {
  test("scrolls a strip so the item sits in its middle", () => {
    expect(centredScroll({ left: 500, width: 40 }, { width: 200, scrollWidth: 1000 })).toBe(420);
  });

  test("goes no further than the strip's ends", () => {
    expect(centredScroll({ left: 10, width: 40 }, { width: 200, scrollWidth: 1000 })).toBe(0);
    expect(centredScroll({ left: 960, width: 40 }, { width: 200, scrollWidth: 1000 })).toBe(800);
  });
});
