import { SAFE_MARKDOWN } from "@adroit-app/chat-ui";
import { V1_SCENARIOS, type V1Scenario } from "@adroit-app/fake-agent";
import type { Meta, StoryObj } from "@storybook/web-components-vite";
import { type ChatArgs, frame, mountV1 } from "./play.ts";

const meta: Meta<ChatArgs> = {
  title: "Chat/ACP v1",
  args: { pace: "end", openTools: false, ...SAFE_MARKDOWN },
  argTypes: { pace: { control: "inline-radio", options: ["end", "live"] } },
};
export default meta;

type Story = StoryObj<ChatArgs>;

function story(id: string): Story {
  const s = V1_SCENARIOS.find((v) => v.id === id) as V1Scenario;
  return {
    name: s.title,
    parameters: { docs: { description: { story: s.description } } },
    render: (args, { globals }) =>
      frame(mountV1(s, args, globals.theme === "light" ? "light" : "dark")),
  };
}

export const AdapterQueue = story("v1-adapter-queue");
export const PlainQueue = story("v1-plain-queue");
export const ThoughtTally = story("v1-thought-tally");
