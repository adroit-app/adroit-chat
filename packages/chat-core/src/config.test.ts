import { describe, expect, test } from "vitest";
import type { SessionConfigOption } from "./acp.ts";
import { sessionSettings } from "./config.ts";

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

describe("sessionSettings", () => {
  test("names the current model, effort and mode as the agent named them, in that order", () => {
    expect(sessionSettings([mode, effort, model])).toEqual([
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
    expect(sessionSettings([effort], { model: "opus", mode: "plan" })).toEqual([
      { category: "model", label: "Model", value: "opus" },
      { category: "thought_level", label: "Effort", value: "High" },
      { category: "mode", label: "Mode", value: "plan" },
    ]);
  });

  test("what the agent reports stands over what the host started it with", () => {
    expect(sessionSettings([model], { model: "sonnet", mode: null })).toEqual([
      { category: "model", label: "Model", value: "Opus 5.5" },
    ]);
  });
});
