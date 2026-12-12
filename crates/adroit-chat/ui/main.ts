// The adroit-chat window's page: the Chat, connected to the session the
// Rust side runs, through the `adroit-chat` Tauri plugin.
import {
  applySettings,
  fileFinder,
  imagePicker,
  imageWindow,
  listenSettings,
  type HiddenFiles,
  pathProvider,
  pluginTransport,
  systemImageActions,
  systemOpener,
  tauriChat,
  terminalSignIn,
} from "@adroit-app/chat-tauri";
import "@adroit-app/chat-ui";
import "./head.ts";
import { getCurrentWindow } from "@tauri-apps/api/window";

async function main(): Promise<void> {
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
  // The header names the agent, with the model and mode the host started it with.
  if (info.label)
    head.agent = { name: info.label, model: info.model ?? null, mode: info.mode ?? null };
  chat.terminalSignIn = terminalSignIn();
  // What the user clicks opens with the system: files in their app, links in the browser.
  const opener = systemOpener();
  chat.openLocationEnabled = true;
  chat.fileFinder = fileFinder(pluginTransport(), { root: info.cwd });
  chat.addEventListener("open-location", (event) => {
    const { absolutePath } = (event as CustomEvent<{ absolutePath?: string }>).detail;
    if (absolutePath) void opener.openFile(absolutePath);
  });
  // Images attach from the system's dialog. One clicked opens over the Chat,
  // and moves to a window of its own from there.
  chat.pickImages = imagePicker();
  const openImage = imageWindow();
  chat.imageActions = {
    ...(await systemImageActions()),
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
  const paths = (hidden: HiddenFiles) =>
    pathProvider(pluginTransport(), { root: info.cwd, hidden });
  // The plugin serves the images the agent's Markdown names on disk beside the page.
  const imageBaseUrl = new URL("/local-image", location.href).href;
  const apply = (settings: Record<string, unknown>) => {
    applySettings(chat, settings, { paths, imageBaseUrl });
    head.theme = chat.theme;
    head.fontScale = chat.fontScale;
  };
  apply(info.settings ?? {});
  // The host sends the settings again whenever they change: from its menu, or its settings window.
  await listenSettings(apply);
  chat.connection = connection;
  document.body.append(head, chat);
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
