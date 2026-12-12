// The adroit-chat window's page: the Chat, connected to the session the
// Rust side runs, through the `adroit-chat` Tauri plugin.
import {
  fileFinder,
  type HiddenFiles,
  imagePicker,
  imageWindow,
  pathProvider,
  systemImageActions,
  systemOpener,
} from "@adroit-app/chat-core/host";
import {
  applySettings,
  listenSettings,
  neovimLink,
  pluginTransport,
  promptEditor,
  tauriChat,
  terminalSignIn,
} from "@adroit-app/chat-tauri";
import "@adroit-app/chat-ui";
import { type NeovimPrompt, neovimPrompt } from "@adroit-app/chat-ui/prompt-neovim";
import "./head.ts";
import { getCurrentWindow } from "@tauri-apps/api/window";

async function main(): Promise<void> {
  const host = pluginTransport();
  const chat = document.createElement("adroit-chat");
  const head = document.createElement("adroit-chat-head");
  head.chat = chat;
  // ACP v2 with acp-adapter; an agent that speaks only v1 through fromV1.
  const { connection, info } = await tauriChat(undefined, {
    // Signing in opened the session the Chat waited for.
    onReopen: (next) => {
      chat.connection = next;
    },
  });
  console.info("adroit-chat: ACP", info.protocol ?? 1, info.acp ?? "");
  chat.cwd = info.cwd;
  // The header names the agent; the composer shows the model and mode the host started it with.
  if (info.label) head.agent = { name: info.label };
  chat.startedWith = { model: info.model ?? null, mode: info.mode ?? null };
  chat.terminalSignIn = terminalSignIn();
  // What the user clicks opens with the system: files in their app, links in the browser.
  const opener = systemOpener(host);
  chat.openLocationEnabled = true;
  chat.fileFinder = fileFinder(host, { root: info.cwd });
  chat.addEventListener("open-location", (event) => {
    const { absolutePath } = (event as CustomEvent<{ absolutePath?: string }>).detail;
    if (absolutePath) void opener.openFile(absolutePath);
  });
  // Images attach from the system's dialog. One clicked opens over the Chat,
  // and moves to a window of its own from there.
  chat.pickImages = imagePicker(host);
  const openImage = imageWindow(host);
  chat.imageActions = {
    ...(await systemImageActions(host)),
    openInWindow: (image) => openImage({ ...image }),
  };
  // The window is named after the session, then its folder and the agent.
  if (info.label) {
    const folder = info.cwd.split(/[\\/]/).filter(Boolean).pop() ?? info.cwd;
    const agent = info.label;
    chat.addEventListener("title-change", (event) => {
      const { title } = (event as CustomEvent<{ title: string }>).detail;
      void getCurrentWindow().setTitle(`${title} — ${folder} — ${agent}`);
    });
  }
  chat.addEventListener("open-link", (event) => {
    void opener.openLink((event as CustomEvent<{ url: string }>).detail.url);
  });
  const writeIn = promptWriter(chat);
  const paths = (hidden: HiddenFiles) => pathProvider(host, { root: info.cwd, hidden });
  // The plugin serves the images the agent's Markdown names on disk beside the page.
  const imageBaseUrl = new URL("/local-image", location.href).href;
  const apply = (settings: Record<string, unknown>) => {
    applySettings(chat, settings, { paths, imageBaseUrl });
    head.theme = chat.theme;
    head.fontScale = chat.fontScale;
    void writeIn(promptEditor(settings));
  };
  apply(info.settings ?? {});
  // The host sends the settings again whenever they change: from its menu, or its settings window.
  await listenSettings(apply);
  chat.connection = connection;
  document.body.append(head, chat);
  await chat.updateComplete;
  chat.focusInput();
}

type ChatElement = HTMLElementTagNameMap["adroit-chat"];

/**
 * Writes the prompt in the input the settings name: Neovim, which the plugin
 * runs, or the Chat's own. The Chat goes back to its own when Neovim cannot
 * start or ends on its own.
 */
function promptWriter(chat: ChatElement): (editor: "builtin" | "neovim") => Promise<void> {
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

main().catch((error: unknown) => {
  const failed = document.createElement("div");
  failed.className = "failed";
  const message =
    error && typeof error === "object" && "message" in error
      ? String(error.message)
      : String(error);
  failed.textContent = `The agent could not be started: ${message}`;
  document.body.append(failed);
});
