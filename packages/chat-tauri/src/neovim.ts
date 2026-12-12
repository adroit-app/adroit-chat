import type { NeovimLink, NeovimNotice } from "@adroit-app/chat-ui/prompt-neovim";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";

/** The event the plugin relays this window's Neovim notices by. */
export const NEOVIM_EVENT = "adroit-chat:neovim";

/** How the link reaches the plugin: its commands, and the notices it sends this window. */
export interface NeovimTransport {
  invoke(command: string, args: Record<string, unknown>): Promise<unknown>;
  subscribe(handler: (notice: NeovimNotice) => void): Promise<() => void>;
}

/** The `adroit-chat` plugin's `neovim` command and this window's notices. */
export function pluginNeovimTransport(): NeovimTransport {
  return {
    invoke: (command, args) => invoke(`plugin:adroit-chat|${command}`, args),
    subscribe: (handler) =>
      getCurrentWebviewWindow().listen<NeovimNotice>(NEOVIM_EVENT, (event) =>
        handler(event.payload),
      ),
  };
}

/**
 * The page's link to the Neovim the plugin runs, already hearing its
 * notices, so that none an editor sends as it opens is missed; `stop` stops
 * hearing them.
 */
export async function neovimLink(
  transport: NeovimTransport = pluginNeovimTransport(),
): Promise<NeovimLink & { stop(): void }> {
  const handlers = new Set<(notice: NeovimNotice) => void>();
  const stop = await transport.subscribe((notice) => {
    for (const handler of [...handlers]) handler(notice);
  });
  return {
    ask: (request) => transport.invoke("neovim", { request }),
    listen(handler) {
      // A wrapper of its own, so the same handler listening twice is stopped once each.
      const listening = (notice: NeovimNotice) => handler(notice);
      handlers.add(listening);
      return () => handlers.delete(listening);
    },
    stop,
  };
}

/** The input the settings write the prompt in: the Chat's own unless they name Neovim. */
export function promptEditor(settings: Record<string, unknown>): "builtin" | "neovim" {
  const prompt = settings.prompt;
  return prompt !== null &&
    typeof prompt === "object" &&
    (prompt as Record<string, unknown>).editor === "neovim"
    ? "neovim"
    : "builtin";
}
