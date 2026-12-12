import { type AdroitChat, SAFE_MARKDOWN } from "@adroit-app/chat-ui";
import { SCENARIOS, type Scenario } from "@adroit-app/fake-agent";
import type { Meta, StoryObj } from "@storybook/web-components-vite";
import { expect, waitFor } from "storybook/test";
import { CHAT_ARG_TYPES, type ChatArgs, frame, mount } from "./play.ts";

const meta: Meta<ChatArgs> = {
  title: "Chat/Draft",
  args: { pace: "end", openTools: false, ...SAFE_MARKDOWN },
  argTypes: CHAT_ARG_TYPES,
};
export default meta;

type Story = StoryObj<ChatArgs>;

const LONG = [
  "Rework how the server loads its settings.",
  "",
  "Today it reads config/app.toml once at startup and ignores the environment.",
  ...Array.from(
    { length: 46 },
    (_, i) => `- Step ${i + 1}: keep the public Config struct as it is.`,
  ),
  "Snapshot the error text so we notice when the wording changes.",
].join("\n");

/**
 * A draft past the composer's cap scrolls inside it; the edges where more of
 * it lies fade into the card, and the scrollbar keeps out of sight until used.
 */
export const LongDraft: Story = {
  name: "A long draft",
  render: (args, { globals }) =>
    frame(
      mount(
        SCENARIOS.find((s) => s.id === "reply") as Scenario,
        args,
        globals.theme === "light" ? "light" : "dark",
      ),
    ),
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    await chat.updateComplete;
    const draft = chat.shadowRoot?.querySelector(".draft") as HTMLElement;
    const area = draft.querySelector("textarea") as HTMLTextAreaElement;
    area.value = LONG;
    area.dispatchEvent(new Event("input", { bubbles: true }));
    await waitFor(() => expect(draft.classList.contains("long")).toBe(true));
    // At its start, more lies below only.
    expect(draft.classList.contains("above")).toBe(false);
    expect(draft.classList.contains("below")).toBe(true);
    // The scrollbar hides until the draft moves; engines spell transparent differently.
    const hidden = document.createElement("div");
    hidden.style.scrollbarColor = "transparent transparent";
    document.body.append(hidden);
    expect(getComputedStyle(area).scrollbarColor).toBe(getComputedStyle(hidden).scrollbarColor);
    hidden.remove();

    area.scrollTop = area.scrollHeight;
    await waitFor(() => expect(draft.classList.contains("below")).toBe(false));
    expect(draft.classList.contains("above")).toBe(true);

    area.scrollTop = (area.scrollHeight - area.clientHeight) / 2;
    await waitFor(() => expect(draft.classList.contains("below")).toBe(true));
    expect(draft.classList.contains("above")).toBe(true);
    // The scrollbar shows while the draft moves, and leaves soon after.
    expect(draft.classList.contains("scrolling")).toBe(true);
    await waitFor(() => expect(draft.classList.contains("scrolling")).toBe(false), {
      timeout: 2000,
    });
  },
};

/** A draft that fits is no long draft: nothing fades. */
export const ShortDraft: Story = {
  name: "A short draft",
  render: LongDraft.render,
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    await chat.updateComplete;
    const draft = chat.shadowRoot?.querySelector(".draft") as HTMLElement;
    const area = draft.querySelector("textarea") as HTMLTextAreaElement;
    area.value = "Now add a test for the empty case.";
    area.dispatchEvent(new Event("input", { bubbles: true }));
    await chat.updateComplete;
    expect(draft.classList.contains("long")).toBe(false);
  },
};
