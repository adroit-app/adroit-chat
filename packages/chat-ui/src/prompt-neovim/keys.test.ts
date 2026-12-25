import { describe, expect, test } from "vitest";
import { keyNotation, typedKeys } from "./keys.ts";

const press = (
  key: string,
  mods: Partial<Record<"ctrl" | "alt" | "meta" | "shift", boolean>> = {},
) => ({
  key,
  ctrlKey: mods.ctrl ?? false,
  altKey: mods.alt ?? false,
  metaKey: mods.meta ?? false,
  shiftKey: mods.shift ?? false,
});

describe("the keys Neovim is typed", () => {
  test.each([
    [press("Enter"), "<CR>"],
    [press("Escape"), "<Esc>"],
    [press("Backspace"), "<BS>"],
    [press("Delete"), "<Del>"],
    [press("Tab"), "<Tab>"],
    [press("Tab", { shift: true }), "<S-Tab>"],
    [press("ArrowUp"), "<Up>"],
    [press("Enter", { ctrl: true }), "<C-CR>"],
    [press("Enter", { meta: true }), "<D-CR>"],
    [press("w", { ctrl: true }), "<C-w>"],
    [press("W", { ctrl: true, shift: true }), "<C-S-w>"],
    [press("x", { alt: true }), "<M-x>"],
    [press(" ", { ctrl: true }), "<C-Space>"],
    [press("<", { ctrl: true }), "<C-lt>"],
    [press("F5"), "<F5>"],
  ])("a press of %o is %s", (event, notation) => {
    expect(keyNotation(event)).toBe(notation);
  });

  test("leaves a plain character, a space and a < to what is typed as text", () => {
    expect(keyNotation(press("a"))).toBeUndefined();
    expect(keyNotation(press("A", { shift: true }))).toBeUndefined();
    expect(keyNotation(press(" "))).toBeUndefined();
    expect(keyNotation(press("<", { shift: true }))).toBeUndefined();
  });

  test("leaves a modifier pressed alone to the key it goes with", () => {
    expect(keyNotation(press("Control", { ctrl: true }))).toBeUndefined();
    expect(keyNotation(press("Shift", { shift: true }))).toBeUndefined();
  });

  test.each([
    press("=", { meta: true }),
    press("+", { meta: true, shift: true }),
    press("-", { meta: true }),
    press("0", { meta: true }),
    press("q", { meta: true }),
    press("v", { meta: true }),
    press("V", { meta: true, shift: true }),
    press("<", { meta: true, shift: true }),
    press("f", { meta: true, ctrl: true }),
    press("h", { meta: true, alt: true }),
    press(" ", { meta: true, ctrl: true }),
  ])("leaves the character of %o, pressed with Command, to the host", (event) => {
    expect(keyNotation(event)).toBeUndefined();
  });

  test("sends the paste key of a terminal, with no Command", () => {
    expect(keyNotation(press("v", { ctrl: true }))).toBe("<C-v>");
  });

  test("types text as itself, a < included", () => {
    expect(typedKeys("a<b>日本")).toBe("a<lt>b>日本");
  });
});
