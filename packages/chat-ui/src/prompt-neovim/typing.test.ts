import { describe, expect, test } from "vitest";
import { Typing, type TypingKey } from "./typing.ts";

/** A field and a Neovim that records what it was sent, driven event by event. */
function typing() {
  const field = { value: "" };
  const sent: string[] = [];
  const typing = new Typing(field, {
    keys: (keys) => sent.push(keys),
    text: (text) => sent.push(text),
  });
  return { field, sent, typing };
}

const key = (key: string, more: Partial<TypingKey> = {}): TypingKey => ({
  key,
  keyCode: key === "Enter" ? 13 : key.length === 1 ? key.toUpperCase().charCodeAt(0) : 0,
  isComposing: false,
  ctrlKey: false,
  altKey: false,
  metaKey: false,
  shiftKey: false,
  timeStamp: 0,
  ...more,
});

/** Composes "あ" from "a" as Chrome tells it, up to the key that confirms it. */
function composeInChrome(t: ReturnType<typeof typing>): void {
  t.typing.keydown(key("Process", { keyCode: 229 }));
  t.typing.compositionstart();
  t.typing.beforeinput({ inputType: "insertCompositionText", data: "あ", isComposing: true });
  t.field.value = "あ";
  t.typing.input(true);
  t.typing.keyup();
}

/** Composes "あ" from "a" as WebKit tells it, up to the key that confirms it. */
function composeInWebKit(t: ReturnType<typeof typing>): void {
  t.typing.keydown(key("a", { keyCode: 229 }));
  t.typing.compositionstart();
  t.typing.beforeinput({ inputType: "insertCompositionText", data: "あ", isComposing: true });
  t.field.value = "あ";
  t.typing.input(true);
  t.typing.keyup();
}

describe("a composition", () => {
  test("in Chrome, the Enter that confirms it is not sent, and the text is sent once", () => {
    const t = typing();
    composeInChrome(t);
    expect(t.typing.keydown(key("Enter", { keyCode: 229, isComposing: true }))).toBe(false);
    t.typing.beforeinput({ inputType: "insertCompositionText", data: "あ", isComposing: true });
    t.typing.input(true);
    t.typing.compositionend(0);
    t.typing.keyup();
    expect(t.sent).toEqual(["あ"]);
    expect(t.field.value).toBe("");
  });

  test("in WebKit, the Enter that comes after it ended is not sent", () => {
    const t = typing();
    composeInWebKit(t);
    t.typing.beforeinput({ inputType: "insertFromComposition", data: "あ", isComposing: false });
    t.typing.input(false);
    t.typing.compositionend(0);
    expect(t.typing.keydown(key("Enter", { keyCode: 229 }))).toBe(false);
    t.typing.keyup();
    expect(t.sent).toEqual(["あ"]);
  });

  test("in WebKit, the Enter after it ended is not sent even when it tells its own key code", () => {
    const t = typing();
    composeInWebKit(t);
    t.typing.input(false);
    t.typing.compositionend(0);
    // Taken, so the field puts no line break of its own in either.
    expect(t.typing.keydown(key("Enter"))).toBe(true);
    t.typing.keyup();
    expect(t.sent).toEqual(["あ"]);
  });

  test("an Enter pressed after the confirming one is released is sent", () => {
    const t = typing();
    composeInWebKit(t);
    t.typing.input(false);
    t.typing.compositionend(0);
    t.typing.keydown(key("Enter"));
    t.typing.keyup();
    expect(t.typing.keydown(key("Enter"))).toBe(true);
    expect(t.sent).toEqual(["あ", "<CR>"]);
  });

  test("an Enter pressed well after it ended without a key, as the mouse ends it, is sent", () => {
    const t = typing();
    composeInChrome(t);
    t.typing.compositionend(0);
    expect(t.typing.keydown(key("Enter", { timeStamp: 1000 }))).toBe(true);
    expect(t.sent).toEqual(["あ", "<CR>"]);
  });

  test("an Enter pressed after focus came back is sent, when it ended without a key", () => {
    const t = typing();
    composeInChrome(t);
    t.typing.compositionend(0);
    t.typing.focus();
    expect(t.typing.keydown(key("Enter"))).toBe(true);
    expect(t.sent).toEqual(["あ", "<CR>"]);
  });

  test("a key with the key code input methods give is not sent", () => {
    const t = typing();
    expect(t.typing.keydown(key("Backspace", { keyCode: 229 }))).toBe(false);
    expect(t.sent).toEqual([]);
  });

  test("no key pressed while it is open is sent", () => {
    const t = typing();
    composeInChrome(t);
    for (const name of ["Backspace", "Escape", "ArrowDown", "Tab"]) {
      expect(t.typing.keydown(key(name, { isComposing: true }))).toBe(false);
    }
    expect(t.sent).toEqual([]);
  });

  test("the text that replaced it is sent, not what it held before", () => {
    const t = typing();
    composeInChrome(t);
    t.typing.keydown(key(" ", { keyCode: 229, isComposing: true }));
    t.field.value = "亜";
    t.typing.input(true);
    t.typing.compositionend(0);
    expect(t.sent).toEqual(["亜"]);
  });
});

describe("without a composition", () => {
  test.each(["historyUndo", "historyRedo"])(
    "text the field's own history brings back is dropped, not sent again: %s",
    (inputType) => {
      const t = typing();
      composeInWebKit(t);
      t.typing.input(false, "insertFromComposition");
      t.typing.compositionend(0);
      t.field.value = "あ";
      t.typing.input(false, inputType);
      expect(t.field.value).toBe("");
      t.typing.input(false, "insertText");
      expect(t.sent).toEqual(["あ"]);
    },
  );

  test("Enter is sent as <CR>", () => {
    const t = typing();
    expect(t.typing.keydown(key("Enter"))).toBe(true);
    expect(t.sent).toEqual(["<CR>"]);
  });

  test("typed text is sent as it is typed, as text", () => {
    const t = typing();
    t.typing.keydown(key("a"));
    expect(t.typing.beforeinput({ inputType: "insertText", data: "a<", isComposing: false })).toBe(
      true,
    );
    expect(t.sent).toEqual(["a<"]);
  });

  test("a key the Chat acted on is not sent", () => {
    const t = typing();
    expect(t.typing.keydown(key("Enter", { defaultPrevented: true }))).toBe(false);
    expect(t.sent).toEqual([]);
  });
});
