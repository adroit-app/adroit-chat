import { describe, expect, test } from "vitest";
import { applySettings, type SettingsTarget } from "./settings.ts";

function chat(): SettingsTarget {
  return { keymap: null, foldThinking: false, toolWrap: "wrap", fontScale: null };
}

describe("applySettings", () => {
  test("each setting the file holds is set on the Chat", () => {
    const target = chat();
    applySettings(target, {
      keymap: { send: ["Enter"] },
      foldThinking: true,
      toolWrap: "scroll",
      fontScale: 1.2,
    });
    expect(target).toEqual({
      keymap: { send: ["Enter"] },
      foldThinking: true,
      toolWrap: "scroll",
      fontScale: 1.2,
    });
  });

  test("a setting taken out of the file goes back to its default", () => {
    const target = chat();
    applySettings(target, { foldThinking: true, toolWrap: "scroll", fontScale: 1.5 });
    applySettings(target, {});
    expect(target).toEqual(chat());
  });

  test("a value of the wrong kind is the default", () => {
    const target = chat();
    applySettings(target, { keymap: "Enter", foldThinking: "yes", fontScale: "big" });
    expect(target).toEqual(chat());
  });
});
