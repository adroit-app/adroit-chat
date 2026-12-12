import { describe, expect, test } from "vitest";
import type { SessionConfigOption } from "./acp.ts";
import { type SessionSetting, sessionSettings, settingPicks } from "./config.ts";

const model: SessionConfigOption = {
  type: "select",
  configId: "model",
  name: "Model",
  category: "model",
  currentValue: "opus",
  options: [
    { value: "opus", name: "Opus 5.5" },
    { value: "sonnet", name: "Sonnet 5.5" },
  ],
};

const mode: SessionConfigOption = {
  type: "select",
  configId: "permission",
  name: "Permission mode",
  category: "mode",
  currentValue: "plan",
  options: [
    {
      groupId: "safe",
      name: "Safe",
      options: [
        { value: "default", name: "Ask" },
        { value: "plan", name: "Plan" },
      ],
    },
  ],
};

const effort: SessionConfigOption = {
  type: "select",
  configId: "effort",
  name: "Effort",
  category: "thought_level",
  currentValue: "high",
  options: [{ value: "high", name: "High" }],
};

/** What the header shows of each setting, without the choices behind it. */
const shown = (settings: SessionSetting[]) =>
  settings.map(({ category, label, value }) => ({ category, label, value }));

describe("sessionSettings", () => {
  test("names the current model, effort and mode as the agent named them, in that order", () => {
    expect(shown(sessionSettings([mode, effort, model]))).toEqual([
      { category: "model", label: "Model", value: "Opus 5.5" },
      { category: "thought_level", label: "Effort", value: "High" },
      { category: "mode", label: "Permission mode", value: "Plan" },
    ]);
  });

  test("leaves out options of other categories, booleans, and a current value it does not list", () => {
    const other: SessionConfigOption = { ...model, configId: "x", category: "_custom" };
    const flag: SessionConfigOption = {
      type: "boolean",
      configId: "fast",
      name: "Fast",
      category: "model_config",
      currentValue: true,
    };
    const unlisted: SessionConfigOption = { ...model, currentValue: "gone" };
    expect(sessionSettings([other, flag, unlisted])).toEqual([]);
    expect(sessionSettings([])).toEqual([]);
  });
});

describe("sessionSettings with what the host started the agent with", () => {
  test("fills in the model and mode the agent does not report, in their places", () => {
    expect(shown(sessionSettings([effort], { model: "opus", mode: "plan" }))).toEqual([
      { category: "model", label: "Model", value: "opus" },
      { category: "thought_level", label: "Effort", value: "High" },
      { category: "mode", label: "Mode", value: "plan" },
    ]);
  });

  test("what the agent reports stands over what the host started it with", () => {
    expect(shown(sessionSettings([model], { model: "sonnet", mode: null }))).toEqual([
      { category: "model", label: "Model", value: "Opus 5.5" },
    ]);
  });
});

describe("a setting the agent reports", () => {
  test("carries its option's id, value and every choice, with the group it is listed under", () => {
    const [setting] = sessionSettings([mode]);
    expect(setting?.option).toEqual({
      configId: "permission",
      current: "plan",
      choices: [
        { value: "default", name: "Ask", description: null, group: "Safe" },
        { value: "plan", name: "Plan", description: null, group: "Safe" },
      ],
    });
  });

  test("one the host stands in for has no option to change", () => {
    const [setting] = sessionSettings([], { model: "opus" });
    expect(setting?.option).toBeUndefined();
  });

  test("shows the value a change waits on in place of the agent's", () => {
    const settings = sessionSettings([model, effort], {}, { configId: "model", value: "sonnet" });
    expect(shown(settings)[0]).toEqual({ category: "model", label: "Model", value: "Sonnet 5.5" });
    expect(settings[0]?.option?.current).toBe("sonnet");
    expect(settings[1]?.option?.current).toBe("high");
  });
});

describe("settingPicks", () => {
  test("are the mode, model and effort the agent offers, in that order", () => {
    expect(shown(settingPicks([model, effort, mode]))).toEqual([
      { category: "mode", label: "Permission mode", value: "Plan" },
      { category: "model", label: "Model", value: "Opus 5.5" },
      { category: "thought_level", label: "Effort", value: "High" },
    ]);
  });

  test("leave out a setting the agent does not offer, whatever the host started it with", () => {
    expect(shown(settingPicks([effort]))).toEqual([
      { category: "thought_level", label: "Effort", value: "High" },
    ]);
    expect(settingPicks([])).toEqual([]);
  });

  test("each carries the option a choice changes", () => {
    const [pick] = settingPicks([model]);
    expect(pick?.option.configId).toBe("model");
    expect(pick?.option.choices.map((c) => c.value)).toEqual(["opus", "sonnet"]);
  });

  test("show the value a change waits on in place of the agent's", () => {
    const [pick] = settingPicks([model], { configId: "model", value: "sonnet" });
    expect(pick?.value).toBe("Sonnet 5.5");
    expect(pick?.option.current).toBe("sonnet");
  });
});
