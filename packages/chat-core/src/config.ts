import type { SessionConfigOption } from "./acp.ts";

/** One of the session's settings: what it is, and its value now. */
export interface SessionSetting {
  category: string;
  label: string;
  value: string;
  /** The agent's option it is, which a change sets; none where what the host started it with stands in. */
  option?: SettingOption;
}

/** A setting as the agent's config option offers it. */
export interface SettingOption {
  configId: string;
  /** The value id chosen now: the one a change waits on, else the agent's. */
  current: string;
  choices: SettingChoice[];
}

/** A value a setting can take, and the group the agent lists it under. */
export interface SettingChoice {
  value: string;
  name: string;
  description: string | null;
  group: string | null;
}

/** A change to one of the session's config options, sent and not yet answered. */
export interface ConfigChange {
  configId: string;
  value: string | boolean;
}

/** What the host started the agent with, as far as it knows. */
export interface StartedWith {
  model?: string | null;
  mode?: string | null;
}

/** The categories of setting the Chat shows, in the order it shows them, and their labels when the host names them. */
const SHOWN: Array<[category: string, hostLabel: string, host: keyof StartedWith | null]> = [
  ["model", "Model", "model"],
  ["thought_level", "Effort", null],
  ["mode", "Mode", "mode"],
];

/**
 * The model, effort and mode the session runs with now, named as the agent
 * names them in its config options, with the value a change waits on in
 * place of the agent's. Where the agent reports none, what the host started
 * it with stands in.
 */
export function sessionSettings(
  options: readonly SessionConfigOption[],
  startedWith: StartedWith = {},
  change: ConfigChange | null = null,
): SessionSetting[] {
  const settings: SessionSetting[] = [];
  for (const [category, hostLabel, host] of SHOWN) {
    const reported = reportedIn(options, category, change);
    if (reported.length > 0) settings.push(...reported);
    else if (host && startedWith[host]) {
      settings.push({ category, label: hostLabel, value: startedWith[host] });
    }
  }
  return settings;
}

/** A setting the agent offers to change: one of the session's settings, with the option behind it. */
export type SettingPick = SessionSetting & { option: SettingOption };

/** The categories of setting the composer picks, in the order it shows them. */
const PICKED = ["mode", "model", "thought_level"];

/**
 * The mode, model and effort the agent offers as config options, each with
 * the value a change waits on in place of the agent's; none the agent does
 * not offer, since only its own options can be changed.
 */
export function settingPicks(
  options: readonly SessionConfigOption[],
  change: ConfigChange | null = null,
): SettingPick[] {
  return PICKED.flatMap((category) =>
    reportedIn(options, category, change).filter((s): s is SettingPick => s.option !== undefined),
  );
}

function reportedIn(
  options: readonly SessionConfigOption[],
  category: string,
  change: ConfigChange | null,
): SessionSetting[] {
  const settings: SessionSetting[] = [];
  for (const option of options) {
    if (option.category !== category || option.type !== "select") continue;
    const select = option as Extract<SessionConfigOption, { type: "select" }>;
    const choices: SettingChoice[] = select.options.flatMap((o) =>
      "options" in o
        ? o.options.map((c) => choiceOf(c, o.name))
        : [choiceOf(o as { value: string; name: string; description?: string | null }, null)],
    );
    const changing = change?.configId === select.configId ? change.value : undefined;
    const currentValue = typeof changing === "string" ? changing : select.currentValue;
    const current = choices.find((c) => c.value === currentValue);
    if (!current) continue;
    settings.push({
      category,
      label: select.name,
      value: current.name,
      option: { configId: select.configId, current: current.value, choices },
    });
  }
  return settings;
}

function choiceOf(
  choice: { value: string; name: string; description?: string | null },
  group: string | null,
): SettingChoice {
  return { value: choice.value, name: choice.name, description: choice.description ?? null, group };
}
