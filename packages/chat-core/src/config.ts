import type { SessionConfigOption } from "./acp.ts";

/** One of the session's settings: what it is, and its value now. */
export interface SessionSetting {
  category: string;
  label: string;
  value: string;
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
 * names them in its config options. Where the agent reports none, what the
 * host started it with stands in.
 */
export function sessionSettings(
  options: readonly SessionConfigOption[],
  startedWith: StartedWith = {},
): SessionSetting[] {
  const settings: SessionSetting[] = [];
  for (const [category, hostLabel, host] of SHOWN) {
    const reported = reportedIn(options, category);
    if (reported.length > 0) settings.push(...reported);
    else if (host && startedWith[host]) {
      settings.push({ category, label: hostLabel, value: startedWith[host] });
    }
  }
  return settings;
}

function reportedIn(options: readonly SessionConfigOption[], category: string): SessionSetting[] {
  const settings: SessionSetting[] = [];
  for (const option of options) {
    if (option.category !== category || option.type !== "select") continue;
    const select = option as Extract<SessionConfigOption, { type: "select" }>;
    const choices = select.options.flatMap((o) => ("options" in o ? o.options : [o]));
    const current = choices.find((c) => c.value === select.currentValue);
    if (current) settings.push({ category, label: select.name, value: current.name });
  }
  return settings;
}
