import { type AdroitChat, SAFE_MARKDOWN } from "@adroit-app/chat-ui";
import { FakeAgent, type Scenario, type Step } from "@adroit-app/fake-agent";
import type { Meta, StoryObj } from "@storybook/web-components-vite";
import { expect, waitFor } from "storybook/test";
import { CHAT_ARG_TYPES, type ChatArgs, frame, mount } from "./play.ts";

const meta: Meta<ChatArgs> = {
  title: "Chat/Reading back",
  args: { pace: "end", openTools: false, ...SAFE_MARKDOWN },
  argTypes: CHAT_ARG_TYPES,
};
export default meta;

type Story = StoryObj<ChatArgs>;

const EXCHANGES = 50;

const PARAGRAPH = "What the agent writes, long enough to take a line or two of the view. ".repeat(
  3,
);

const WORKING: Scenario = {
  id: "reading-back",
  title: "Reading back",
  description: "A conversation read back while the agent works.",
  steps: [
    ...Array.from({ length: EXCHANGES }, (_, n): Step[] => [
      { type: "user", text: `Question ${n + 1}.` },
      { type: "start" },
      { type: "say", text: `Answer ${n + 1}.\n\n${PARAGRAPH}` },
      { type: "stop" },
    ]).flat(),
    { type: "user", text: "The last question." },
    { type: "start" },
  ],
};

/**
 * What an agent at work shows, a change at a time: the line that says it
 * thinks comes and goes, a thought opens, grows and folds, a tool runs, and
 * a reply grows.
 */
const ROUND: Step[] = [
  { type: "activity", activity: { type: "thinking" } },
  { type: "say", thought: true, text: `${PARAGRAPH}\n\n`.repeat(4) },
  { type: "tool", title: "rg follow", kind: "execute", output: "follow.ts" },
  { type: "activity", activity: { type: "thinking" } },
  { type: "tool", title: "rg scroll", kind: "execute", output: "scroll.ts" },
  { type: "say", text: PARAGRAPH },
  { type: "activity", activity: null },
];

const chatOf = (canvas: HTMLElement) => canvas.querySelector("adroit-chat") as AdroitChat;
const rootOf = (canvas: HTMLElement) => chatOf(canvas).shadowRoot as ShadowRoot;
const scrollerOf = (canvas: HTMLElement) => rootOf(canvas).querySelector(".parts") as HTMLElement;
const rows = (canvas: HTMLElement) => [
  ...rootOf(canvas).querySelectorAll<HTMLElement>(".parts-inner > .part"),
];

/** Resolves once what was changed has been painted: a frame's observers run after its callbacks. */
const painted = () =>
  new Promise<void>((resolve) => requestAnimationFrame(() => setTimeout(resolve)));

const settled = async () => {
  for (let i = 0; i < 10; i++) await painted();
};

const ready = async (canvas: HTMLElement) => {
  await waitFor(() => expect(rows(canvas).at(-1)?.textContent).toContain("The last question."));
  await chatOf(canvas).updateComplete;
  await settled();
};

const fromEnd = (scroller: HTMLElement) =>
  scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop;

const topOf = (element: Element) => element.getBoundingClientRect().top;

/** The finished rows in view, which nothing the agent does now belongs above. */
const read = (canvas: HTMLElement) => {
  const view = scrollerOf(canvas).getBoundingClientRect();
  const all = rows(canvas);
  const end = all.findIndex((row) => row.textContent?.includes("The last question."));
  return all.slice(0, end).filter((row) => topOf(row) >= view.top && topOf(row) < view.bottom);
};

/** How far, at each of `steps`, what is read moved on the screen beyond the `by` it was scrolled. */
const moves = async (canvas: HTMLElement, steps: Step[], by = 0): Promise<number[]> => {
  const agent = chatOf(canvas).connection as FakeAgent;
  const scroller = scrollerOf(canvas);
  const moved: number[] = [];
  for (const step of steps) {
    const before = read(canvas).map((row) => ({ row, top: topOf(row) }));
    if (by !== 0) scroller.scrollBy({ top: -by });
    await agent.play([step]);
    await painted();
    const each = before.map(({ row, top }) => (row.isConnected ? topOf(row) - top - by : Infinity));
    expect(each.length).toBeGreaterThan(0);
    moved.push(Math.round(each.reduce((a, b) => (Math.abs(b) > Math.abs(a) ? b : a)) * 10) / 10);
  }
  return moved;
};

const expectStill = (moved: number[], where: string) =>
  expect(
    moved.filter((by) => Math.abs(by) > 1),
    `${where}: moved ${moved.join(" ")}`,
  ).toEqual([]);

