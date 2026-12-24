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
/** Long enough for whatever would ask again to have done so. */
const settled = async () => {
  for (let i = 0; i < 10; i++) await frameDone();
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
    // The view was moved past what came in above: no more is asked for until it is read back to.
    await settled();
    expect(agent.asked).toBe(1);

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

/** What the host tells of the compaction that folds everything before it. */
const compaction: Extract<Step, { type: "update" }>["update"] = {
  sessionUpdate: "compaction_update",
  compactionId: "c1",
  status: "completed",
  summary: [{ type: "text", text: "The questions so far were answered." }],
};

/** Pages of earlier history the compaction folds, an exchange in each. */
const FOLDED = 5;

/**
 * A fake agent whose host holds, before what it tells live, only what the
 * compaction told live folds, so no page of it adds a row. Each page is told
 * at once, unless the story holds it.
 */
class CompactedAgent extends FakeAgent {
  asked = 0;
  /** The page to fail once, by how many were told before it. */
  failAt: number | null = null;
  /** What every page asked for waits on, while there is one. */
  held: Promise<void> | null = null;
  #told = 0;

  async earlier(): Promise<EarlierHistory> {
    this.asked++;
    await this.held;
    if (this.#told === this.failAt) {
      this.failAt = null;
      throw new Error("The log could not be read.");
    }
    this.#told++;
    return {
      updates: logged(this.sessionId, FOLDED - this.#told + 1),
      more: this.#told < FOLDED,
    };
  }
}

/** A Chat whose host told a compaction and `exchanges` exchanges after it. */
const compactedChat = (
  args: ChatArgs,
  theme: "light" | "dark",
  exchanges: number,
  prepare: (chat: AdroitChat, agent: CompactedAgent) => void = () => {},
): HTMLElement => {
  const { pace, openTools, ...markdown } = args;
  const chat = document.createElement("adroit-chat");
  chat.theme = theme;
  chat.markdown = markdown;
  chat.openTools = openTools;
  chat.style.height = "100%";
  const agent = new CompactedAgent({ pace: pace === "live" ? "live" : "instant" });
  prepare(chat, agent);
  chat.connection = agent;
  const live: Step[] = [
    { type: "update", update: compaction },
    ...Array.from({ length: exchanges }, (_, n) => exchange(FOLDED + n + 1)).flat(),
  ];
  void chat.updateComplete.then(() => agent.play(live));
  return frame(chat);
};

const themeOf = (globals: Record<string, unknown>) =>
  globals.theme === "light" ? "light" : "dark";

/**
 * Earlier history that all folds into the compaction shown first: a reader
 * who went to the top once and stays there is told page after page until the
 * conversation's start, though none of them moves the view. A page that
 * fails is not asked for again until the reader tries again.
 */
export const FoldedAway: Story = {
  name: "Earlier history folded away",
  render: (args, { globals }) =>
    compactedChat(args, themeOf(globals), RUN, (_, agent) => {
      agent.failAt = 2;
    }),
  play: async ({ canvasElement }) => {
    const chat = chatOf(canvasElement);
    const root = rootOf(canvasElement);
    const agent = chat.connection as CompactedAgent;
    await waitFor(() => expect(drawn(canvasElement, `Answer ${FOLDED + RUN}.`)).toBe(true));
    await settled();
    expect(agent.asked).toBe(0);

    scrolled(scrollerOf(canvasElement), 0);
    await waitFor(() => expect(root.querySelector(".earlier-error")).not.toBeNull());
    await settled();
    expect(agent.asked).toBe(3);

    (root.querySelector(".earlier-error .retry") as HTMLElement).click();
    await waitFor(() => expect(root.querySelector(".earlier.start")).not.toBeNull());
    await settled();
    expect(agent.asked).toBe(FOLDED + 1);
    nothingNew(root);
  },
};

/**
 * A conversation too short to fill the view, whose earlier history folds
 * away as well: it is read to its start without a scroll, which the view
 * has no room for. A Chat not shown reads none of it.
 */
export const NotFilled: Story = {
  name: "Earlier history in a view not filled",
  render: (args, { globals }) =>
    compactedChat(args, themeOf(globals), 1, (chat) => {
      chat.style.display = "none";
    }),
  play: async ({ canvasElement }) => {
    const chat = chatOf(canvasElement);
    const root = rootOf(canvasElement);
    const agent = chat.connection as CompactedAgent;
    await waitFor(() => expect(drawn(canvasElement, `Answer ${FOLDED + 1}.`)).toBe(true));
    await settled();
    expect(agent.asked).toBe(0);

    let release = () => {};
    agent.held = new Promise((resolve) => {
      release = resolve;
    });
    chat.style.display = "";
    await waitFor(() => expect(root.querySelector(".earlier.loading")).not.toBeNull());
    await settled();
    expect(agent.asked).toBe(1);

    agent.held = null;
    release();
    await waitFor(() => expect(root.querySelector(".earlier.start")).not.toBeNull());
    expect(agent.asked).toBe(FOLDED);
    nothingNew(root);
  },
};

/**
 * A conversation taller than the view by less than counts as leaving its
 * end: a reader cannot scroll back from the end, so it is read to its start
 * as one that does not fill the view is.
 */
export const BarelyFilled: Story = {
  name: "Earlier history in a view barely filled",
  render: (args, { globals }) => compactedChat(args, themeOf(globals), 1),
  play: async ({ canvasElement }) => {
    const chat = chatOf(canvasElement);
    const root = rootOf(canvasElement);
    const agent = chat.connection as CompactedAgent;
    let release = () => {};
    agent.held = new Promise((resolve) => {
      release = resolve;
    });
    await waitFor(() => expect(drawn(canvasElement, `Answer ${FOLDED + 1}.`)).toBe(true));
    await waitFor(() => expect(root.querySelector(".earlier.loading")).not.toBeNull());
    await settled();

    // Shrunk until all but 16 pixels fit once the line that says it loads is gone.
    const scroller = scrollerOf(canvasElement);
    const inner = root.querySelector(".parts-inner") as HTMLElement;
    const line = root.querySelector(".earlier.loading") as HTMLElement;
    const lineHeight =
      (rows(canvasElement)[0] as HTMLElement).getBoundingClientRect().top -
      line.getBoundingClientRect().top;
    const content =
      inner.getBoundingClientRect().bottom -
      scroller.getBoundingClientRect().top +
      Number.parseFloat(getComputedStyle(scroller).paddingBottom);
    const spare = scroller.clientHeight - (content - lineHeight - 16);
    chat.style.height = `${chat.clientHeight - spare}px`;
    await settled();
    expect(scroller.scrollHeight - scroller.clientHeight - lineHeight).toBeGreaterThan(0);
    expect(scroller.scrollHeight - scroller.clientHeight - lineHeight).toBeLessThan(32);
    expect(agent.asked).toBe(1);

    agent.held = null;
    release();
    await waitFor(() => expect(root.querySelector(".earlier.start")).not.toBeNull());
    expect(agent.asked).toBe(FOLDED);
  },
};
