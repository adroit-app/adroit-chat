import { type CompletionProvider, IMAGE_MAX_DIMENSION } from "@adroit-app/chat-core";
import { listen } from "@tauri-apps/api/event";
import type { HiddenFiles } from "@adroit-app/chat-core/host";

/** The event a host sends the page the user's settings by, whenever they change. */
export const SETTINGS_EVENT = "adroit-chat:settings";

/** What of the Chat the user's settings set. */
export interface SettingsTarget {
  keymap: object | null;
  foldThinking: boolean;
  toolWrap: "wrap" | "scroll";
  fontScale: number | null;
  theme: "light" | "dark" | undefined;
  markdown: object;
  linkifyPaths: boolean;
  completionProviders: CompletionProvider[];
  imageMaxDimension: number;
  imageBaseUrl?: string | null;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

/**
 * Sets the Chat as `settings` (the host's settings) say: every
 * setting, so one taken out of the file goes back to its default. `paths`
 * gives the `@` completion, offering hidden files as the settings say,
 * unless they turn it off. Where `imageBaseUrl` serves local images,
 * they show unless the settings say otherwise.
 */
export function applySettings(
  chat: SettingsTarget,
  settings: Record<string, unknown>,
  {
    paths,
    imageBaseUrl,
  }: { paths?: (hidden: HiddenFiles) => CompletionProvider; imageBaseUrl?: string } = {},
): void {
  const {
    keymap,
    foldThinking,
    toolWrap,
    fontScale,
    theme,
    markdown,
    linkifyPaths,
    completion,
    images,
  } = settings;
  chat.keymap = isObject(keymap) ? keymap : null;
  chat.foldThinking = foldThinking === true;
  chat.toolWrap = toolWrap === "scroll" ? "scroll" : "wrap";
  chat.fontScale = typeof fontScale === "number" && fontScale > 0 ? fontScale : null;
  chat.theme = theme === "light" || theme === "dark" ? theme : undefined;
  const policy = isObject(markdown) ? markdown : {};
  chat.markdown = imageBaseUrl ? { localImages: "defer", ...policy } : policy;
  if (imageBaseUrl) chat.imageBaseUrl = imageBaseUrl;
  chat.linkifyPaths = linkifyPaths !== false;
  const completing = isObject(completion) ? completion : {};
  const hidden: HiddenFiles = completing.hiddenFiles === "always" ? "always" : "typed";
  chat.completionProviders = paths && completing.paths !== false ? [paths(hidden)] : [];
  const max = isObject(images) ? images.maxDimension : undefined;
  chat.imageMaxDimension = typeof max === "number" && max > 0 ? max : IMAGE_MAX_DIMENSION;
}

/** Calls `onChange` with the settings each time the host sends them; resolves with a way to stop. */
export function listenSettings(
  onChange: (settings: Record<string, unknown>) => void,
): Promise<() => void> {
  return listen<Record<string, unknown>>(SETTINGS_EVENT, (event) => onChange(event.payload ?? {}));
}
