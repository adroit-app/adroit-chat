import type { EarlierHistory, UpdateSessionNotification } from "@adroit-app/chat-core";
import { type AdroitChat, SAFE_MARKDOWN } from "@adroit-app/chat-ui";
import { FakeAgent, type Step } from "@adroit-app/fake-agent";
import type { Meta, StoryObj } from "@storybook/web-components-vite";
import { expect, waitFor } from "storybook/test";
import { CHAT_ARG_TYPES, type ChatArgs, frame } from "./play.ts";

const meta: Meta<ChatArgs> = {
  title: "Chat/Earlier history",
  args: { pace: "end", openTools: false, ...SAFE_MARKDOWN },
  argTypes: CHAT_ARG_TYPES,
};
export default meta;

type Story = StoryObj<ChatArgs>;

/** Exchanges in each run of the earlier history, and in the part told live. */
const RUN = 20;
/** Runs of earlier history the host holds before what it tells live. */
const RUNS = 2;

const exchange = (n: number): Step[] => [
  { type: "user", text: `Question ${n}.` },
  { type: "start" },
  { type: "say", text: `Answer ${n}.` },
  { type: "stop" },
];

/** Exchange `n` as the host keeps it in its log. */
const logged = (sessionId: string, n: number): UpdateSessionNotification[] =>
  [
    {
      sessionUpdate: "user_message_chunk",
      messageId: `u${n}`,
      content: { type: "text", text: `Question ${n}.` },
    },
    { sessionUpdate: "state_update", state: "running" },
    {
      sessionUpdate: "agent_message_chunk",
      messageId: `a${n}`,
      content: { type: "text", text: `Answer ${n}.` },
    },
    { sessionUpdate: "state_update", state: "idle", stopReason: "end_turn" },
  ].map((update) => ({ sessionId, update }) as UpdateSessionNotification);

/**
 * A fake agent whose host tells the session's earlier history, a run of
 * exchanges at a time and latest first, each once the story lets it go.
 */
class LoggedAgent extends FakeAgent {
  #runs = RUNS;
  #release: (() => void) | null = null;
  asked = 0;

  earlier(): Promise<EarlierHistory> {
    this.asked++;
    const run = this.#runs--;
    return new Promise((resolve) => {
      this.#release = () => {
        const first = (run - 1) * RUN + 1;
        const updates = Array.from({ length: RUN }, (_, i) =>
          logged(this.sessionId, first + i),
        ).flat();
        resolve({ updates, more: run > 1 });
      };
    });
  }

  /** Tells the run asked for. */
  release(): void {
    this.#release?.();
    this.#release = null;
  }
}

const chatOf = (canvas: HTMLElement) => canvas.querySelector("adroit-chat") as AdroitChat;
const rootOf = (canvas: HTMLElement) => chatOf(canvas).shadowRoot as ShadowRoot;
const scrollerOf = (canvas: HTMLElement) => rootOf(canvas).querySelector(".parts") as HTMLElement;
const rows = (canvas: HTMLElement) => [
  ...rootOf(canvas).querySelectorAll<HTMLElement>(".parts-inner > .part"),
];
const drawn = (canvas: HTMLElement, text: string) =>
  rows(canvas).some((r) => r.textContent?.includes(text));
const frameDone = () => new Promise((resolve) => requestAnimationFrame(resolve));
const painted = async () => {
  await frameDone();
  await frameDone();
};
const scrolled = (scroller: HTMLElement, top: number) => {
  scroller.scrollTop = top;
  scroller.dispatchEvent(new Event("scroll"));
};

/** Nothing came at the end, so nothing may say it did. */
const nothingNew = (root: ShadowRoot) => {
  expect(root.querySelector(".jump-latest.on")).toBeNull();
  expect(root.querySelector("[data-new-from]")).toBeNull();
};

/** Scrolls to the top until the earlier history is asked for. */
const readBackToStart = async (canvas: HTMLElement, agent: LoggedAgent, asked: number) => {
  await waitFor(async () => {
    scrolled(scrollerOf(canvas), 0);
    await painted();
    expect(agent.asked).toBe(asked);
  });
};

/**
 * A host that told only the latest part of a session: read back to its
 * first row, the run before it is asked for, a line says it loads, and it
 * comes in above without moving what is read or being taken for new
 * output; at the conversation's start, a line says so, and nothing more is
 * asked for.
 */
export const EarlierHistoryStory: Story = {
  name: "Earlier history",
  render: (args, { globals }) => {
    const { pace, openTools, ...markdown } = args;
    const chat = document.createElement("adroit-chat");
    chat.theme = globals.theme === "light" ? "light" : "dark";
    chat.markdown = markdown;
    chat.openTools = openTools;
    chat.style.height = "100%";
    const agent = new LoggedAgent({ pace: pace === "live" ? "live" : "instant" });
    chat.connection = agent;
    const live = Array.from({ length: RUN }, (_, n) => exchange(RUNS * RUN + n + 1)).flat();
    void chat.updateComplete.then(() => agent.play(live));
    return frame(chat);
  },
  play: async ({ canvasElement }) => {
    const chat = chatOf(canvasElement);
    const root = rootOf(canvasElement);
    const agent = chat.connection as LoggedAgent;
    const last = (RUNS + 1) * RUN;
    await waitFor(() => expect(drawn(canvasElement, `Answer ${last}.`)).toBe(true));
    await chat.updateComplete;
    expect(agent.asked).toBe(0);

    await readBackToStart(canvasElement, agent, 1);
    await waitFor(() => expect(root.querySelector(".earlier.loading")).not.toBeNull());
    await painted();
    nothingNew(root);
    const first = rows(canvasElement)[0] as HTMLElement;
    expect(first.textContent).toContain(`Question ${RUNS * RUN + 1}.`);
    const before = first.getBoundingClientRect().top;

    agent.release();
    await waitFor(() =>
      expect(drawn(canvasElement, `Question ${(RUNS - 1) * RUN + 1}.`)).toBe(true),
    );
    await chat.updateComplete;
    await painted();
    expect(first.isConnected).toBe(true);
    expect(Math.abs(first.getBoundingClientRect().top - before)).toBeLessThan(1);
    expect(root.querySelector(".earlier.loading")).toBeNull();
    nothingNew(root);

    await readBackToStart(canvasElement, agent, 2);
    agent.release();
    await waitFor(() => expect(drawn(canvasElement, "Question 1.")).toBe(true));
    await waitFor(() => expect(root.querySelector(".earlier.start")).not.toBeNull());
    scrolled(scrollerOf(canvasElement), 0);
    await painted();
    expect(agent.asked).toBe(2);
    nothingNew(root);
  },
};
