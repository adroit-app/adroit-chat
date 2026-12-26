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

  test("what is drawn faintly in the draft stays within the draft, however long", () => {
    const ghost = chatStyles.cssText.match(/(^|\n)\s*\.ghost \{([^}]*)\}/)?.[2] ?? "";
    expect(ghost).toMatch(/bottom:\s*0;/);
    expect(ghost).toMatch(/overflow:\s*hidden;/);
  });

  test("the scale is one custom property a page can set, 1 when it sets none", () => {
    expect(tokens.cssText).toContain("--px: calc(var(--adroit-chat-font-scale, 1) * 1px)");
  });

  test("an element marked hidden stays hidden whatever its class displays it as", () => {
    expect(chatStyles.cssText).toMatch(/\[hidden\]\s*\{\s*display:\s*none\s*!important;?\s*\}/);
  });

  test("the file menu at a clicked path has a class no other element shares", () => {
    expect(chatStyles.cssText).not.toMatch(/(^|[\s,}])\.pick\s*[{,]/);
  });

  test("the composer's cue that the next move is the user's styles the composer alone", () => {
    expect(chatStyles.cssText).not.toMatch(/(^|[\s,}])\.awaiting\s*[{,\s]/);
  });

  test("a form's label column stops growing and wraps, so a long question leaves its field room", () => {
    const form = chatStyles.cssText.match(/(^|\n)\s*\.form \{([^}]*)\}/)?.[2] ?? "";
    const columns = form.match(/grid-template-columns:\s*([^;]+);/)?.[1] ?? "";
    expect(columns).not.toContain("max-content");
    // fit-content() is not a valid minmax() argument; nested, it voids the declaration.
    expect(columns).toMatch(/^fit-content\(\d+%\)/);
  });

  test("what moves for as long as it is shown moves on the compositor alone", () => {
    const css = chatStyles.cssText;
    const endless = new Set(
      [...css.matchAll(/animation:\s*([\w-]+)[^;]*\binfinite\b/g)].map((m) => m[1]),
    );
    expect(endless.size).toBeGreaterThan(0);
    // Anything else is styled and painted again on the main thread at every frame, while the user types.
    const moved = [...endless].map((name) => {
      const at = css.indexOf(`@keyframes ${name} {`);
      const body = css.slice(css.indexOf("{", at) + 1).match(/^(?:[^{}]*\{[^{}]*\})*/)?.[0] ?? "";
      const properties = [...body.matchAll(/([\w-]+)\s*:/g)].map((m) => m[1] as string);
      expect(properties.length).toBeGreaterThan(0);
      return { name, others: properties.filter((p) => !["transform", "opacity"].includes(p)) };
    });
    expect(moved.filter((m) => m.others.length > 0)).toEqual([]);
  });

  test("Markdown's own base size follows the scale", () => {
    expect(documentTokens.cssText).toMatch(/--font-size-base: calc\(14 \* var\(--px\)\)/);
  });
});
