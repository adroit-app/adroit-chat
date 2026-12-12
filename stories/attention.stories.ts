import { type AdroitChat, SAFE_MARKDOWN } from "@adroit-app/chat-ui";
import { SCENARIOS, type Scenario } from "@adroit-app/fake-agent";
import type { Meta, StoryObj } from "@storybook/web-components-vite";
import { expect, waitFor } from "storybook/test";
import { CHAT_ARG_TYPES, type ChatArgs, frame, mount } from "./play.ts";

/** Where the eye is drawn: to work under way in blue, to what waits on the user in yellow. */
const meta: Meta<ChatArgs> = {
  title: "Chat/Attention",
  args: { pace: "end", openTools: false, ...SAFE_MARKDOWN },
  argTypes: CHAT_ARG_TYPES,
};
export default meta;

type Story = StoryObj<ChatArgs>;

const working: Scenario = {
  id: "working",
  title: "Working",
  description: "A turn under way, a command still running.",
  steps: [
    { type: "user", text: "Clean the build and run the session tests." },
    { type: "start" },
    { type: "say", text: "Removing the old build first, then the tests." },
    {
      type: "tool",
      title: "`npm test -- session`",
      kind: "execute",
      input: { command: "npm test -- session" },
      open: true,
    },
  ],
};

function render(scenario: Scenario): Story["render"] {
  return (args, { globals }) =>
    frame(mount(scenario, args, globals.theme === "light" ? "light" : "dark"));
}

/** While the agent works, a faint light runs round the composer's border. */
export const Working: Story = {
  render: render(working),
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    const root = () => chat.shadowRoot as ShadowRoot;
    await waitFor(() => expect(root().querySelector(".composer.busy")).not.toBeNull());
    const ring = getComputedStyle(root().querySelector(".composer") as Element, "::before");
    expect(ring.animationName).toBe("orbit");
    // Registered, the angle computes to an angle and can be animated; unregistered it would not.
    expect(ring.getPropertyValue("--orbit").trim()).toBe("0deg");
  },
};

/** Nothing under way: the composer's border stays still. */
export const NotWorking: Story = {
  render: render(SCENARIOS.find((s) => s.id === "reply") as Scenario),
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    const root = () => chat.shadowRoot as ShadowRoot;
    await waitFor(() => expect(root().querySelector(".message.agent")).not.toBeNull());
    await waitFor(() => expect(chat.working).toBe(false));
    expect(root().querySelector(".composer.busy")).toBeNull();
  },
};

/** A permission the agent waits on breathes in yellow where it is answered. */
export const NeedsYou: Story = {
  render: render(SCENARIOS.find((s) => s.id === "permission") as Scenario),
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    const root = () => chat.shadowRoot as ShadowRoot;
    await waitFor(() => expect(root().querySelector(".ask.asking")).not.toBeNull());
    const ask = getComputedStyle(root().querySelector(".ask.asking") as Element);
    expect(ask.animationName).toBe("breathe");
    expect(ask.animationIterationCount).toBe("infinite");
  },
};
