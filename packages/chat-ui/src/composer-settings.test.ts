import type { SessionConfigOption } from "@adroit-app/chat-core";
import { describe, expect, test } from "vitest";
import { composerSettings } from "./composer-settings.ts";

const select = (
  configId: string,
  category: string,
  name: string,
  values: string[],
): SessionConfigOption => ({
  type: "select",
  configId,
  name,
  category,
  currentValue: values[0] ?? "",
  options: values.map((value) => ({ value, name: value })),
});

const shown = (settings: ReturnType<typeof composerSettings>) =>
  settings.map((s) => `${s.category}=${s.value}${s.option ? "" : " (fixed)"}`);

describe("the settings the composer shows", () => {
  test("are the agent's options, each a pick", () => {
    const options = [
      select("model", "model", "Model", ["opus", "sonnet"]),
      select("mode", "mode", "Mode", ["default", "plan"]),
    ];
    expect(shown(composerSettings(options, {}))).toEqual(["mode=default", "model=opus"]);
  });

  test("hold what the host started the agent with, read only, where the agent offers none", () => {
    expect(shown(composerSettings([], { model: "gpt-5.5" }))).toEqual(["model=gpt-5.5 (fixed)"]);
  });

  test("put the started-with settings in the order of the picks", () => {
    const options = [select("effort", "thought_level", "Effort", ["high", "low"])];
    expect(shown(composerSettings(options, { model: "opus", mode: "default" }))).toEqual([
      "mode=default (fixed)",
      "model=opus (fixed)",
      "thought_level=high",
    ]);
  });

  test("let the agent's option stand over what the host started it with", () => {
    const options = [select("model", "model", "Model", ["sonnet", "opus"])];
    expect(shown(composerSettings(options, { model: "opus" }))).toEqual(["model=sonnet"]);
  });

  test("are none when neither the agent nor the host names any", () => {
    expect(composerSettings([], {})).toEqual([]);
  });
});
