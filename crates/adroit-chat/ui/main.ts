// The adroit-chat window's page: the Chat, connected to the session the
// Rust side runs, through the `adroit-chat` Tauri plugin.
import { pathProvider, systemOpener, tauriChat, terminalSignIn } from "@adroit-app/chat-tauri";
import "@adroit-app/chat-ui";
import type { Keymap } from "@adroit-app/chat-ui";

async function main(): Promise<void> {
  const chat = document.createElement("adroit-chat");
  // ACP v2 with acp-adapter; an agent that speaks only v1 through fromV1.
  const { connection, info } = await tauriChat(undefined, {
    // Signing in opened the session the Chat waited for.
    onReopen: (next) => {
      chat.connection = next;
    },
  });
  console.info("adroit-chat: ACP", info.protocol ?? 1, info.acp ?? "");
  chat.cwd = info.cwd;
  chat.terminalSignIn = terminalSignIn();
  chat.completionProviders = [pathProvider()];
  // What the user clicks opens with the system: files in their app, links in the browser.
  const opener = systemOpener();
  chat.openLocationEnabled = true;
  chat.addEventListener("open-location", (event) => {
    const { absolutePath } = (event as CustomEvent<{ absolutePath?: string }>).detail;
    if (absolutePath) void opener.openFile(absolutePath);
  });
  chat.addEventListener("open-link", (event) => {
    void opener.openLink((event as CustomEvent<{ url: string }>).detail.url);
  });
  const keymap = info.settings?.keymap;
  if (keymap && typeof keymap === "object") chat.keymap = keymap as Partial<Keymap>;
  if (info.settings?.foldThinking === true) chat.foldThinking = true;
  if (info.settings?.toolWrap === "scroll") chat.toolWrap = "scroll";
  chat.connection = connection;
  document.body.append(chat);
  await chat.updateComplete;
  chat.focusInput();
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
