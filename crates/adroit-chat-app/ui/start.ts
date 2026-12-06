// The start form a window opens on: the agents the app starts, what the
// command line or the window it was opened from chose, and the session
// started in this window when the user presses Start.
import "@adroit-app/session-start";
import type {
  FolderChoice,
  SessionList,
  StartAgent,
  StartChoice,
  StartFields,
} from "@adroit-app/session-start";
import { invoke } from "@tauri-apps/api/core";

const AGENTS: StartAgent[] = [
  {
    id: "claude",
    label: "Claude Code",
    description: "Your own Claude Code, signed in as it is",
    resume: "Session to continue",
  },
  {
    id: "codex",
    label: "Codex",
    description: "Your own Codex, with your configuration",
    resume: "Thread to continue",
  },
  {
    id: "gemini",
    label: "Gemini CLI",
    description: "Your own Gemini CLI, signed in here if it is not",
    resume: "Session to continue",
  },
  {
    id: "opencode",
    label: "OpenCode",
    description: "Your own OpenCode, with your configuration",
    resume: "Session to continue",
  },
  {
    id: "goose",
    label: "Goose",
    description: "Your own Goose, with the provider it is set up with",
    resume: "Session to continue",
  },
  {
    id: "qwen",
    label: "Qwen Code",
    description: "Your own Qwen Code, signed in as it is",
    resume: "Session to continue",
  },
  {
    id: "pi",
    label: "Pi",
    description: "Your own Pi, signed in to its providers",
    resume: "Session to continue",
  },
  {
    id: "acp",
    label: "Another ACP agent",
    description: "Any program that speaks ACP",
    command: true,
  },
];

interface Defaults {
  agent: string | null;
  cwd: string | null;
  command: string | null;
  /** A session to continue, as the command line named it. */
  resume: string | null;
  home: string | null;
  /** Why what the window was opened for did not start. */
  problem: string | null;
}

/** A folder the app started a session in, as it keeps it. */
interface RecentFolder {
  cwd: string;
  agent: string;
  /** Seconds since the epoch. */
  at: number;
}

function recent(folder: RecentFolder): FolderChoice {
  return {
    path: folder.cwd,
    agent: folder.agent,
    usedAt: new Date(folder.at * 1000).toISOString(),
  };
}

async function main(): Promise<void> {
  const page = document.createElement("adroit-session-start");
  page.style.height = "100%";
  page.agents = AGENTS;
  const [defaults, folders, loaded] = await Promise.all([
    invoke<Defaults>("start_defaults"),
    invoke<RecentFolder[]>("recent_folders").catch(() => []),
    invoke<{ file: { theme?: unknown } }>("preferences_load").catch(() => null),
  ]);
  const theme = loaded?.file.theme;
  page.theme = theme === "light" || theme === "dark" ? theme : undefined;
  const fields: Partial<StartFields> = {};
  if (defaults.agent) fields.agent = defaults.agent;
  if (defaults.cwd) fields.cwd = defaults.cwd;
  if (defaults.command) fields.command = defaults.command;
  if (defaults.resume) fields.resume = defaults.resume;
  if (defaults.problem) page.problem = defaults.problem;
  page.defaults = fields;
  page.home = defaults.home;
  page.recentFolders = folders.map(recent);
  page.listFolders = async (agent, command) => {
    const listed = await invoke<{ cwd: string; updatedAt: string | null }[]>("session_folders", {
      agent,
      command,
    });
    return listed.map((f) => ({ path: f.cwd, usedAt: f.updatedAt }));
  };
  page.completeFolder = (typed) => invoke<string[]>("complete_folder", { typed });
  page.pickFolder = (from) => invoke<string | null>("pick_folder", { from: from || null });
  page.showSession = (choice) => void invoke("show_session", { choice });
  page.listSessions = (agent, cwd, command) =>
    invoke<SessionList>("list_sessions", { choice: { agent, cwd, command } });
  page.addEventListener("start", (event) => {
    const choice = (event as CustomEvent<StartChoice>).detail;
    page.starting = true;
    page.problem = null;
    // Started, the window leaves this page for the Chat's.
    invoke("start_session", { choice }).catch((problem: unknown) => {
      page.starting = false;
      page.problem = String(problem);
    });
  });
  document.body.append(page);
}

void main();
