// The start screen a window opens on: the agents set up in agents.toml, what
// the command line or the window it was opened from chose, and the session
// started in this window when the user sends the first prompt or picks one
// to continue.
import type { CompletionProvider, SessionConfigOption } from "@adroit-app/chat-core";
import { type HiddenFiles, imagePicker, pathProvider } from "@adroit-app/chat-core/host";
import {
  applySettings,
  listenSettings,
  pluginTransport,
  promptEditor,
} from "@adroit-app/chat-tauri";
import {
  type FolderChoice,
  KnownOptions,
  type SessionList,
  type StartAgent,
} from "@adroit-app/session-start";
import { invoke } from "@tauri-apps/api/core";
import { promptWriter } from "./prompt-writer.ts";

interface Defaults {
  /** The `id` of the agent. */
  agent: string | null;
  /** The folder; none for the scratch folder. */
  cwd: string | null;
  /** A session to continue, as the command line named it. */
  resume: string | null;
  /** Open on the sessions in the folder, to choose one. */
  pick: boolean;
  scratch: string | null;
  home: string | null;
  /** Why what the window was opened for did not start. */
  problem: string | null;
}

async function main(): Promise<void> {
  const host = pluginTransport();
  const page = document.createElement("adroit-session-start");
  page.style.height = "100%";
  const [defaults, agents, recent, loaded] = await Promise.all([
    invoke<Defaults>("start_defaults"),
    invoke<StartAgent[]>("start_agents").catch(() => []),
    invoke<FolderChoice[]>("recent_folders").catch(() => []),
    invoke<{ file: Record<string, unknown> }>("preferences_load").catch(() => null),
  ]);
  const writeIn = promptWriter(page.chat);
  // The folder is still being chosen: each completion asks in the one chosen by then.
  const paths = (hidden: HiddenFiles): CompletionProvider => ({
    trigger: "@",
    complete: (query, context) =>
      page.folder ? pathProvider(host, { root: page.folder, hidden }).complete(query, context) : [],
  });
  const apply = (settings: Record<string, unknown>) => {
    applySettings(page.chat, settings, { paths });
    page.theme = page.chat.theme;
    // The form shows the key that sends.
    page.requestUpdate();
    void writeIn(promptEditor(settings));
  };
  apply(loaded?.file ?? {});
  await listenSettings(apply);
  page.chat.pickImages = imagePicker(host);
  page.agents = agents;
  if (defaults.problem) page.problem = defaults.problem;
  // start_defaults already falls back to the latest session's agent, then defaultAgent.
  page.defaults = {
    agent: defaults.agent,
    cwd: defaults.cwd,
    resume: defaults.resume,
    pick: defaults.pick,
  };
  page.home = defaults.home;
  page.scratch = defaults.scratch;
  page.recentFolders = recent;
  page.completeFolder = (typed) => invoke<string[]>("complete_folder", { typed });
  page.pickFolder = (from) => invoke<string | null>("pick_folder", { from: from || null });
  page.showSession = (agent, session) => void invoke("show_session", { agent, session });
  page.listSessions = (agent, cwd) => invoke<SessionList>("list_sessions", { agent, cwd });
  page.knownOptions = new KnownOptions(localStorage);
  page.readOptions = (agent, cwd, resume, picked) =>
    invoke<SessionConfigOption[] | null>("session_options", { agent, cwd, resume, picked });
  // Started, the window leaves this page for the Chat's.
  page.startSession = (choice) => invoke("start_session", { choice });
  document.body.append(page);
}

void main();
