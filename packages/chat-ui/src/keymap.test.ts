import { describe, expect, test } from "vitest";
import { actionOf, chordLabel, defaultKeymap, type KeyLike, keymapOf } from "./keymap.ts";

const key = (k: string, mods: Partial<KeyLike> = {}): KeyLike => ({
  key: k,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  altKey: false,
  ...mods,
});

describe("the default keymap", () => {
  const other = defaultKeymap(false);
  const mac = defaultKeymap(true);

  test("Enter and Shift+Enter insert a new line", () => {
    expect(actionOf(key("Enter"), other)).toBe("newline");
    expect(actionOf(key("Enter", { shiftKey: true }), other)).toBe("newline");
  });

  test("Ctrl+Enter sends", () => {
    expect(actionOf(key("Enter", { ctrlKey: true }), other)).toBe("send");
  });

  test("on macOS ⌘+Enter sends as well as Ctrl+Enter", () => {
    expect(actionOf(key("Enter", { metaKey: true }), mac)).toBe("send");
    expect(actionOf(key("Enter", { ctrlKey: true }), mac)).toBe("send");
  });

  test("⌘+Enter does not send elsewhere", () => {
    expect(actionOf(key("Enter", { metaKey: true }), other)).toBeNull();
  });

  test("Ctrl+Shift+Enter sends now, and ⌘+Shift+Enter on macOS", () => {
    expect(actionOf(key("Enter", { ctrlKey: true, shiftKey: true }), other)).toBe("steer");
    expect(actionOf(key("Enter", { metaKey: true, shiftKey: true }), mac)).toBe("steer");
  });

  test("Escape stops", () => {
    expect(actionOf(key("Escape"), other)).toBe("stop");
  });

  test("other keys do nothing of the Chat's", () => {
    expect(actionOf(key("a"), other)).toBeNull();
    expect(actionOf(key("Enter", { altKey: true }), other)).toBeNull();
  });
});

describe("a host's keymap", () => {
  test("replaces the actions it names and keeps the rest", () => {
    const map = keymapOf({ send: ["Enter"], newline: ["Shift+Enter"] }, false);
    expect(actionOf(key("Enter"), map)).toBe("send");
    expect(actionOf(key("Enter", { shiftKey: true }), map)).toBe("newline");
    expect(actionOf(key("Enter", { ctrlKey: true }), map)).toBeNull();
    expect(actionOf(key("Escape"), map)).toBe("stop");
  });

  test("reads modifiers in any order and case, with Cmd for Meta", () => {
    const map = keymapOf({ steer: ["shift+cmd+enter"] }, true);
    expect(actionOf(key("Enter", { metaKey: true, shiftKey: true }), map)).toBe("steer");
  });

  test("Mod is ⌘ on macOS and Ctrl elsewhere", () => {
    expect(actionOf(key("s", { metaKey: true }), keymapOf({ send: ["Mod+S"] }, true))).toBe("send");
    expect(actionOf(key("s", { ctrlKey: true }), keymapOf({ send: ["Mod+S"] }, false))).toBe(
      "send",
    );
  });
});

describe("chordLabel", () => {
  test("is written with symbols on macOS", () => {
    expect(chordLabel("Meta+Shift+Enter", true)).toBe("⇧⌘Enter");
    expect(chordLabel("Ctrl+Enter", true)).toBe("⌃Enter");
  });

  test("is written out elsewhere", () => {
    expect(chordLabel("Ctrl+Shift+Enter", false)).toBe("Ctrl+Shift+Enter");
    expect(chordLabel("Escape", false)).toBe("Esc");
  });
});
