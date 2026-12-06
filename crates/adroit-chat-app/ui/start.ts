// The start form a window opens on: the agents set up in agents.toml, what
// the command line or the window it was opened from chose, and the session
// started in this window when the user presses Start.
import "@adroit-app/session-start";
import type {
  FolderChoice,
  FolderGroup,
  SessionList,
  StartAgent,
  StartChoice,
  StartFields,
} from "@adroit-app/session-start";
import { invoke } from "@tauri-apps/api/core";

interface Defaults {
  /** The `id` of the agent. */
  agent: string | null;
  cwd: string | null;
  /** A session to continue, as the command line named it. */
  resume: string | null;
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
    invoke<{ file: { theme?: unknown } }>("preferences_load").catch(() => null),
  ]);
  const theme = loaded?.file.theme;
  page.theme = theme === "light" || theme === "dark" ? theme : undefined;
  page.agents = agents;
  // start_defaults already falls back to the latest session's agent, then defaultAgent.
  const fields: Partial<StartFields> = {};
  if (defaults.agent) fields.agent = defaults.agent;
  if (defaults.cwd) fields.cwd = defaults.cwd;
  if (defaults.resume) fields.resume = defaults.resume;
  if (defaults.problem) page.problem = defaults.problem;
  page.defaults = fields;
  page.home = defaults.home;
  page.recentFolders = recent;
  page.folderSources = () => invoke<FolderGroup[]>("folder_groups");
  page.listFolders = (agent) => invoke<FolderGroup>("session_folders", { agent });
  page.completeFolder = (typed) => invoke<string[]>("complete_folder", { typed });
  page.pickFolder = (from) => invoke<string | null>("pick_folder", { from: from || null });
  page.showSession = ({ agent, resume }) => {
    if (resume) void invoke("show_session", { agent, session: resume });
  };
  page.listSessions = (agent, cwd) => invoke<SessionList>("list_sessions", { agent, cwd });
  page.addEventListener("start", (event) => {
    const { agent, cwd, resume, fork } = (event as CustomEvent<StartChoice>).detail;
    page.starting = true;
    page.problem = null;
    // Started, the window leaves this page for the Chat's.
    invoke("start_session", { choice: { agent, cwd, resume, fork } }).catch((problem: unknown) => {
      page.starting = false;
      page.problem = String(problem);
    });
  });
  document.body.append(page);
}

void main();
