import { listen } from "@tauri-apps/api/event";

/** The event a host sends the page the user's settings by, whenever they change. */
export const SETTINGS_EVENT = "adroit-chat:settings";

/** What of the Chat the user's settings set. */
export interface SettingsTarget {
  keymap: object | null;
  foldThinking: boolean;
  toolWrap: "wrap" | "scroll";
  fontScale: number | null;
}

/**
 * Sets the Chat as `settings` (the host's `settings.json`) say: every
 * setting, so one taken out of the file goes back to its default.
 */
export function applySettings(chat: SettingsTarget, settings: Record<string, unknown>): void {
  const { keymap, foldThinking, toolWrap, fontScale } = settings;
  chat.keymap = keymap && typeof keymap === "object" && !Array.isArray(keymap) ? keymap : null;
  chat.foldThinking = foldThinking === true;
  chat.toolWrap = toolWrap === "scroll" ? "scroll" : "wrap";
  chat.fontScale = typeof fontScale === "number" && fontScale > 0 ? fontScale : null;
}

/** Calls `onChange` with the settings each time the host sends them; resolves with a way to stop. */
export function listenSettings(
  onChange: (settings: Record<string, unknown>) => void,
): Promise<() => void> {
  return listen<Record<string, unknown>>(SETTINGS_EVENT, (event) => onChange(event.payload ?? {}));
}
