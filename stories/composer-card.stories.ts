import type { AdroitChat } from "@adroit-app/chat-ui";
import { SAFE_MARKDOWN } from "@adroit-app/chat-ui";
import { SCENARIOS, type Scenario } from "@adroit-app/fake-agent";
import type { Meta, StoryObj } from "@storybook/web-components-vite";
import { expect, userEvent, waitFor } from "storybook/test";
import { CHAT_ARG_TYPES, type ChatArgs, frame, mount } from "./play.ts";

const meta: Meta<ChatArgs> = {
  title: "Chat/Host card",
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
 * What a host that keeps a session after its agent is gone draws where the
 * user would type: what became of the session, and a way to go on with it.
 */
function stoppedCard(): HTMLElement {
  const card = document.createElement("div");
  card.slot = "composer";
  card.tabIndex = -1;
  card.setAttribute("role", "group");
  card.setAttribute("aria-label", "Session stopped");
  card.style.cssText =
    "display:flex;align-items:center;gap:12px;margin:8px 16px 14px;padding:12px 14px;border:1px dashed #7a8aa0;border-radius:10px;font:13px/1.5 sans-serif;outline:none";
  const text = document.createElement("span");
  text.style.flex = "1";
  text.textContent =
    "This session is stopped. Continue starts a new agent on the same conversation.";
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = "Continue";
  card.append(text, button);
  return card;
}

function withCard(id: string, theme: "light" | "dark", args: ChatArgs): AdroitChat {
  const chat = mount(scenario(id), args, theme);
  chat.append(stoppedCard());
  return chat;
}

function card(chat: AdroitChat): HTMLElement {
  return chat.querySelector<HTMLElement>(':scope > [slot="composer"]') as HTMLElement;
}

function composer(chat: AdroitChat): HTMLElement {
  return chat.shadowRoot?.querySelector(".composer") as HTMLElement;
}

/** The host's card is drawn in the composer's place, under the held prompts; the composer is not drawn. */
export const HostCard: Story = {
  name: "Host card",
  render: (args, { globals }) =>
    frame(withCard("queued", globals.theme === "light" ? "light" : "dark", args)),
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    await waitFor(() => expect(chat.shadowRoot?.querySelector(".queued-msg")).not.toBeNull());

    expect(composer(chat).getClientRects().length).toBe(0);
    const held = chat.shadowRoot?.querySelector(".queued-msg") as HTMLElement;
    expect(card(chat).getClientRects().length).toBeGreaterThan(0);
    expect(card(chat).getBoundingClientRect().top).toBeGreaterThanOrEqual(
      held.getBoundingClientRect().bottom,
    );
  },
};

/**
 * An ask takes the card's place as it takes the composer's; with the card
 * back, focus moves to it, and the keys pressed in it are its own.
 */
export const HostCardKeys: Story = {
  name: "Host card keys",
  render: (args, { globals }) =>
    frame(withCard("permission", globals.theme === "light" ? "light" : "dark", args)),
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    await waitFor(() => expect(chat.shadowRoot?.querySelector(".asking")).not.toBeNull());
    expect(chat.asking).toBe(true);
    expect(card(chat).getClientRects().length).toBe(0);

    chat.composeInstead();
    await chat.updateComplete;
    expect(card(chat).getClientRects().length).toBeGreaterThan(0);
    chat.focusInput();
    expect(document.activeElement).toBe(card(chat));
    await userEvent.keyboard("1");
    await userEvent.keyboard("{Control>}c{/Control}");
    expect(chat.openAsks).toBe(1);
    expect(chat.working).toBe(true);

    chat.composeInstead(false);
    await chat.updateComplete;
    chat.focusInput();
    expect(chat.shadowRoot?.activeElement?.classList.contains("asking")).toBe(true);
    await userEvent.keyboard("1");
    await waitFor(() => expect(chat.openAsks).toBe(0));
  },
};

/** Taking the card away brings the composer back, with the draft it held. */
export const HostCardRemoved: Story = {
  name: "Host card: removed",
  render: (args, { globals }) =>
    frame(withCard("empty", globals.theme === "light" ? "light" : "dark", args)),
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    chat.draft = "half written";
    await chat.updateComplete;
    expect(composer(chat).getClientRects().length).toBe(0);

    card(chat).remove();
    await chat.updateComplete;

    expect(composer(chat).getClientRects().length).toBeGreaterThan(0);
    const area = chat.shadowRoot?.querySelector(".composer textarea") as HTMLTextAreaElement;
    expect(area.value).toBe("half written");
  },
};
