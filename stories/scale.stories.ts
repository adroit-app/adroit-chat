import { type AdroitChat, SAFE_MARKDOWN } from "@adroit-app/chat-ui";
import { SCENARIOS } from "@adroit-app/fake-agent";
import type { Meta, StoryObj } from "@storybook/web-components-vite";
import { expect, waitFor } from "storybook/test";
import { CHAT_ARG_TYPES, type ChatArgs, frame, mount } from "./play.ts";

interface ScaleArgs extends ChatArgs {
  fontScale: number;
}

const meta: Meta<ScaleArgs> = {
  title: "Chat/Font scale",
  args: { pace: "end", openTools: true, ...SAFE_MARKDOWN, fontScale: 1 },
  argTypes: {
    ...CHAT_ARG_TYPES,
    fontScale: { control: { type: "range", min: 0.5, max: 2, step: 0.1 } },
  },
};
export default meta;

type Story = StoryObj<ScaleArgs>;

const mixed = SCENARIOS.find((s) => s.id === "mixed-turn");
if (!mixed) throw new Error("no scenario mixed-turn");

function scaled({ fontScale, ...args }: ScaleArgs, theme: "light" | "dark"): AdroitChat {
  const chat = mount(mixed as NonNullable<typeof mixed>, args, theme);
  chat.fontScale = fontScale;
  return chat;
}

/** The Chat at any scale the control sets, as a host's zoom sets `fontScale`. */
export const AnyScale: Story = {
  name: "Any scale",
  render: (args, { globals }) => frame(scaled(args, globals.theme === "light" ? "light" : "dark")),
};

/** Its text and the spacing around it, smaller: 80%. */
export const Smaller: Story = {
  name: "80%",
  args: { fontScale: 0.8 },
  render: AnyScale.render,
};

/** Its text and the spacing around it, larger: 150%. */
export const Larger: Story = {
  name: "150%",
  args: { fontScale: 1.5 },
  render: AnyScale.render,
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    await waitFor(() => expect(chat.shadowRoot?.querySelector(".message.agent")).not.toBeNull());
    const body = chat.shadowRoot?.querySelector(".message.agent .markdown-body") as Element;
    // 14px as designed.
    expect(Number.parseFloat(getComputedStyle(body).fontSize)).toBeCloseTo(14 * 1.5, 1);
  },
};
