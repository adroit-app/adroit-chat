import { describe, expect, test } from "vitest";
import { foldedAmount } from "./prompt-fold.ts";

describe("foldedAmount", () => {
  test("counts the lines a folded prompt holds", () => {
    expect(foldedAmount("one\ntwo\nthree", 0)).toBe("3 lines");
  });

  test("says a single line in the singular", () => {
    expect(foldedAmount("only this", 0)).toBe("1 line");
  });

  test("leaves out the blank lines at its ends", () => {
    expect(foldedAmount("\n\nfirst\nsecond\n\n", 0)).toBe("2 lines");
  });

  test("names the images it holds after its lines", () => {
    expect(foldedAmount("look at these", 3)).toBe("1 line · 3 images");
    expect(foldedAmount("and this", 1)).toBe("1 line · 1 image");
  });

  test("says only the images when it holds no text", () => {
    expect(foldedAmount("", 2)).toBe("2 images");
  });
});