const story = (name: string, play: (canvas: HTMLElement) => Promise<void>): Story => ({
  name,
  render: (args, { globals }) =>
    frame(mount(WORKING, args, globals.theme === "light" ? "light" : "dark")),
  play: async ({ canvasElement }) => {
    await ready(canvasElement);
    await play(canvasElement);
  },
});

/** A reader at rest `up` pixels above the end, while the agent works for a few rounds. */
const resting = (up: number) => async (canvas: HTMLElement) => {
  const scroller = scrollerOf(canvas);
  const agent = chatOf(canvas).connection as FakeAgent;
  // A thought is open at the end when the reader leaves it, to fold under them.
  await agent.play(ROUND.slice(0, 2));
  await settled();
  expect(fromEnd(scroller)).toBeLessThanOrEqual(1);
  scroller.scrollBy({ top: -up });
  await settled();
  expectStill(await moves(canvas, [...ROUND.slice(2), ...ROUND, ...ROUND]), `${up}px up`);
};

/** Far up, nothing of what comes and goes at the end is in view. */
export const RestingFarUp: Story = story("Resting far up", resting(2000));

/** Just above the end, what goes from it leaves less below the view than the view needs. */
export const RestingNearTheEnd: Story = story("Resting just above the end", resting(100));

/** A nudge away from the end leaves it, however small. */
export const RestingANudgeUp: Story = story("Resting a nudge above the end", resting(20));

/** A nudge that comes right after output was drawn, before the next frame, leaves the end as any other does. */
export const LeavingAsOutputComes: Story = story(
  "Leaving the end as output comes",
  async (canvas) => {
    const chat = chatOf(canvas);
    const scroller = scrollerOf(canvas);
    // Drawn once, and drawn several times before the browser gets to anything else.
    for (const draws of [1, 3]) {
      chat.scrollToEnd();
      await settled();
      for (let n = 0; n < draws; n++) {
        await (chat.connection as FakeAgent).play([{ type: "say", text: `word ${draws}.${n} ` }]);
        await chat.updateComplete;
      }
      expect(rows(canvas).at(-1)?.textContent).toContain(`word ${draws}.${draws - 1}`);
      scroller.scrollBy({ top: -20 });
      await settled();
      expect(Math.round(fromEnd(scroller)), `${draws} draws`).toBeGreaterThanOrEqual(19);
    }
    expectStill(await moves(canvas, ROUND), "after leaving");
  },
);

/** Scrolled on slowly from the end, past earlier rows being drawn, the view moves by the scroll alone. */
export const ScrollingWhileWorking: Story = story(
  "Scrolling while the agent works",
  async (canvas) => {
    const steps = Array.from({ length: 6 }, () => ROUND).flat();
    expectStill(await moves(canvas, steps, 8), "scrolling");
    expectStill(await moves(canvas, steps.slice(0, 20), 120), "scrolling fast");
  },
);

/** Back down at the end, the newest output is followed again, and stays so whatever shrinks there. */
export const BackAtTheEnd: Story = story(
  "Back at the end while the agent works",
  async (canvas) => {
    const scroller = scrollerOf(canvas);
    const agent = chatOf(canvas).connection as FakeAgent;
    // The last row going away, as a prompt that could not be sent, is no new output.
    const last = document.createElement("div");
    last.className = "part";
    last.style.height = "30px";
    rootOf(canvas).querySelector(".parts-inner")?.append(last);
    await settled();
    scroller.scrollBy({ top: -300 });
    await settled();
    last.remove();
    await settled();
    expect(rootOf(canvas).querySelector(".jump-latest.on")).toBeNull();
    expect(rootOf(canvas).querySelector("[data-new-from]")).toBeNull();
    await agent.play(ROUND);
    await settled();
    expect(fromEnd(scroller)).toBeGreaterThan(100);
    expect(rootOf(canvas).querySelector(".jump-latest.on")).not.toBeNull();

    scroller.scrollTop = scroller.scrollHeight;
    await settled();
    expect(rootOf(canvas).querySelector(".jump-latest.on")).toBeNull();
    const away: number[] = [];
    for (const step of [...ROUND, ...ROUND]) {
      await agent.play([step]);
      await painted();
      away.push(Math.round(fromEnd(scroller)));
    }
    expect(Math.max(...away), `from the end: ${away.join(" ")}`).toBeLessThanOrEqual(1);
  },
);

/** What folded under the reader left no more to scroll down through: scrolling down still goes back to the end. */
export const DownFromWhatFolded: Story = story(
  "Down to the end after it folded",
  async (canvas) => {
    const scroller = scrollerOf(canvas);
    const agent = chatOf(canvas).connection as FakeAgent;
    await agent.play(ROUND.slice(0, 2));
    await settled();
    scroller.scrollBy({ top: -40 });
    await settled();
    await agent.play(ROUND.slice(2, 3));
    await settled();
    scroller.scrollBy({ top: 40 });
    await settled();
    const inner = rootOf(canvas).querySelector(".parts-inner") as HTMLElement;
    const bottom = () =>
      scroller.getBoundingClientRect().bottom - inner.getBoundingClientRect().bottom;
    expect(bottom()).toBeLessThan(40);
    await agent.play(ROUND);
    await settled();
    expect(bottom()).toBeLessThan(40);
    expect(fromEnd(scroller)).toBeLessThanOrEqual(1);
  },
);

