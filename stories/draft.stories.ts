import { type AdroitChat, SAFE_MARKDOWN, scrollbarStyles } from "@adroit-app/chat-ui";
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

/** The `scrollbar-width` that `scrollbarStyles` gives in an engine that does not know `::-webkit-scrollbar`. */
function standardScrollbarWidth(): string {
  const host = document.createElement("div");
  const root = host.attachShadow({ mode: "open" });
  const style = document.createElement("style");
  style.textContent = scrollbarStyles.cssText.replaceAll("::-webkit-scrollbar", "::-unknown");
  const box = document.createElement("div");
  root.append(style, box);
  document.body.append(host);
  const width = getComputedStyle(box).scrollbarWidth;
  host.remove();
  return width;
}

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
    // Either standard property set would have WebKit draw the system's own bar in an app linked against an SDK before macOS 26.
    expect(getComputedStyle(area).scrollbarWidth).toBe("auto");
    expect(getComputedStyle(area).scrollbarColor).toBe("auto");
    expect(standardScrollbarWidth()).toBe("thin");
    // The scrollbar hides until the reader moves the draft.
    const thumb = () => getComputedStyle(area, "::-webkit-scrollbar-thumb").backgroundColor;
    expect(thumb()).toBe("rgba(0, 0, 0, 0)");
    // WebKit paints a changed ::-webkit-scrollbar only once the scroller's own style changes too.
    const own = () => {
      const style = getComputedStyle(area);
      return [...style].map((name) => `${name}: ${style.getPropertyValue(name)}`);
    };
    const atRest = own();
    area.toggleAttribute("data-scrolling", true);
    expect(own()).not.toEqual(atRest);
    area.toggleAttribute("data-scrolling", false);

    area.scrollTop = area.scrollHeight;
    await waitFor(() => expect(draft.classList.contains("below")).toBe(false));
    expect(draft.classList.contains("above")).toBe(true);

    expect(area.hasAttribute("data-scrolling")).toBe(false);
    area.dispatchEvent(new WheelEvent("wheel", { deltaY: -100, bubbles: true, composed: true }));
    area.scrollTop = (area.scrollHeight - area.clientHeight) / 2;
    await waitFor(() => expect(draft.classList.contains("below")).toBe(true));
    expect(draft.classList.contains("above")).toBe(true);
    // The scrollbar shows while the reader moves the draft, and leaves soon after.
    await waitFor(() => expect(area.hasAttribute("data-scrolling")).toBe(true));
    expect(thumb()).not.toBe("rgba(0, 0, 0, 0)");
    await waitFor(() => expect(area.hasAttribute("data-scrolling")).toBe(false), {
      timeout: 2000,
    });
    expect(thumb()).toBe("rgba(0, 0, 0, 0)");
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

/** The field is as tall as its text: it grows as lines are written, and shrinks as they go. */
export const DraftHeight: Story = {
  name: "A draft's height follows its text",
  render: LongDraft.render,
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    await chat.updateComplete;
    const area = chat.shadowRoot?.querySelector(".draft textarea") as HTMLTextAreaElement;
    const heightOf = (text: string) => {
      area.value = text;
      area.dispatchEvent(new Event("input", { bubbles: true }));
      return area.clientHeight;
    };
    const one = heightOf("a");
    const two = heightOf("a\nb");
    expect(two).toBeGreaterThan(one);
    expect(heightOf("a\nb\nc")).toBeGreaterThan(two);
    expect(heightOf("a\nb")).toBe(two);
    // Longer text in fewer lines takes fewer lines.
    expect(heightOf("a longer line")).toBe(one);
    // Past the cap it stays at it, and comes back down from it.
    const cap = heightOf(LONG);
    expect(heightOf(`${LONG}\nOne more.`)).toBe(cap);
    expect(heightOf("a")).toBe(one);
  },
};

const SUGGESTED = "Set SameSite=Lax on the cookie and add a test";

/**
 * After its turn the agent predicts the user's next prompt: the empty draft
 * shows it faintly in the placeholder's place, and nothing of it is written.
 */
export const SuggestedPrompt: Story = {
  name: "A suggested prompt",
  render: (args, { globals }) =>
    frame(
      mount(
        SCENARIOS.find((s) => s.id === "suggestion") as Scenario,
        args,
        globals.theme === "light" ? "light" : "dark",
      ),
    ),
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    await chat.updateComplete;
    const draft = chat.shadowRoot?.querySelector(".draft") as HTMLElement;
    const area = draft.querySelector("textarea") as HTMLTextAreaElement;
    await waitFor(() => expect(draft.querySelector(".ghost .hint")?.textContent).toBe(SUGGESTED));
    expect(area.value).toBe("");
    expect(area.placeholder).toBe("");
    expect(area.getAttribute("aria-description")).toContain(SUGGESTED);
  },
};

/** Tab writes the suggested prompt as the draft, for the user to send or change. */
export const SuggestedPromptTaken: Story = {
  name: "A suggested prompt taken with Tab",
  render: SuggestedPrompt.render,
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    await chat.updateComplete;
    const draft = chat.shadowRoot?.querySelector(".draft") as HTMLElement;
    const area = draft.querySelector("textarea") as HTMLTextAreaElement;
    await waitFor(() => expect(draft.querySelector(".ghost .hint")?.textContent).toBe(SUGGESTED));
    area.focus();
    const tab = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
    area.dispatchEvent(tab);
    await chat.updateComplete;
    expect(tab.defaultPrevented).toBe(true);
    expect(area.value).toBe(SUGGESTED);
    expect(draft.querySelector(".ghost")).toBeNull();
    expect(area.hasAttribute("aria-description")).toBe(false);
  },
};
