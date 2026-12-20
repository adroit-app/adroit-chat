// The adroit-chat window's page: the Chat, connected to the session the
// Rust side runs, through the `adroit-chat` Tauri plugin.
import { type ContentBlock, textOf } from "@adroit-app/chat-core";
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
  pluginTransport,
  promptEditor,
  tauriChat,
  terminalSignIn,
} from "@adroit-app/chat-tauri";
import "@adroit-app/chat-ui";
import type { HostCommand } from "@adroit-app/chat-ui";
import "./head.ts";
import "@adroit-app/session-start";
import type { SessionList, SessionPicked } from "@adroit-app/session-start";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { promptWriter } from "./prompt-writer.ts";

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
      void sendFirstPrompt(chat);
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
  if (info.agentId) {
    const agent = info.agentId;
    chat.hostCommands = [
      { type: "command", name: "resume", description: "Continue another session in this folder" },
    ];
    chat.addEventListener("host-command", (event) => {
      const { name } = (event as CustomEvent<HostCommand>).detail;
      if (name === "resume") resumeIn(chat, { agent, label: info.label ?? agent, cwd: info.cwd });
    });
  }
  chat.connection = connection;
  document.body.append(head, chat);
  await chat.updateComplete;
  chat.focusInput();
  // Until the user signs in there is no session to send it to; signing in sends it.
  if (!info.signInRequired) await sendFirstPrompt(chat);
}

type ChatElement = HTMLElementTagNameMap["adroit-chat"];

/**
 * Sends the prompt the session was started with, once, as the start form's
 * composer made it. An agent that takes no images leaves a prompt with some
 * unsent: its text is written in the composer, which says why.
 */
async function sendFirstPrompt(chat: ChatElement): Promise<void> {
  const prompt = await invoke<ContentBlock[] | null>("first_prompt").catch(() => null);
  if (!prompt) return;
  const images = prompt.flatMap((block) => (block.type === "image" ? [block as ImageBlock] : []));
  if (images.length > 0 && !chat.imagesAllowed) {
    chat.draft = textOf(prompt);
    await chat.attach(
      images.map(
        ({ data, mimeType }) =>
          new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], { type: mimeType }),
      ),
    );
    return;
  }
  chat.controller?.send(prompt);
}

type ImageBlock = Extract<ContentBlock, { type: "image" }>;

/**
 * The window is switching to a session picked: one at a time, as a second
 * start would race the first for the window, even from a picker opened again.
 */
let switching = false;

/**
 * Lists the sessions the agent has in the folder, over the Chat, and
 * continues the one picked in this window, in place of the session it
 * shows; one another window holds is shown there instead.
 */
function resumeIn(chat: ChatElement, session: { agent: string; label: string; cwd: string }): void {
  if (document.querySelector("adroit-session-picker")) return;
  const picker = document.createElement("adroit-session-picker");
  picker.agent = session.label;
  picker.folder = session.cwd;
  picker.theme = chat.theme;
  picker.canShow = true;
  picker.listSessions = () =>
    invoke<SessionList>("list_sessions", { agent: session.agent, cwd: session.cwd });
  const close = () => {
    picker.remove();
    chat.focusInput();
  };
  picker.addEventListener("close", close);
  picker.addEventListener("pick", (event) => {
    if (switching) return;
    const { id, action } = (event as CustomEvent<SessionPicked>).detail;
    if (action === "show") {
      void invoke("show_session", { agent: session.agent, session: id });
      close();
      return;
    }
    picker.problem = null;
    const choice = {
      agent: session.agent,
      cwd: session.cwd,
      resume: id,
      fork: action === "fork",
      prompt: null,
    };
    switching = true;
    // Started, the window loads the Chat's page again, for the session picked.
    invoke("start_session", { choice }).catch((problem: unknown) => {
      switching = false;
      picker.problem = problem;
    });
  });
  document.body.append(picker);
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
