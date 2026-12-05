import { SAFE_MARKDOWN } from "@adroit-app/chat-ui";
import { SCENARIOS, type Scenario } from "@adroit-app/fake-agent";
import type { Meta, StoryObj } from "@storybook/web-components-vite";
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
export const Thinking = story("thinking");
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
