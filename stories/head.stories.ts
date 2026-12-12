import { type AdroitChat, SAFE_MARKDOWN } from "@adroit-app/chat-ui";
import type { SessionUpdate } from "@adroit-app/chat-core";
import { FakeAgent, SCENARIOS, type Scenario } from "@adroit-app/fake-agent";
import type { Meta, StoryObj } from "@storybook/web-components-vite";
import { expect, userEvent, waitFor } from "storybook/test";
import type { AdroitChatHead } from "../crates/adroit-chat/ui/head.ts";
import { CHAT_ARG_TYPES, type ChatArgs, frame, headed, mount } from "./play.ts";

const meta: Meta<ChatArgs> = {
  title: "App/Header",
  args: { pace: "end", openTools: false, ...SAFE_MARKDOWN },
  argTypes: CHAT_ARG_TYPES,
};
export default meta;

type Story = StoryObj<ChatArgs>;

function scenario(id: string): Scenario {
  const found = SCENARIOS.find((s) => s.id === id);
  if (!found) throw new Error(`no scenario ${id}`);
  return found;
}

const theme = (globals: Record<string, unknown>) => (globals.theme === "light" ? "light" : "dark");

function story(s: Scenario): Story {
  return {
    name: s.title,
    parameters: { docs: { description: { story: s.description } } },
    render: (args, { globals }) => frame(headed(mount(s, args, theme(globals)), s)),
  };
}

const titled = (title: string): Scenario => ({
  ...scenario("reply"),
  steps: [
    ...scenario("reply").steps,
    { type: "update", update: { sessionUpdate: "session_info_update", title } as SessionUpdate },
  ],
});

const headOf = (canvas: HTMLElement) => canvas.querySelector("adroit-chat-head") as AdroitChatHead;
const chatOf = (canvas: HTMLElement) => canvas.querySelector("adroit-chat") as AdroitChat;
const root = (canvas: HTMLElement) => headOf(canvas).shadowRoot as ShadowRoot;
const text = (canvas: HTMLElement) => root(canvas).querySelector(".head")?.textContent ?? "";

/** What the header says of the agent and its settings, as it reads: each setting by its value. */
function about(canvas: HTMLElement): string[] {
  return [...(root(canvas).querySelector(".about")?.children ?? [])].map(
    (e) => (e.querySelector(".value") ?? e).textContent ?? "",
  );
}

/** The select over the setting the header shows for `category`. */
function settingSelect(canvas: HTMLElement, category: string): HTMLSelectElement {
  return root(canvas).querySelector(`.about .setting.${category} select`) as HTMLSelectElement;
}

/** The header names the session by the Chat's title, following it as it changes. */
export const Title: Story = {
  ...story(titled("Fix the login redirect loop")),
  name: "The session's title",
  play: async ({ canvasElement }) => {
    await waitFor(() =>
      expect(root(canvasElement).querySelector(".title")?.textContent).toBe(
        "Fix the login redirect loop",
      ),
    );
  },
};

/** F2 renames it in place; Escape leaves it, Enter renames the Chat's session. */
export const Renaming: Story = {
  ...story(titled("Fix the login redirect loop")),
  play: async ({ canvasElement }) => {
    const chat = chatOf(canvasElement);
    const title = () => root(canvasElement).querySelector<HTMLElement>(".title") as HTMLElement;
    const field = () => root(canvasElement).querySelector<HTMLInputElement>(".title-field");
    await waitFor(() => expect(title().textContent).toBe("Fix the login redirect loop"));
    title().focus();
    await userEvent.keyboard("{F2}");
    await waitFor(() => expect(field()).toBeTruthy());
    expect(field()?.value).toBe("Fix the login redirect loop");
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(field()).toBeNull());
    expect(chat.sessionTitle).toBe("Fix the login redirect loop");

    await userEvent.click(title());
    await waitFor(() => expect(field()).toBeTruthy());
    await userEvent.keyboard("{Control>}a{/Control}Login loop{Enter}");
    await waitFor(() => expect(chat.sessionTitle).toBe("Login loop"));
    await waitFor(() => expect(title().textContent).toBe("Login loop"));
  },
};

/** Being renamed: the title is a text field in the header. */
export const RenameField: Story = {
  ...story(titled("Fix the login redirect loop")),
  name: "Rename field",
  play: async ({ canvasElement }) => {
    const title = () => root(canvasElement).querySelector<HTMLElement>(".title") as HTMLElement;
    await waitFor(() => expect(title().textContent).toBe("Fix the login redirect loop"));
    await userEvent.click(title());
  },
};

/** The header names the agent, then its model, effort and mode, kept current as the agent reports them. */
export const Settings: Story = {
  ...story(scenario("settings")),
  play: async ({ canvasElement }) => {
    await waitFor(() =>
      expect(about(canvasElement)).toEqual(["Claude Code", "Opus 5.5", "High", "Accept edits"]),
    );
    expect(root(canvasElement).querySelector(".about")?.getAttribute("title")).toBe(
      "Agent: Claude Code\nModel: Opus 5.5\nEffort: High\nPermission mode: Accept edits",
    );
  },
};

/** An agent that reports no settings, named with the model the host started it with. */
export const SettingsStarted: Story = {
  ...story(scenario("settings-started")),
  play: async ({ canvasElement }) => {
    await waitFor(() => expect(about(canvasElement)).toEqual(["Codex", "gpt-5.5"]));
    // What the host started the agent with is not the agent's to change here.
    expect(root(canvasElement).querySelector(".about select")).toBeNull();
  },
};

