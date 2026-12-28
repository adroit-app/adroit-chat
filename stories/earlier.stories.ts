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
    await waitFor(() => expect(drawn(canvasElement, `Answer ${RUNS * RUN}.`)).toBe(true));
    await chat.updateComplete;
    await painted();
    expect(first.isConnected).toBe(true);
    expect(Math.abs(first.getBoundingClientRect().top - before)).toBeLessThan(1);
    nothingNew(root);
    // What came is less than is kept ahead of the reader: the run before it is asked for already.
    await waitFor(() => expect(agent.asked).toBe(2));
    expect(Math.abs(first.getBoundingClientRect().top - before)).toBeLessThan(1);
    agent.release();
    await waitFor(async () => {
      scrolled(scrollerOf(canvasElement), 0);
      await painted();
      expect(drawn(canvasElement, "Question 1.")).toBe(true);
    });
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

/** Runs of history the host holds in the conversation read back with the keys. */
const LONG_RUNS = 36;
/** Exchanges in each of those runs: long ones, so a run holds few. */
const LONG_RUN = 4;

/** What an agent's work leaves in the log: a thought, a few tools, and an answer longer than the view now and then. */
const worked = (sessionId: string, n: number): UpdateSessionNotification[] => {
  const paragraph = `Exchange ${n} looked at **how the view is kept**, in \`follow.ts\` and in [the spec](docs/spec.md), and what it costs. `;
  const answer = [
    `## Answer ${n}`,
    paragraph.repeat(3),
    `- ${paragraph}\n- ${paragraph}\n- ${paragraph}`,
    `\`\`\`ts\n${`export const kept${n} = (top: number): number => top + ${n};\n`.repeat(8)}\`\`\``,
    "| Part | Height |\n| --- | --- |\n| first | 12 |\n| second | 24 |",
    ...(n % 5 === 0 ? Array.from({ length: 12 }, () => paragraph.repeat(4)) : []),
    `The end of answer ${n}.`,
  ].join("\n\n");
  return [
    {
      sessionUpdate: "user_message_chunk",
      messageId: `u${n}`,
      content: { type: "text", text: `Question ${n}.` },
    },
    { sessionUpdate: "state_update", state: "running" },
    ...Array.from({ length: 3 }, (_, i) => ({
      sessionUpdate: "tool_call_update",
      toolCallId: `t${n}.${i}`,
      title: `rg kept${n}.${i}`,
      kind: "execute",
      status: "completed",
      content: [{ type: "content", content: { type: "text", text: `kept${n}.${i}\n`.repeat(20) } }],
    })),
    {
      sessionUpdate: "agent_message_chunk",
      messageId: `a${n}`,
      content: { type: "text", text: answer },
    },
    { sessionUpdate: "state_update", state: "idle", stopReason: "end_turn" },
  ].map((update) => ({ sessionId, update }) as unknown as UpdateSessionNotification);
};

/** A fake agent whose host tells runs of worked exchanges, each a moment after it is asked for. */
class WorkedAgent extends FakeAgent {
  #runs = LONG_RUNS;
  asked = 0;

  async earlier(): Promise<EarlierHistory> {
    this.asked++;
    const run = this.#runs--;
    await new Promise((resolve) => setTimeout(resolve, 120));
    const updates = Array.from({ length: LONG_RUN }, (_, i) =>
      worked(this.sessionId, (run - 1) * LONG_RUN + i + 1),
    ).flat();
    return { updates, more: run > 1 };
  }
}

/** A Chat whose host told the end of a long conversation of worked exchanges, and holds the rest. */
const workedChat = (args: ChatArgs, theme: "light" | "dark"): HTMLElement => {
  const { pace: _, openTools, ...markdown } = args;
  const chat = document.createElement("adroit-chat");
  chat.theme = theme;
  chat.markdown = markdown;
  chat.openTools = openTools;
  chat.style.height = "100%";
  const agent = new WorkedAgent({ pace: "instant" });
  chat.connection = agent;
  const live = Array.from({ length: RUN }, (_, i) =>
    worked(agent.sessionId, LONG_RUNS * LONG_RUN + i + 1),
  )
    .flat()
    .map(({ update }): Step => ({ type: "update", update }) as Step);
  void chat.updateComplete.then(() => agent.play(live));
  return frame(chat);
};

/**
 * A long conversation of worked exchanges, read back with the transcript's
 * keys: each press moves what is read by a few lines at most, through an
 * answer longer than the view as from row to row, also while rows are drawn
 * above it, and what the host holds is there before the reader is.
 */
