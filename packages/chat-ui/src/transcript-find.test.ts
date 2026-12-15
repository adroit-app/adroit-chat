import { describe, expect, test } from "vitest";
import { findIn } from "./transcript-find.ts";

describe("finding text across the pieces it is drawn in", () => {
  test("a match within one piece starts and ends in it", () => {
    expect(findIn(["a cache here"], "cache")).toEqual([{ from: [0, 2], to: [0, 7] }]);
  });

  test("a match across pieces, as bold text splits it, ends in the later piece", () => {
    expect(findIn(["hello", " world"], "hello world")).toEqual([{ from: [0, 0], to: [1, 6] }]);
  });

  test("every match is found, none overlapping, in order", () => {
    expect(findIn(["aaa", "a"], "aa")).toEqual([
      { from: [0, 0], to: [0, 2] },
      { from: [0, 2], to: [1, 1] },
    ]);
  });

  test("a query in lower case finds any case", () => {
    expect(findIn(["Module", "module"], "module")).toHaveLength(2);
  });

  test("a capital in the query makes it mind case", () => {
    expect(findIn(["Module", "module"], "Module")).toEqual([{ from: [0, 0], to: [0, 6] }]);
  });

  test("a character whose lower case is longer (İ) keeps the rest of the text caseless", () => {
    expect(findIn(["İ CACHE"], "cache")).toEqual([{ from: [0, 2], to: [0, 7] }]);
  });

  test("an empty query finds nothing", () => {
    expect(findIn(["text"], "")).toEqual([]);
  });

  test("empty pieces are passed over", () => {
    expect(findIn(["ab", "", "c"], "bc")).toEqual([{ from: [0, 1], to: [2, 1] }]);
  });
});
