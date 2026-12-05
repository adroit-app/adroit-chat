import { type AdroitChat, SAFE_MARKDOWN } from "@adroit-app/chat-ui";
import { SCENARIOS, type Scenario } from "@adroit-app/fake-agent";
import type { Meta, StoryObj } from "@storybook/web-components-vite";
import { expect, waitFor } from "storybook/test";
import { type ChatArgs, frame, mount } from "./play.ts";

const meta: Meta<ChatArgs> = {
  title: "Chat/Scenarios",
  args: { pace: "end", openTools: false, ...SAFE_MARKDOWN },
  argTypes: {
    pace: { control: "inline-radio", options: ["end", "live"] },
    openTools: { control: "boolean" },
    rawHtml: { control: "inline-radio", options: ["escape", "filter", "allow"] },
    remoteImages: { control: "inline-radio", options: ["block", "load"] },
    localImages: { control: "inline-radio", options: ["block", "defer", "inline"] },
    highlight: { control: "inline-radio", options: ["off", "common", "all"] },
    math: { control: "boolean" },
    mermaid: { control: "boolean" },
    htmlEmbed: { control: "boolean" },
  },
};
export default meta;

type Story = StoryObj<ChatArgs>;

function scenario(id: string): Scenario {
  const found = SCENARIOS.find((s) => s.id === id);
  if (!found) throw new Error(`no scenario ${id}`);
  return found;
}

function story(id: string, args: Partial<ChatArgs> = {}): Story {
  const s = scenario(id);
  return {
    name: s.title,
    args,
    parameters: { docs: { description: { story: s.description } } },
    render: (all, { globals }) =>
      frame(mount(s, all, globals.theme === "light" ? "light" : "dark")),
  };
}

export const Empty = story("empty");
export const Reply = story("reply");
export const ManyTools = story("many-tools");
export const LongOutput = story("long-output", { openTools: true });
export const Edits = story("edits", { openTools: true });
export const Thinking: Story = {
  ...story("thinking"),
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    const root = () => chat.shadowRoot;
    await waitFor(() => expect(root()?.querySelector(".thinking .markdown-body li")).toBeTruthy());
    const colour = (el: Element | null | undefined) => (el ? getComputedStyle(el).color : "");
    const thinking = getComputedStyle(root()?.querySelector(".chat") as Element)
      .getPropertyValue("--thinking")
      .trim();
    const probe = document.createElement("span");
    probe.style.color = thinking;
    document.body.append(probe);
    const expected = getComputedStyle(probe).color;
    probe.remove();
    // Every part of the thinking is drawn in the thinking colour, unlike the reply.
    for (const selector of ["p", "strong", "em", "code", "li"]) {
      const el = root()?.querySelector(`.thinking .markdown-body ${selector}`);
      expect(colour(el), selector).toBe(expected);
    }
    const reply = root()?.querySelector(".message.agent .markdown-body p, .agent .markdown-body p");
    expect(colour(reply)).not.toBe(expected);
  },
};
export const Plan = story("plan");
export const Subagent = story("subagent");
export const Permission = story("permission");
export const Elicitation = story("elicitation");
export const ParallelAsks = story("parallel-asks");
export const Queued = story("queued");
export const Steer = story("steer");
export const Interrupted = story("interrupted");
export const Failed = story("failed");
export const Usage = story("usage");
export const LongConversation = story("long-conversation");
export const ToolKinds = story("tool-kinds", { openTools: true });

/** One scenario in both themes, side by side. */
export const BothThemes: StoryObj<ChatArgs & { scenario: string }> = {
  name: "Both themes",
  args: { scenario: "reply" },
  argTypes: { scenario: { control: "select", options: SCENARIOS.map((s) => s.id) } },
  render: ({ scenario: id, ...args }) =>
    frame(mount(scenario(id), args, "light"), mount(scenario(id), args, "dark")),
};

/** Thinking started folded, as a host can choose; a click on its header opens it. */
export const ThinkingFolded: Story = {
  name: "Thinking, folded",
  render: (args, { globals }) => {
    const chat = mount(scenario("thinking"), args, globals.theme === "light" ? "light" : "dark");
    chat.foldThinking = true;
    return frame(chat);
  },
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    const head = () => chat.shadowRoot?.querySelector<HTMLButtonElement>(".thinking-head");
    await waitFor(() => expect(head()).toBeTruthy());
    expect(chat.shadowRoot?.querySelector(".thinking .clamped")).toBeNull();
    head()?.click();
    await waitFor(() =>
      expect(chat.shadowRoot?.querySelector(".thinking .clamped")).not.toBeNull(),
    );
    head()?.click();
    await waitFor(() => expect(chat.shadowRoot?.querySelector(".thinking .clamped")).toBeNull());
  },
};