/** A setting the agent reports is changed from the header, by keyboard as by pointer. */
export const SettingsChange: Story = {
  ...story(scenario("settings-change")),
  play: async ({ canvasElement }) => {
    await waitFor(() =>
      expect(about(canvasElement)).toEqual(["Claude Code", "Opus 5.5", "High", "Plan"]),
    );
    const model = settingSelect(canvasElement, "model");
    expect(model.getAttribute("aria-label")).toBe("Model");
    // In the tab order after the title, one stop per setting, as native selects the keys change.
    const stops = [...root(canvasElement).querySelectorAll(".head button, .head select")]
      .filter((e) => (e as HTMLElement).tabIndex >= 0)
      .map((e) => e.getAttribute("aria-label") ?? e.className);
    expect(stops).toEqual(["title", "Model", "Effort", "Permission mode"]);

    await userEvent.selectOptions(model, "sonnet");

    await waitFor(() =>
      expect(about(canvasElement)).toEqual(["Claude Code", "Sonnet 5.5", "High", "Plan"]),
    );
    expect(model.value).toBe("sonnet");
    expect(root(canvasElement).querySelector(".config-error")).toBeNull();
  },
};

/** A change the agent refuses goes back to the value before, and says why until dismissed. */
export const SettingsRefused: Story = {
  ...story(scenario("settings-change")),
  name: "Changing a setting the agent refuses",
  play: async ({ canvasElement }) => {
    const mode = () => settingSelect(canvasElement, "mode");
    await waitFor(() => expect(mode()).toBeTruthy());

    await userEvent.selectOptions(mode(), "bypassPermissions");

    const error = () => root(canvasElement).querySelector(".config-error");
    await waitFor(() => expect(error()).toBeTruthy());
    expect(error()?.getAttribute("role")).toBe("alert");
    expect(error()?.textContent).toContain(
      "Could not change Permission mode: Bypass permissions is turned off by your organization",
    );
    expect(about(canvasElement)).toEqual(["Claude Code", "Opus 5.5", "High", "Plan"]);
    expect(mode().value).toBe("plan");

    // The whole error opens under the line, drawn as the Chat draws one.
    const details = () => root(canvasElement).querySelector("adroit-error-details");
    await userEvent.click(error()?.querySelector(".details") as HTMLElement);
    await waitFor(() =>
      expect(details()?.shadowRoot?.querySelector(".error-box code")?.textContent).toContain(
        '"message": "Bypass permissions is turned off by your organization"',
      ),
    );
    expect(details()?.shadowRoot?.querySelector(".wrap-toggle")?.textContent).toContain("No wrap");
    await userEvent.click(error()?.querySelector(".dismiss") as HTMLElement);
    await waitFor(() => expect(error()).toBeNull());
    expect(details()).toBeNull();
  },
};

/** A setting changed while a turn runs goes at once; the turn runs on. */
export const SettingsWhileWorking: Story = {
  ...story(scenario("settings-while-working")),
  play: async ({ canvasElement }) => {
    const working = () => root(canvasElement).querySelector(".status.running");
    await waitFor(() => expect(working()).toBeTruthy());

    await userEvent.selectOptions(settingSelect(canvasElement, "mode"), "acceptEdits");

    await waitFor(() =>
      expect(about(canvasElement)).toEqual(["Claude Code", "Opus 5.5", "High", "Accept edits"]),
    );
    expect(working()).toBeTruthy();
  },
};

/** What the last turn used, and how much of the context window the session fills, at what cost. */
export const Usage: Story = {
  ...story(scenario("usage")),
  play: async ({ canvasElement }) => {
    await waitFor(() => expect(text(canvasElement)).toContain("31% of context · $0.42"));
    expect(text(canvasElement)).toContain("14.9k in · 420 out");
  },
};

/** The agent reports the user signed out: the header says so. */
export const SignedOut: Story = {
  ...story(scenario("signed-out")),
  play: async ({ canvasElement }) => {
    await waitFor(() => expect(text(canvasElement)).toContain("Signed out"));
  },
};

/** A turn that failed says why in the header. */
export const Failed: Story = {
  ...story(scenario("failed")),
  play: async ({ canvasElement }) => {
    await waitFor(() =>
      expect(root(canvasElement).querySelector(".status.failed")?.textContent).toContain(
        "the GitHub token has expired",
      ),
    );
  },
};

/** A turn the user stopped reads as interrupted. */
export const Interrupted: Story = {
  ...story(scenario("interrupted")),
  play: async ({ canvasElement }) => {
    await waitFor(() =>
      expect(root(canvasElement).querySelector(".status.cancelled")?.textContent).toBe(
        "interrupted",
      ),
    );
  },
};

/** A Chat given a new connection, as signing in reopens the session, is followed by the header. */
export const NewConnection: Story = {
  ...story(scenario("settings")),
  name: "A new connection",
  play: async ({ canvasElement }) => {
    const chat = chatOf(canvasElement);
    await waitFor(() => expect(about(canvasElement)).toContain("Accept edits"));
    chat.connection = new FakeAgent({
      pace: "instant",
      configOptions: scenario("settings-change").configOptions ?? [],
    });
    await waitFor(() => expect(about(canvasElement)).toContain("Plan"));
  },
};
