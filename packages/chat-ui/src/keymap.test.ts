import { describe, expect, test } from "vitest";
import { actionOf, chordLabel, chordOf, defaultKeymap, type KeyLike, keymapOf } from "./keymap.ts";

test("prompt recall uses configurable keys without replacing completion selection", () => {
  expect(actionOf(key("p", { ctrlKey: true }), defaultKeymap(false))).toBe("previousPrompt");
  expect(actionOf(key("n", { ctrlKey: true }), defaultKeymap(false))).toBe("nextPrompt");
});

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

  test("on macOS Cmd+Enter sends as well as Ctrl+Enter", () => {
    expect(actionOf(key("Enter", { metaKey: true }), mac)).toBe("send");
    expect(actionOf(key("Enter", { ctrlKey: true }), mac)).toBe("send");
  });

  test("Cmd+Enter does not send elsewhere", () => {
    expect(actionOf(key("Enter", { metaKey: true }), other)).toBeNull();
  });

  test("Ctrl+Shift+Enter sends now, and Cmd+Shift+Enter on macOS", () => {
    expect(actionOf(key("Enter", { ctrlKey: true, shiftKey: true }), other)).toBe("steer");
    expect(actionOf(key("Enter", { metaKey: true, shiftKey: true }), mac)).toBe("steer");
  });

  test("Ctrl+C stops, on macOS too", () => {
    expect(actionOf(key("c", { ctrlKey: true }), other)).toBe("stop");
    expect(actionOf(key("c", { ctrlKey: true }), mac)).toBe("stop");
  });

  test("Escape stops nothing, being habit for closing and leaving", () => {
    expect(actionOf(key("Escape"), other)).toBeNull();
  });

  test("a host can bind Escape to stop again", () => {
    expect(actionOf(key("Escape"), keymapOf({ stop: ["Escape"] }, false))).toBe("stop");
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
    expect(actionOf(key("c", { ctrlKey: true }), map)).toBe("stop");
  });

  test("reads modifiers in any order and case, with Cmd for Meta", () => {
    const map = keymapOf({ steer: ["shift+cmd+enter"] }, true);
    expect(actionOf(key("Enter", { metaKey: true, shiftKey: true }), map)).toBe("steer");
  });

  test("Mod is Cmd on macOS and Ctrl elsewhere", () => {
    expect(actionOf(key("s", { metaKey: true }), keymapOf({ send: ["Mod+S"] }, true))).toBe("send");
    expect(actionOf(key("s", { ctrlKey: true }), keymapOf({ send: ["Mod+S"] }, false))).toBe(
      "send",
    );
  });
});

describe("chordLabel", () => {
  test("spells every key out as a word, never a symbol", () => {
    expect(chordLabel("Meta+Shift+Enter", true)).toBe("Cmd+Shift+Enter");
    expect(chordLabel("Ctrl+Enter", true)).toBe("Ctrl+Enter");
    expect(chordLabel("Alt+Enter", true)).toBe("Alt+Enter");
    expect(chordLabel("Ctrl+Shift+Enter", false)).toBe("Ctrl+Shift+Enter");
  });

  test("writes modifiers in one order whatever order they were bound in", () => {
    expect(chordLabel("shift+cmd+alt+ctrl+k", true)).toBe("Ctrl+Cmd+Alt+Shift+K");
  });

  test("Meta is Cmd on macOS and Meta elsewhere", () => {
    expect(chordLabel("Meta+Enter", false)).toBe("Meta+Enter");
  });

  test("Escape is Esc", () => {
    expect(chordLabel("Escape", false)).toBe("Esc");
  });
});

describe("chordOf", () => {
  test("writes a pressed key as the chord the keymap reads back", () => {
    const pressed = key("Enter", { metaKey: true, shiftKey: true });
    const chord = chordOf(pressed);
    expect(chord).toBe("Meta+Shift+Enter");
    expect(actionOf(pressed, keymapOf({ steer: [chord ?? ""] }, true))).toBe("steer");
  });

  test("writes a letter in lower case, whatever Shift made of it", () => {
    expect(chordOf(key("C", { ctrlKey: true, shiftKey: true }))).toBe("Ctrl+Shift+c");
  });

  test("a modifier pressed alone is no chord yet", () => {
    expect(chordOf(key("Shift", { shiftKey: true }))).toBeNull();
    expect(chordOf(key("Meta", { metaKey: true }))).toBeNull();
  });

  test("the plus key is written so that it reads back", () => {
    const pressed = key("+", { ctrlKey: true });
    expect(chordOf(pressed)).toBe("Ctrl++");
    expect(actionOf(pressed, keymapOf({ send: ["Ctrl++"] }, false))).toBe("send");
  });
});
