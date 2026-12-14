// The start screen a window opens on: the agents set up in agents.toml, what
// the command line or the window it was opened from chose, and the session
// started in this window when the user sends the first prompt or picks one
// to continue.
import { IMAGE_MAX_DIMENSION } from "@adroit-app/chat-core";
import { imagePicker } from "@adroit-app/chat-core/host";
import { pluginTransport } from "@adroit-app/chat-tauri";
import "@adroit-app/session-start";
import type { FolderChoice, SessionList, StartAgent, StartChoice } from "@adroit-app/session-start";
import { invoke } from "@tauri-apps/api/core";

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
  const page = document.createElement("adroit-session-start");
  page.style.height = "100%";
  const [defaults, agents, recent, loaded] = await Promise.all([
    invoke<Defaults>("start_defaults"),
    invoke<StartAgent[]>("start_agents").catch(() => []),
    invoke<FolderChoice[]>("recent_folders").catch(() => []),
    invoke<{ file: { theme?: unknown; images?: { maxDimension?: unknown } } }>(
      "preferences_load",
    ).catch(() => null),
  ]);
  const theme = loaded?.file.theme;
  page.theme = theme === "light" || theme === "dark" ? theme : undefined;
  const max = loaded?.file.images?.maxDimension;
  page.imageMaxDimension = typeof max === "number" && max > 0 ? max : IMAGE_MAX_DIMENSION;
  page.pickImages = imagePicker(pluginTransport());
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
  page.addEventListener("start", (event) => {
    const choice = (event as CustomEvent<StartChoice>).detail;
    page.starting = true;
    page.problem = null;
    // Started, the window leaves this page for the Chat's.
    invoke("start_session", { choice }).catch((problem: unknown) => {
      page.starting = false;
      page.problem = problem;
    });
  });
  document.body.append(page);
}

void main();
