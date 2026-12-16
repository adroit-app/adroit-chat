import { describe, expect, test } from "vitest";
import { type TranscriptAction, TranscriptKeys } from "./transcript-keys.ts";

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

type Press = ReturnType<typeof press>;

/** What the presses come to, one by one, read from a fresh state. */
function read(presses: Press[], selecting = false) {
  const keys = new TranscriptKeys();
  return presses.map((p) => keys.read(p, selecting));
}

describe("a key the transcript takes", () => {
  test.each<[string, Press[], TranscriptAction]>([
    ["j", [press("j")], { type: "move", by: 1 }],
    ["k", [press("k")], { type: "move", by: -1 }],
    ["Down", [press("ArrowDown")], { type: "move", by: 1 }],
    ["Up", [press("ArrowUp")], { type: "move", by: -1 }],
    ["G", [press("G", { shift: true })], { type: "last" }],
    ["End", [press("End")], { type: "last" }],
    ["Home", [press("Home")], { type: "first" }],
    ["Ctrl-d", [press("d", { ctrl: true })], { type: "scroll", amount: "half", direction: 1 }],
    ["Ctrl-u", [press("u", { ctrl: true })], { type: "scroll", amount: "half", direction: -1 }],
    ["Ctrl-f", [press("f", { ctrl: true })], { type: "scroll", amount: "page", direction: 1 }],
    ["Ctrl-b", [press("b", { ctrl: true })], { type: "scroll", amount: "page", direction: -1 }],
    ["PageDown", [press("PageDown")], { type: "scroll", amount: "page", direction: 1 }],
    ["PageUp", [press("PageUp")], { type: "scroll", amount: "page", direction: -1 }],
    ["Ctrl-e", [press("e", { ctrl: true })], { type: "scroll", amount: "line", direction: 1 }],
    ["Ctrl-y", [press("y", { ctrl: true })], { type: "scroll", amount: "line", direction: -1 }],
    ["/", [press("/")], { type: "search", direction: 1 }],
    ["?", [press("?", { shift: true })], { type: "search", direction: -1 }],
    ["n", [press("n")], { type: "next", direction: 1 }],
    ["N", [press("N", { shift: true })], { type: "next", direction: -1 }],
    ["Enter", [press("Enter")], { type: "open" }],
    ["l", [press("l")], { type: "open" }],
    ["h", [press("h")], { type: "fold" }],
    ["V", [press("V", { shift: true })], { type: "select" }],
    ["i", [press("i")], { type: "input" }],
    ["a", [press("a")], { type: "input" }],
    ["o", [press("o")], { type: "input" }],
    ["I", [press("I", { shift: true })], { type: "input" }],
    ["A", [press("A", { shift: true })], { type: "input" }],
    ["q", [press("q")], { type: "leave" }],
    ["Escape", [press("Escape")], { type: "leave" }],
  ])("%s", (_, presses, action) => {
    expect(read(presses).at(-1)).toEqual(action);
  });

  test.each<[string, string, TranscriptAction]>([
    ["gg", "g", { type: "first" }],
    ["zz", "z", { type: "place", at: "center" }],
    ["zt", "t", { type: "place", at: "top" }],
    ["zb", "b", { type: "place", at: "bottom" }],
    ["za", "a", { type: "toggle" }],
    ["zo", "o", { type: "open" }],
    ["zc", "c", { type: "fold" }],
    ["zR", "R", { type: "openAll" }],
    ["zM", "M", { type: "foldAll" }],
    ["yy", "y", { type: "yank" }],
  ])("%s, its first key waiting for the second", (keys, second, action) => {
    const first = keys[0] as string;
    expect(read([press(first), press(second)])).toEqual(["pending", action]);
  });

  test("[[ and ]] go between the user's prompts", () => {
    expect(read([press("["), press("[")])).toEqual(["pending", { type: "prompt", direction: -1 }]);
    expect(read([press("]"), press("]")])).toEqual(["pending", { type: "prompt", direction: 1 }]);
  });

  test("y alone copies what is selected", () => {
    expect(read([press("y")], true)).toEqual([{ type: "yank" }]);
  });
});

describe("a key the transcript leaves alone", () => {
  test.each<[string, Press]>([
    ["a chord the host binds", press("q", { ctrl: true })],
    ["a Command chord", press("c", { meta: true })],
    ["an Option chord", press("j", { alt: true })],
    ["Space, which scrolls as on any page", press(" ")],
    ["Tab, which moves the focus", press("Tab")],
    ["a key it gives no meaning", press("x")],
    ["a digit, an ask's", press("1")],
  ])("%s", (_, key) => {
    expect(read([key])).toEqual([null]);
  });

  test("a second key that ends nothing is dropped with the first", () => {
    const keys = new TranscriptKeys();
    expect(keys.read(press("g"), false)).toBe("pending");
    expect(keys.read(press("x"), false)).toBeNull();
    expect(keys.read(press("j"), false)).toEqual({ type: "move", by: 1 });
  });

  test("a chord after a first key is the host's, and the first key is dropped", () => {
    const keys = new TranscriptKeys();
    keys.read(press("z"), false);
    expect(keys.read(press("q", { ctrl: true }), false)).toBeNull();
    expect(keys.pending).toBe(false);
  });

  // A modifier's own keydown carries its flag, as the browser sends it.
  test.each([
    press("Shift", { shift: true }),
    press("Control", { ctrl: true }),
    press("Alt", { alt: true }),
    press("Meta", { meta: true }),
    press("CapsLock"),
  ])("$key pressed alone is left alone, and a first key still waits", (modifier) => {
    expect(read([press("z"), modifier, press("R", { shift: true })])).toEqual([
      "pending",
      null,
      { type: "openAll" },
    ]);
  });
});
