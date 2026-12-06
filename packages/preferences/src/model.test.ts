import { describe, expect, test } from "vitest";
import { problemsAt, SECTIONS, settingAt, withSetting } from "./model.ts";

describe("withSetting", () => {
  test("writes a value at its path, beside what the file holds", () => {
    const settings = { foldThinking: true };
    expect(withSetting(settings, ["markdown", "math"], true, false)).toEqual({
      foldThinking: true,
      markdown: { math: true },
    });
    // The settings it was given are left as they were.
    expect(settings).toEqual({ foldThinking: true });
  });

  test("a value that is the default is taken out, and the object it leaves empty", () => {
    const settings = { markdown: { math: true }, theme: "dark" };
    expect(withSetting(settings, ["markdown", "math"], false, false)).toEqual({ theme: "dark" });
    expect(withSetting(settings, ["theme"], undefined, "system")).toEqual({
      markdown: { math: true },
    });
  });

  test("keys the window does not know are kept as they are written", () => {
    const settings = { $schema: "x", later: { a: 1 } };
    expect(withSetting(settings, ["toolWrap"], "scroll", "wrap")).toEqual({
      $schema: "x",
      later: { a: 1 },
      toolWrap: "scroll",
    });
  });

  test("a list is compared by what it holds", () => {
    const settings = { keymap: { send: ["Enter"] } };
    expect(withSetting(settings, ["keymap", "send"], ["Enter"], ["Enter"])).toEqual({});
  });
});

describe("settingAt", () => {
  test("reads a value at its path, or nothing where there is none", () => {
    const settings = { claude: { model: "opus" } };
    expect(settingAt(settings, ["claude", "model"])).toBe("opus");
    expect(settingAt(settings, ["claude", "permissionMode"])).toBeUndefined();
    expect(settingAt(settings, ["markdown", "math"])).toBeUndefined();
  });
});

describe("problemsAt", () => {
  test("finds the problems in a setting and anything inside it", () => {
    const problems = [
      { path: "/keymap/send/0", message: "not a string" },
      { path: "/theme", message: "not one of" },
    ];
    expect(problemsAt(problems, ["keymap", "send"])).toEqual([problems[0]]);
    expect(problemsAt(problems, ["keymap", "stop"])).toEqual([]);
    expect(problemsAt(problems, ["themes"])).toEqual([]);
  });
});

describe("the sections", () => {
  test("every setting appears once", () => {
    const paths = SECTIONS.flatMap((s) => s.fields.map((f) => f.path.join(".")));
    expect(new Set(paths).size).toBe(paths.length);
  });

  test("offer every agent the window runs as the default agent", () => {
    const field = SECTIONS.flatMap((s) => s.fields).find(
      (f) => f.path.join(".") === "defaultAgent",
    );
    const values = field?.kind === "choice" ? field.options.map((o) => o.value) : [];
    expect(values).toEqual(["", "claude", "codex", "gemini", "opencode", "goose", "qwen", "pi"]);
  });

  test("cover what the settings file holds", () => {
    const paths = new Set(SECTIONS.flatMap((s) => s.fields.map((f) => f.path.join("."))));
    for (const path of [
      "theme",
      "fontScale",
      "defaultAgent",
      "keymap.send",
      "keymap.newline",
      "keymap.steer",
      "keymap.stop",
      "foldThinking",
      "toolWrap",
      "linkifyPaths",
      "completion.paths",
      "completion.hiddenFiles",
      "markdown.rawHtml",
      "markdown.remoteImages",
      "markdown.localImages",
      "markdown.highlight",
      "markdown.math",
      "markdown.mermaid",
      "markdown.svg",
      "markdown.htmlEmbed",
      "claude.model",
      "claude.permissionMode",
      "codex.model",
      "images.maxDimension",
    ]) {
      expect(paths, path).toContain(path);
    }
  });
});
