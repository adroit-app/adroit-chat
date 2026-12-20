import { neovimLink } from "@adroit-app/chat-tauri";
import type { AdroitChat } from "@adroit-app/chat-ui";
import { type NeovimPrompt, neovimPrompt } from "@adroit-app/chat-ui/prompt-neovim";

/**
 * Writes the prompt in the input the settings name: Neovim, which the plugin
 * runs, or the Chat's own. The Chat goes back to its own when Neovim cannot
 * start or ends on its own.
 */
export function promptWriter(chat: AdroitChat): (editor: "builtin" | "neovim") => Promise<void> {
  const dark = matchMedia("(prefers-color-scheme: dark)");
  const background = () => chat.theme ?? (dark.matches ? "dark" : "light");
  let neovim: NeovimPrompt | null = null;
  let wanted: "builtin" | "neovim" = "builtin";
  let opening: Promise<void> | null = null;
  const link = neovimLink();
  link.catch(() => undefined);
  dark.addEventListener("change", () => neovim?.background(background()));
  chat.addEventListener("prompt-input-closed", () => {
    neovim = null;
  });
  const settle = async (): Promise<void> => {
    if (wanted === "neovim" && !neovim) {
      try {
        const input = await neovimPrompt(await link, { background: background() });
        if (wanted !== "neovim") {
          await input.close();
          return;
        }
        neovim = input;
        chat.promptInput = input;
      } catch (error) {
        console.warn("adroit-chat: Neovim did not start; the prompt stays in the Chat", error);
      }
    } else if (wanted === "builtin" && neovim) {
      const closing = neovim;
      neovim = null;
      chat.promptInput = null;
      await closing.close().catch(() => undefined);
    }
  };
  return (editor) => {
    // Settings are sent whole on every change; only a change of input is acted on, so
    // Neovim the user quit is not started again by an unrelated setting.
    if (editor === wanted) {
      neovim?.background(background());
      return opening ?? Promise.resolve();
    }
    wanted = editor;
    opening = (opening ?? Promise.resolve()).then(settle);
    return opening;
  };
}
