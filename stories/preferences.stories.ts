import "@adroit-app/preferences";
import type { AdroitPreferences, Problem, Settings } from "@adroit-app/preferences";
import type { Meta, StoryObj } from "@storybook/web-components-vite";
import { expect, userEvent, waitFor } from "storybook/test";

const meta: Meta = { title: "Preferences" };
export default meta;

type Story = StoryObj;

/** Settings as a user who has changed a few might have them. */
const SETTINGS: Settings = {
  $schema:
    "https://raw.githubusercontent.com/adroit-app/adroit-chat/main/crates/adroit-chat-app/settings.schema.json",
  theme: "dark",
  fontScale: 1.2,
  keymap: { send: ["Enter"], newline: ["Shift+Enter"] },
  foldThinking: true,
  markdown: { math: true },
  claude: { model: "opus" },
};

function preferences(
  theme: "light" | "dark",
  settings: Settings,
  problems: Problem[] = [],
  section = "general",
): AdroitPreferences {
  const page = document.createElement("adroit-preferences");
  page.theme = theme;
  page.settings = settings;
  page.problems = problems;
  page.path = "~/Library/Application Support/app.adroit.chat/settings.json";
  page.show(section);
  page.style.height = "100vh";
  // As the window does: what changed is saved and given back.
  page.addEventListener("settings-change", (e) => {
    page.settings = (e as CustomEvent<{ settings: Settings }>).detail.settings;
  });
  return page;
}

const theme = (globals: Record<string, unknown>) => (globals.theme === "light" ? "light" : "dark");

/** The first section, with a few settings changed. */
export const General: Story = {
  render: (_, { globals }) => preferences(theme(globals), SETTINGS),
};

export const Appearance: Story = {
  render: (_, { globals }) => preferences(theme(globals), SETTINGS, [], "appearance"),
};

/** Key fields show each chord in words; a chord is recorded from the keys pressed. */
export const Keys: Story = {
  render: (_, { globals }) => preferences(theme(globals), SETTINGS, [], "keys"),
  play: async ({ canvasElement }) => {
    const page = canvasElement.querySelector("adroit-preferences") as AdroitPreferences;
    await page.updateComplete;
    const root = page.shadowRoot as ShadowRoot;
    expect(root.textContent).toContain("Shift+Enter");
    const record = root.querySelectorAll<HTMLButtonElement>(".record")[0] as HTMLButtonElement;
    await userEvent.click(record);
    await userEvent.keyboard("{Control>}{Enter}{/Control}");
    await waitFor(() =>
      expect(page.settings.keymap).toEqual({
        send: ["Enter", "Ctrl+Enter"],
        newline: ["Shift+Enter"],
      }),
    );
  },
};

export const Chat: Story = {
  render: (_, { globals }) => preferences(theme(globals), SETTINGS, [], "chat"),
};

export const Markdown: Story = {
  render: (_, { globals }) => preferences(theme(globals), SETTINGS, [], "markdown"),
};

export const Agents: Story = {
  render: (_, { globals }) => preferences(theme(globals), SETTINGS, [], "agents"),
};

/** A hand-edited file with values that do not hold: each shown where it is, and what no field shows on top. */
export const Problems: Story = {
  render: (_, { globals }) =>
    preferences(
      theme(globals),
      { ...SETTINGS, theme: "blue", fontScale: 9 },
      [
        { path: "/theme", message: '"blue" is not one of "system", "light" or "dark"' },
        { path: "/fontScale", message: "9 is greater than the maximum of 2" },
        { path: "/sidebar", message: '"big" is not of type "object"' },
      ],
      "appearance",
    ),
  play: async ({ canvasElement }) => {
    const page = canvasElement.querySelector("adroit-preferences") as AdroitPreferences;
    await page.updateComplete;
    const root = page.shadowRoot as ShadowRoot;
    expect(root.querySelectorAll(".field.invalid").length).toBe(2);
    expect(root.querySelector(".banner")?.textContent).toContain("/sidebar");
  },
};

/** About, as the menu bar's About Adroit Chat opens it: the app, the agent it runs, where its settings are. */
export const About: Story = {
  render: (_, { globals }) => {
    const page = preferences(theme(globals), SETTINGS, [], "about");
    page.about = {
      name: "Adroit Chat",
      version: "0.1.0",
      tagline: "A chat window for any coding agent that speaks the Agent Client Protocol.",
      agent: "Claude, over ACP v2, revision 2026-11-30, SDK 5.6.1",
      folder: "~/Library/Application Support/app.adroit.chat",
      links: [
        { label: "View on GitHub", url: "https://github.com/adroit-app/adroit-chat" },
        { label: "Report an issue", url: "https://github.com/adroit-app/adroit-chat/issues" },
      ],
      copyright: "Copyright © 2026 Adroit",
    };
    return page;
  },
  play: async ({ canvasElement }) => {
    const page = canvasElement.querySelector("adroit-preferences") as AdroitPreferences;
    await page.updateComplete;
    const root = page.shadowRoot as ShadowRoot;
    expect(root.querySelector("nav button.active")?.textContent?.trim()).toBe("About");
    expect(root.querySelector(".about h1")?.textContent).toBe("Adroit Chat");
    expect(root.querySelector(".about .agent")?.textContent).toContain("over ACP v2");
    const opened: string[] = [];
    page.addEventListener("open-link", (e) => opened.push((e as CustomEvent).detail.url));
    const revealed: string[] = [];
    page.addEventListener("reveal-folder", (e) => revealed.push((e as CustomEvent).detail.path));
    await userEvent.click(root.querySelector(".about .links button") as HTMLElement);
    await userEvent.click(root.querySelector(".about .folder button") as HTMLElement);
    expect(opened).toEqual(["https://github.com/adroit-app/adroit-chat"]);
    expect(revealed).toEqual(["~/Library/Application Support/app.adroit.chat"]);
  },
};
