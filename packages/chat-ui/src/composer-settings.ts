import {
  type ConfigChange,
  type SessionConfigOption,
  type SessionSetting,
  type StartedWith,
  sessionSettings,
  settingPicks,
} from "@adroit-app/chat-core";

const ORDER = ["mode", "model", "thought_level"];

/**
 * Every setting the session runs with, in the order of the composer's picks:
 * the agent's options, each with the option a pick changes, and where the
 * agent offers none, what the host started it with, read only.
 */
export function composerSettings(
  options: readonly SessionConfigOption[],
  startedWith: StartedWith,
  change: ConfigChange | null = null,
): SessionSetting[] {
  const picks = settingPicks(options, change);
  const fixed = sessionSettings(options, startedWith, change).filter((s) => !s.option);
  const rank = (s: SessionSetting) => ORDER.indexOf(s.category);
  return [...picks, ...fixed].sort((a, b) => rank(a) - rank(b));
}