export const ReadBackWithKeys: Story = {
  name: "Earlier history read back with the keys",
  render: (args, { globals }) => workedChat(args, themeOf(globals)),
  play: async ({ canvasElement }) => {
    const chat = chatOf(canvasElement);
    const agent = chat.connection as WorkedAgent;
    const scroller = scrollerOf(canvasElement);
    const last = LONG_RUNS * LONG_RUN + RUN;
    await waitFor(() => expect(drawn(canvasElement, `The end of answer ${last}.`)).toBe(true));
    await settled();
    expect(agent.asked).toBe(0);
    // Followed to its end, the transcript scrolled by itself: only a reader's scrolling shows its bar.
    expect(scroller.scrollTop).toBeGreaterThan(0);
    expect(scroller.hasAttribute("data-scrolling")).toBe(false);
    chat.focusTranscript();
    const back = () =>
      scroller.dispatchEvent(
        new KeyboardEvent("keydown", { key: "k", bubbles: true, composed: true, cancelable: true }),
      );
    const topOf = (row: HTMLElement) =>
      row.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
    const inView = () =>
      rows(canvasElement).find((row) => topOf(row) + row.offsetHeight > 40) as HTMLElement;
    const FEW_LINES = 100;

    // A key pressed as soon as rows are drawn above, before the view is made up for them.
    let raced = 0;
    let read = inView();
    let readTop = topOf(read);
    const watcher = new MutationObserver((changes) => {
      if (!changes.some((change) => change.addedNodes.length > 0) || !read.isConnected) return;
      back();
      raced++;
    });
    watcher.observe(rootOf(canvasElement).querySelector(".parts-inner") as HTMLElement, {
      childList: true,
    });
    back();
    await painted();
    for (let press = 0; press < 150; press++) {
      read = inView();
      readTop = topOf(read);
      const was = raced;
      back();
      await painted();
      const moved = topOf(read) - readTop;
      expect(moved).toBeGreaterThan(0);
      expect(moved).toBeLessThan(FEW_LINES * (1 + raced - was));
    }
    watcher.disconnect();
    expect(scroller.hasAttribute("data-scrolling")).toBe(true);
    expect(raced).toBeGreaterThan(0);
    // Read ahead, but only so far.
    expect(agent.asked).toBeGreaterThan(0);
    await settled();
    const asked = agent.asked;
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(agent.asked).toBe(asked);
    expect(asked).toBeLessThan(LONG_RUNS / 2);
    nothingNew(rootOf(canvasElement));

    // Back at the end, the same for every screenshot.
    chat.transcript.last();
    await waitFor(() => expect(scroller.hasAttribute("data-scrolling")).toBe(false), {
      timeout: 2000,
    });
  },
};

/**
 * The same conversation flicked back by touch. The view is moved as iOS
 * moves it: by its own momentum, which goes on from where it was whatever
 * `scrollTop` was written meanwhile. The reader goes as far as the flick
 * carries them and no further, and once the view rests, earlier rows are
 * drawn above without moving what is read.
 */
export const ReadBackByTouch: Story = {
  name: "Earlier history read back by touch",
  render: (args, { globals }) => workedChat(args, themeOf(globals)),
  play: async ({ canvasElement }) => {
    const chat = chatOf(canvasElement);
    const scroller = scrollerOf(canvasElement);
    const last = LONG_RUNS * LONG_RUN + RUN;
    await waitFor(() => expect(drawn(canvasElement, `The end of answer ${last}.`)).toBe(true));
    await settled();

    const touch = (type: string, on: boolean) => {
      const finger = new Touch({ identifier: 1, target: scroller });
      scroller.dispatchEvent(
        new TouchEvent(type, {
          changedTouches: [finger],
          touches: on ? [finger] : [],
          bubbles: true,
          composed: true,
        }),
      );
    };
    const STEP = 40;
    /** Flicks from `from` up to `to`, a step a frame, the finger lifted after the first few. */
    const flick = async (from: number, to: number) => {
      touch("touchstart", true);
      let at = from;
      for (let n = 0; at > to; n++) {
        if (n === 5) touch("touchend", false);
        at = Math.max(to, at - STEP);
        scroller.scrollTop = at;
        await frameDone();
      }
    };
    const topOf = (row: HTMLElement) =>
      row.getBoundingClientRect().top - scroller.getBoundingClientRect().top;

    // Near the first row drawn, where rows above are wanted, but far enough to go on.
    const near = 2 * scroller.clientHeight;
    const first = rows(canvasElement)[0] as HTMLElement;
    const before = rows(canvasElement).length;
    await flick(near + 10 * STEP, near - 10 * STEP);
    expect(rows(canvasElement).length).toBe(before);
    expect(scroller.scrollTop).toBe(near - 10 * STEP);

    // At rest: rows are drawn above, and what is read stays where it was.
    const read = rows(canvasElement).find((row) => topOf(row) + row.offsetHeight > 0);
    const readTop = topOf(read as HTMLElement);
    await waitFor(() => expect(rows(canvasElement)[0]).not.toBe(first));
    await settled();
    expect(Math.abs(topOf(read as HTMLElement) - readTop)).toBeLessThan(1);
    expect(scroller.scrollTop).toBeGreaterThan(near);
    nothingNew(rootOf(canvasElement));

    // Back at the end, the same for every screenshot.
    chat.transcript.last();
    await waitFor(() => expect(scroller.hasAttribute("data-scrolling")).toBe(false), {
      timeout: 2000,
    });
  },
};
