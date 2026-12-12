import { describe, expect, test } from "vitest";
import { tileRow } from "./gallery.ts";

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
