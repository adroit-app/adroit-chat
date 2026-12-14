import type { AdroitChat } from "@adroit-app/chat-ui";
import { SAFE_MARKDOWN } from "@adroit-app/chat-ui";
import { type FakeAgent, SCENARIOS, type Scenario } from "@adroit-app/fake-agent";
import type { Meta, StoryObj } from "@storybook/web-components-vite";
import { expect, waitFor } from "storybook/test";
import { CHAT_ARG_TYPES, type ChatArgs, frame, mount } from "./play.ts";

const meta: Meta<ChatArgs> = {
  title: "Chat/Host's empty conversation",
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

/**
 * What a host that starts the session from its first prompt draws above the
 * composer: where the session will start.
 */
function startForm(): HTMLElement {
  const form = document.createElement("div");
  form.slot = "empty";
  form.setAttribute("role", "group");
  form.setAttribute("aria-label", "New session");
  form.style.cssText =
    "margin:auto;display:grid;grid-template-columns:auto 1fr;gap:8px 12px;padding:16px;font:13px/1.5 sans-serif";
  const label = document.createElement("label");
  label.textContent = "Starts in";
  const folder = document.createElement("input");
  folder.value = "~/src/app";
  form.append(label, folder);
  return form;
}

function withForm(id: string, theme: "light" | "dark", args: ChatArgs): AdroitChat {
  const chat = mount(scenario(id), args, theme);
  chat.append(startForm());
  return chat;
}

function form(chat: AdroitChat): HTMLElement {
  return chat.querySelector<HTMLElement>(':scope > [slot="empty"]') as HTMLElement;
}

function composer(chat: AdroitChat): HTMLElement {
  return chat.shadowRoot?.querySelector(".composer") as HTMLElement;
}

/** The host's content takes the place of the empty conversation's message, above the composer. */
export const EmptyConversation: Story = {
  name: "Host's empty conversation",
  render: (args, { globals }) =>
    frame(withForm("empty", globals.theme === "light" ? "light" : "dark", args)),
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    await waitFor(() => expect(composer(chat)).not.toBeNull());

    await waitFor(() => expect(form(chat).getClientRects().length).toBeGreaterThan(0));
    const message = chat.shadowRoot?.querySelector(".empty") as HTMLElement | null;
    expect(message === null || message.getClientRects().length === 0).toBe(true);
    expect(form(chat).getBoundingClientRect().bottom).toBeLessThanOrEqual(
      composer(chat).getBoundingClientRect().top,
    );
  },
};

/**
 * A first prompt the host could not start the session with stays, with why,
 * under the host's content, so that what it starts from can be changed.
 */
export const EmptyConversationRefused: Story = {
  name: "Host's empty conversation: first prompt refused",
  render: (args, { globals }) =>
    frame(withForm("empty", globals.theme === "light" ? "light" : "dark", args)),
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    await waitFor(() => expect(composer(chat)).not.toBeNull());
    const agent = chat.connection as FakeAgent;
    agent.prompt = () => Promise.reject(new Error("Choose a project before making a worktree"));

    chat.send("Start here");

    const held = () => chat.shadowRoot?.querySelector<HTMLElement>(".queued-msg.failed");
    await waitFor(() => expect(held()).not.toBeNull());
    expect(form(chat).getClientRects().length).toBeGreaterThan(0);
    expect(form(chat).getBoundingClientRect().bottom).toBeLessThanOrEqual(
      (held() as HTMLElement).getBoundingClientRect().top,
    );
  },
};

/** Once something is said, the conversation is drawn and the host's content is not. */
export const EmptyConversationSaid: Story = {
  name: "Host's empty conversation: something said",
  render: (args, { globals }) =>
    frame(withForm("empty", globals.theme === "light" ? "light" : "dark", args)),
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    await waitFor(() => expect(composer(chat)).not.toBeNull());
    chat.send("Hello");
    await waitFor(() => expect(chat.shadowRoot?.querySelector(".message.user")).not.toBeNull());
    await waitFor(() => expect(form(chat).getClientRects().length).toBe(0));
  },
};
