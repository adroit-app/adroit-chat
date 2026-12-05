import { describe, expect, test } from "vitest";
import { chatStyles, documentTokens, tokens } from "./styles.ts";

/** The lengths written in pixels, other than a hairline and a pill's radius. */
function fixedLengths(css: string): string[] {
  return [...css.matchAll(/(?<![\w.-])-?\d*\.?\d+px\b/g)]
    .map((m) => m[0])
    .filter((length) => length !== "1px" && length !== "999px");
}

describe("the Chat's styles", () => {
  test("every length but hairlines derives from the font scale", () => {
    expect(fixedLengths(chatStyles.cssText)).toEqual([]);
    expect(fixedLengths(documentTokens.cssText)).toEqual([]);
  });

  test("the scale is one custom property a page can set, 1 when it sets none", () => {
    expect(tokens.cssText).toContain("--px: calc(var(--adroit-chat-font-scale, 1) * 1px)");
  });

  test("Markdown's own base size follows the scale", () => {
    expect(documentTokens.cssText).toMatch(/--font-size-base: calc\(14 \* var\(--px\)\)/);
  });
});
