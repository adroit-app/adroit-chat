// The adroit-chat window's Preferences page: the app's settings.toml, read
// and saved through the app's own commands, applied to every Chat at once,
// and agents.toml, the agents set up, shared with Adroit.
import { systemOpener } from "@adroit-app/chat-core/host";
import { listenSettings, pluginTransport } from "@adroit-app/chat-tauri";
import "@adroit-app/preferences";
import type {
  About,
  AgentsLoaded,
  FoundProgram,
  Problem,
  Runs,
  Settings,
  SignInState,
} from "@adroit-app/preferences";
import { invoke } from "@tauri-apps/api/core";

interface Loaded {
  path: string;
  file: Settings;
  problems: Problem[];
  readable: boolean;
}

const page = document.createElement("adroit-preferences");
page.style.height = "100%";

function show(loaded: Loaded): void {
  page.settings = loaded.file;
  page.problems = loaded.problems;
  page.path = loaded.path;
  page.readable = loaded.readable;
  const theme = loaded.file.theme;
  page.theme = theme === "light" || theme === "dark" ? theme : undefined;
  document.body.style.background = "";
}

async function main(): Promise<void> {
  show(await invoke<Loaded>("preferences_load"));
  page.agents = await invoke<AgentsLoaded>("agents_load").catch(() => null);
  page.updateAgents = async (agents: unknown[]) => {
    const loaded = await invoke<AgentsLoaded>("agents_save", { agents });
    page.agents = loaded;
    return loaded;
  };
  page.pickFolder = (from) => invoke<string | null>("pick_folder", { from: from || null });
  page.findPrograms = (agents: Runs[]) => invoke<FoundProgram[]>("find_programs", { agents });
  page.signInState = (agent) => invoke<SignInState | null>("agent_sign_in_state", { agent });
  page.signIn = (id) => invoke<void>("agent_sign_in", { id });
  // About asks again each time it is shown: the agent's session may have said what it speaks since.
  const about = async () => {
    const host = await invoke<Omit<About, "tagline" | "links" | "copyright">>("preferences_about");
    page.about = {
      ...host,
      tagline: "A chat window for any coding agent that speaks the Agent Client Protocol.",
      links: [
        { label: "View on GitHub", url: "https://github.com/adroit-app/adroit-chat" },
        { label: "Report an issue", url: "https://github.com/adroit-app/adroit-chat/issues" },
      ],
      copyright: "Copyright © 2026 Alisue",
    };
  };
  await about();
  // The menu bar's About opens this window on its section, by the address's fragment.
  const section = () => {
    const id = location.hash.slice(1);
    if (id) page.show(id);
    if (id === "about") void about();
  };
  section();
  addEventListener("hashchange", section);
  const opener = systemOpener(pluginTransport());
  page.addEventListener("open-link", (event) => {
    void opener.openLink((event as CustomEvent<{ url: string }>).detail.url);
  });
  page.addEventListener("reveal-folder", (event) => {
    void opener.openFile((event as CustomEvent<{ path: string }>).detail.path);
  });
  page.addEventListener("start-session", (event) => {
    const { agent } = (event as CustomEvent<{ agent: string }>).detail;
    void invoke("open_start_form", { agent });
  });
  page.addEventListener("settings-change", (event) => {
    const { settings } = (event as CustomEvent<{ settings: Settings }>).detail;
    invoke<Loaded>("preferences_save", { settings }).then(show, (problems: Problem[]) => {
      // Not saved: the field keeps what was chosen, with why beside it.
      page.problems = problems;
    });
  });
  // The settings changed elsewhere: zoomed from the menu.
  await listenSettings(async () => show(await invoke<Loaded>("preferences_load")));
  document.body.append(page);
}

void main();
