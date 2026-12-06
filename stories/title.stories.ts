import { type AdroitChat, SAFE_MARKDOWN } from "@adroit-app/chat-ui";
import type { SessionUpdate } from "@adroit-app/chat-core";
import { SCENARIOS, type Scenario } from "@adroit-app/fake-agent";
import type { Meta, StoryObj } from "@storybook/web-components-vite";
import { expect, userEvent, waitFor } from "storybook/test";
import { CHAT_ARG_TYPES, type ChatArgs, frame, mount } from "./play.ts";

const meta: Meta<ChatArgs> = {
  title: "Chat/Title",
  args: { pace: "end", openTools: false, ...SAFE_MARKDOWN },
  argTypes: CHAT_ARG_TYPES,
};
export default meta;

type Story = StoryObj<ChatArgs>;

const theme = (globals: Record<string, unknown>) => (globals.theme === "light" ? "light" : "dark");

function scenario(id: string): Scenario {
  const found = SCENARIOS.find((s) => s.id === id);
  if (!found) throw new Error(`no scenario ${id}`);
  return found;
}

const titled = (title: string): Scenario => ({
  ...scenario("reply"),
  steps: [
    ...scenario("reply").steps,
    { type: "update", update: { sessionUpdate: "session_info_update", title } as SessionUpdate },
  ],
});

const head = (chat: AdroitChat) => chat.shadowRoot?.querySelector(".head .title");

/** Before the agent names it, a session goes by its first prompt's first line. */
export const FirstPrompt: Story = {
  name: "First prompt",
  render: (args, { globals }) => frame(mount(scenario("reply"), args, theme(globals))),
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    await waitFor(() => expect(chat.sessionTitle).not.toBe("New session"));
    expect(head(chat)?.textContent).toBe(chat.sessionTitle);
  },
};

/** The agent's title, as it reports it. */
export const AgentTitle: Story = {
  name: "The agent's title",
  render: (args, { globals }) =>
    frame(mount(titled("Fix the login redirect loop"), args, theme(globals))),
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    await waitFor(() => expect(chat.sessionTitle).toBe("Fix the login redirect loop"));
  },
};

/** F2 renames it in place; without an agent that takes titles, the host is told and the name kept. */
export const Renaming: Story = {
  render: (args, { globals }) =>
    frame(mount(titled("Fix the login redirect loop"), args, theme(globals))),
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    const asked: string[] = [];
    const told: string[] = [];
    chat.addEventListener("rename-session", (e) => asked.push((e as CustomEvent).detail.title));
    chat.addEventListener("title-change", (e) => told.push((e as CustomEvent).detail.title));
    await waitFor(() => expect(chat.sessionTitle).toBe("Fix the login redirect loop"));
    (head(chat) as HTMLElement).focus();
    await userEvent.keyboard("{F2}");
    const field = await waitFor(() => {
      const found = chat.shadowRoot?.querySelector<HTMLInputElement>(".title-field");
      expect(found).toBeTruthy();
      return found as HTMLInputElement;
    });
    expect(field.value).toBe("Fix the login redirect loop");
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(chat.shadowRoot?.querySelector(".title-field")).toBeNull());
    expect(chat.sessionTitle).toBe("Fix the login redirect loop");

    await userEvent.click(head(chat) as HTMLElement);
    await waitFor(() => expect(chat.shadowRoot?.querySelector(".title-field")).not.toBeNull());
    await userEvent.keyboard("{Control>}a{/Control}Login loop{Enter}");
    await waitFor(() => expect(chat.sessionTitle).toBe("Login loop"));
    expect(asked).toEqual(["Login loop"]);
    expect(told).toContain("Login loop");
  },
};

/** Being renamed: the title is a text field in the header. */
export const RenameField: Story = {
  name: "Rename field",
  render: (args, { globals }) =>
    frame(mount(titled("Fix the login redirect loop"), args, theme(globals))),
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    await waitFor(() => expect(chat.sessionTitle).toBe("Fix the login redirect loop"));
    await userEvent.click(head(chat) as HTMLElement);
  },
};
