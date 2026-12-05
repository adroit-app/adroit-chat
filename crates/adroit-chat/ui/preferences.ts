// The adroit-chat window's Preferences page: the app's settings.json, read
// and saved through the app's own commands, applied to every Chat at once.
import { listenSettings } from "@adroit-app/chat-tauri";
import "@adroit-app/preferences";
import type { Problem, Settings } from "@adroit-app/preferences";
import { invoke } from "@tauri-apps/api/core";

interface Loaded {
  path: string;
  file: Settings;
  problems: Problem[];
}

const page = document.createElement("adroit-preferences");
page.style.height = "100%";

function show(loaded: Loaded): void {
  page.settings = loaded.file;
  page.problems = loaded.problems;
  page.path = loaded.path;
  const theme = loaded.file.theme;
  page.theme = theme === "light" || theme === "dark" ? theme : undefined;
  document.body.style.background = "";
}

async function main(): Promise<void> {
  show(await invoke<Loaded>("preferences_load"));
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
