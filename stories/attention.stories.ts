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

/**
 * While the agent works, a faint light runs round the composer's border, and
 * no line at the transcript's end says so again.
 */
export const Working: Story = {
  render: render(working),
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    const root = () => chat.shadowRoot as ShadowRoot;
    await waitFor(() => expect(root().querySelector(".composer.busy")).not.toBeNull());
    const ring = root().querySelector(".composer > .orbit") as HTMLElement;
    const light = ring.firstElementChild as HTMLElement;
    expect(getComputedStyle(light).animationName).toBe("orbit");
    // Turned, it still covers the whole border: no side is shorter than the card's diagonal.
    const diagonal = Math.hypot(ring.offsetWidth, ring.offsetHeight);
    expect(Math.min(light.offsetWidth, light.offsetHeight)).toBeGreaterThanOrEqual(
      Math.floor(diagonal),
    );
    // It takes no press meant for the composer under it.
    expect(getComputedStyle(ring).pointerEvents).toBe("none");
    expect(root().querySelector(".composer.awaiting")).toBeNull();
    expect(root().querySelector(".working")).toBeNull();
  },
};

/**
 * The agent has finished and the next move is the user's: the composer's
 * border breathes grey, a halo coming and going.
 */
export const YourTurn: Story = {
  render: render(SCENARIOS.find((s) => s.id === "reply") as Scenario),
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    const root = () => chat.shadowRoot as ShadowRoot;
    await waitFor(() => expect(root().querySelector(".message.agent")).not.toBeNull());
    await waitFor(() => expect(chat.working).toBe(false));
    expect(root().querySelector(".composer.busy")).toBeNull();
    await waitFor(() => expect(root().querySelector(".composer.awaiting")).not.toBeNull());
    const composer = getComputedStyle(root().querySelector(".composer") as Element, "::after");
    expect(composer.animationName).toBe("breathe");
    // Grey, the text's own colour, not the yellow of an ask.
    expect(composer.getPropertyValue("--breathe")).toBe(composer.getPropertyValue("--text-2"));
  },
};

/** A compaction under way is drawn as the line it will leave, glowing and dimming. */
export const Compacting: Story = {
  render: render({
    id: "compacting",
    title: "Compacting",
    description: "The agent compacts its context in the middle of a turn.",
    steps: [
      { type: "user", text: "What does the parser do?" },
      { type: "start" },
      {
        type: "say",
        text: "It turns the config file into the typed settings the server starts from.",
      },
      {
        type: "update",
        update: { sessionUpdate: "compaction_update", compactionId: "c1", status: "in_progress" },
      },
    ],
  }),
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    const root = () => chat.shadowRoot as ShadowRoot;
    await waitFor(() => expect(root().querySelector(".compacting")).not.toBeNull());
    const compacting = root().querySelector(".compacting") as Element;
    expect(compacting.textContent?.trim()).toBe("Compacting the context");
    expect(getComputedStyle(compacting, "::before").animationName).toBe("glow");
    // Nothing is folded until it is done.
    expect(root().querySelector(".message.user")).not.toBeNull();
    // The reply still streaming ends in its text, with no caret after it.
    expect(root().querySelector(".streaming")).toBeNull();
  },
};

/** A permission the agent waits on breathes in yellow where it is answered. */
export const NeedsYou: Story = {
  render: render(SCENARIOS.find((s) => s.id === "permission") as Scenario),
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    const root = () => chat.shadowRoot as ShadowRoot;
    await waitFor(() => expect(root().querySelector(".ask.asking")).not.toBeNull());
    const ask = getComputedStyle(root().querySelector(".ask.asking") as Element, "::after");
    expect(ask.animationName).toBe("breathe");
    expect(ask.animationIterationCount).toBe("infinite");
    expect(root().querySelector(".composer.awaiting")).toBeNull();
    expect(root().querySelector(".working")).toBeNull();
  },
};
