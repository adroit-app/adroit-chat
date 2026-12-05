import { type AdroitChat, SAFE_MARKDOWN } from "@adroit-app/chat-ui";
import { V1_SCENARIOS, type V1Scenario } from "@adroit-app/fake-agent";
import type { Meta, StoryObj } from "@storybook/web-components-vite";
import { expect, waitFor } from "storybook/test";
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
export const ThinkingTokens: Story = {
  ...story("v1-thinking-tokens"),
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    await waitFor(() =>
      expect(chat.shadowRoot?.querySelector(".reply-meta")?.textContent).toContain(
        "640 thinking tokens",
      ),
    );
  },
};

export const ThoughtTally: Story = {
  ...story("v1-thought-tally"),
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    await waitFor(() =>
      expect(chat.shadowRoot?.querySelector(".head")?.textContent).toContain("9.1k in"),
    );
    // A count is no thinking to read: no block for it, and it goes under the turn's reply.
    expect(chat.shadowRoot?.querySelector(".thinking")).toBeNull();
    expect(chat.shadowRoot?.querySelector(".reply-meta")?.textContent).toContain(
      "2.3k thinking tokens",
    );
    expect(chat.shadowRoot?.querySelector(".head")?.textContent).not.toContain("thinking");
  },
};