/** A thought read as it folds is gone from the view; what was read below it stays. */
export const ReadingWhatFolds: Story = story("Reading a thought as it folds", async (canvas) => {
  const scroller = scrollerOf(canvas);
  const agent = chatOf(canvas).connection as FakeAgent;
  await agent.play([
    { type: "say", thought: true, text: `${PARAGRAPH}\n\n`.repeat(30) },
    { type: "activity", activity: { type: "thinking" } },
  ]);
  await settled();
  scroller.scrollBy({ top: -200 });
  await settled();
  await agent.play([{ type: "say", text: `${PARAGRAPH}\n\n`.repeat(30) }]);
  await settled();
  // The thought's head, all that is left of it, is at the top, with what comes after it below.
  const thought = rows(canvas).findLast((row) => row.matches(".thinking")) as HTMLElement;
  expect(thought.matches(".open")).toBe(false);
  expect(Math.abs(topOf(thought) - topOf(scroller))).toBeLessThanOrEqual(1);
  const at = topOf(thought);
  await agent.play(ROUND);
  await settled();
  expect(Math.abs(topOf(thought) - at)).toBeLessThanOrEqual(1);
});

/** The mark of a step under way turns in its place: read at the top of the view, it moves nothing. */
export const ReadingWhatRuns: Story = story("Reading from a step under way", async (canvas) => {
  const scroller = scrollerOf(canvas);
  const agent = chatOf(canvas).connection as FakeAgent;
  await agent.play([
    { type: "tool", title: "under way", kind: "execute", open: true },
    { type: "say", text: `${PARAGRAPH}\n\n`.repeat(30) },
  ]);
  await settled();
  const step = rows(canvas).find((row) => row.textContent?.includes("under way")) as HTMLElement;
  scroller.scrollBy({ top: topOf(step) - topOf(scroller) + 4 });
  await settled();
  const at = topOf(step);
  const moved: number[] = [];
  for (let n = 0; n < 40; n++) {
    await agent.play([{ type: "activity", activity: n % 2 ? null : { type: "thinking" } }]);
    await painted();
    moved.push(Math.round((topOf(step) - at) * 10) / 10);
  }
  expect(
    moved.filter((by) => by !== 0),
    `moved ${moved.join(" ")}`,
  ).toEqual([]);
});

/** A draft growing and shrinking under the keys resizes the view above it, which stays at the end. */
export const DraftAtTheEnd: Story = story("Writing a draft at the end", async (canvas) => {
  const scroller = scrollerOf(canvas);
  const agent = chatOf(canvas).connection as FakeAgent;
  const area = rootOf(canvas).querySelector(".draft textarea") as HTMLTextAreaElement;
  for (const draft of ["one\ntwo\nthree\nfour\nfive", "one\ntwo\nthree\nfour", "one\ntwo", ""]) {
    area.value = draft;
    area.dispatchEvent(new InputEvent("input", { bubbles: true, composed: true }));
    await settled();
    await agent.play([{ type: "say", text: PARAGRAPH }]);
    await settled();
    expect(fromEnd(scroller), `after ${JSON.stringify(draft)}`).toBeLessThanOrEqual(1);
  }
});

/** Another session taken up by the Chat is followed from its own end, wherever the last one was read. */
export const AnotherSession: Story = story("Another session while reading back", async (canvas) => {
  const scroller = scrollerOf(canvas);
  const chat = chatOf(canvas);
  await (chat.connection as FakeAgent).play(ROUND);
  await settled();
  scroller.scrollBy({ top: -300 });
  await settled();

  const agent = new FakeAgent({ pace: "instant" });
  chat.connection = agent;
  await chat.updateComplete;
  await agent.play([
    { type: "user", text: "Another question." },
    { type: "start" },
    { type: "say", text: "Another answer." },
  ]);
  await settled();
  const view = scroller.getBoundingClientRect();
  expect(rows(canvas).at(-1)?.textContent).toContain("Another answer.");
  expect(topOf(rows(canvas)[0] as HTMLElement)).toBeGreaterThanOrEqual(view.top);
  expect(rootOf(canvas).querySelector(".jump-latest.on")).toBeNull();
  await agent.play(Array.from({ length: 10 }, () => ROUND).flat());
  await settled();
  expect(scroller.scrollTop).toBeGreaterThan(0);
  expect(fromEnd(scroller)).toBeLessThanOrEqual(1);
});
