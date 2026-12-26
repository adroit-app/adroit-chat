import { textOf } from "@adroit-app/chat-core";
import { type AdroitChat, SAFE_MARKDOWN } from "@adroit-app/chat-ui";
import type { FakeAgent, Scenario, Step } from "@adroit-app/fake-agent";
import type { Meta, StoryObj } from "@storybook/web-components-vite";
import { expect, userEvent, waitFor } from "storybook/test";
import { CHAT_ARG_TYPES, type ChatArgs, frame, mount } from "./play.ts";

const meta: Meta<ChatArgs> = {
  title: "Chat/Long conversation",
  args: { pace: "end", openTools: false, ...SAFE_MARKDOWN },
  argTypes: CHAT_ARG_TYPES,
};
export default meta;

type Story = StoryObj<ChatArgs>;

/** A question and its answer, each told apart by its number. */
const exchange = (n: number): Step[] => [
  { type: "user", text: `Question ${n}.` },
  { type: "start" },
  { type: "say", text: `Answer ${n}.` },
  { type: "stop" },
];

const EXCHANGES = 120;

const LONG: Scenario = {
  id: "long",
  title: "A long conversation",
  description: "More questions and answers than are drawn at once.",
  steps: Array.from({ length: EXCHANGES }, (_, n) => exchange(n + 1)).flat(),
};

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

/**
 * Only the end of a long conversation is drawn. Scrolled back up, earlier
 * rows are drawn above without moving what is read, and are not taken for
 * new output; `scrollToStart()` draws them all; back at the end, the next
 * output lets go of them.
 */
export const LongConversation: Story = {
  name: "Long conversation",
  render: (args, { globals }) =>
    frame(mount(LONG, args, globals.theme === "light" ? "light" : "dark")),
  play: async ({ canvasElement }) => {
    const chat = chatOf(canvasElement);
    const root = rootOf(canvasElement);
    const scroller = scrollerOf(canvasElement);
    await waitFor(() => expect(drawn(canvasElement, `Answer ${EXCHANGES}.`)).toBe(true));
    await chat.updateComplete;
    const atFirst = rows(canvasElement).length;
    expect(atFirst).toBeLessThan(EXCHANGES * 2);
    expect(drawn(canvasElement, "Question 1.")).toBe(false);

    // Read further up, what comes at the end takes no row from the reader.
    scrolled(scroller, scroller.scrollHeight / 2);
    // The rows drawn ahead of the reader come first.
    for (let i = 0; i < 10; i++) await painted();
    const first = rows(canvasElement)[0] as HTMLElement;
    await (chat.connection as FakeAgent).play(exchange(EXCHANGES + 1));
    await waitFor(() => expect(drawn(canvasElement, `Answer ${EXCHANGES + 1}.`)).toBe(true));
    await chat.updateComplete;
    expect(rows(canvasElement)[0]).toBe(first);
    await waitFor(() => expect(root.querySelector("[data-new-from]")).not.toBeNull());
    const marked = root.querySelector("[data-new-from]");
    const held = rows(canvasElement).length;

    // What grows within the row read, above what is read in it, as an image
    // loaded there does, moves nothing read either.
    const viewTop = scroller.getBoundingClientRect().top;
    const read = [...root.querySelectorAll<HTMLElement>(".parts-inner > .part *")].find(
      (e) => e.children.length === 0 && e.getBoundingClientRect().bottom > viewTop + 1,
    ) as HTMLElement;
    const readAt = read.getBoundingClientRect().top;
    const grown = document.createElement("div");
    grown.style.height = "200px";
    (read.closest(".part") as HTMLElement).prepend(grown);
    await painted();
    expect(Math.abs(read.getBoundingClientRect().top - readAt)).toBeLessThan(1);
    grown.remove();
    await painted();
    expect(Math.abs(read.getBoundingClientRect().top - readAt)).toBeLessThan(1);

    // Read back to the first row drawn: a batch of rows before it is drawn, the one read stays put.
    scrolled(scroller, 0);
    const before = first.getBoundingClientRect().top;
    await waitFor(() => expect(rows(canvasElement).length).toBeGreaterThan(held));
    await chat.updateComplete;
    // Measured as painted: the view is made up for once the rows drawn above are laid out.
    await painted();
    expect(first.isConnected).toBe(true);
    expect(Math.abs(first.getBoundingClientRect().top - before)).toBeLessThan(1);
    expect(rows(canvasElement).length).toBeLessThanOrEqual(held + atFirst);
    expect(root.querySelector("[data-new-from]")).toBe(marked);

    chat.scrollToStart();
    await waitFor(() => expect(drawn(canvasElement, "Question 1.")).toBe(true));
    await waitFor(() => expect(scroller.scrollTop).toBe(0));

    // Back at the end, what comes next lets go of the rows drawn for reading back.
    scrolled(scroller, scroller.scrollHeight);
    await (chat.connection as FakeAgent).play(exchange(EXCHANGES + 2));
    await waitFor(() => expect(drawn(canvasElement, `Answer ${EXCHANGES + 2}.`)).toBe(true));
    await waitFor(() => expect(rows(canvasElement).length).toBeLessThanOrEqual(atFirst + 2));
    expect(drawn(canvasElement, "Question 1.")).toBe(false);
    // The rows let go above take nothing from the view following the end.
    await painted();
    expect(scroller.scrollTop + scroller.clientHeight).toBeGreaterThanOrEqual(
      scroller.scrollHeight - 1,
    );
    expect(root.querySelector(".jump-latest.on")).toBeNull();

    // From the end, the start is gone to and stays, every row drawn above none.
    chat.scrollToStart();
    await waitFor(() => expect(drawn(canvasElement, "Question 1.")).toBe(true));
    await chat.updateComplete;
    await painted();
    expect(scroller.scrollTop).toBe(0);
  },
};

/**
 * A host that lists the prompts goes to one whose row is not drawn yet, and
 * is told which prompt is being read as the view moves.
 */
export const ShowEntry: Story = {
  name: "Show an entry from the host",
  render: (args, { globals }) =>
    frame(mount(LONG, args, globals.theme === "light" ? "light" : "dark")),
  play: async ({ canvasElement }) => {
    const chat = chatOf(canvasElement);
    const scroller = scrollerOf(canvasElement);
    await waitFor(() => expect(drawn(canvasElement, `Answer ${EXCHANGES}.`)).toBe(true));
    const prompts = () =>
      (chat.controller?.state.entries ?? []).flatMap((entry) =>
        entry.kind === "user" ? [entry] : [],
      );
    const asked = (text: string) =>
      prompts().find((entry) => textOf(entry.content) === text)?.id as string;
    await waitFor(() => expect(chat.promptInView).toBe(prompts().at(-1)?.id));
    const told: (string | null)[] = [];
    chat.addEventListener("prompt-in-view-change", (event) =>
      told.push((event as CustomEvent<{ id: string | null }>).detail.id),
    );

    expect(drawn(canvasElement, "Question 3.")).toBe(false);
    expect(await chat.showEntry(asked("Question 3."))).toBe(true);
    const row = () =>
      rows(canvasElement).find((r) => r.textContent?.includes("Question 3.")) as HTMLElement;
    await painted();
    const offset = row().getBoundingClientRect().top - scroller.getBoundingClientRect().top;
    expect(Math.abs(offset)).toBeLessThan(24);
    expect(chat.transcript.item).toBe(row());
    expect(chat.promptInView).toBe(asked("Question 3."));
    expect(told.at(-1)).toBe(asked("Question 3."));

    expect(await chat.showEntry("no such entry")).toBe(false);
    expect(chat.showSubagent("no such subagent")).toBe(false);
    expect(chat.showTerminal("no such shell")).toBe(false);

    chat.scrollToEnd();
    await waitFor(() => expect(chat.promptInView).toBe(prompts().at(-1)?.id));
  },
};

/**
 * A view made taller than the end drawn has nothing to scroll back through:
 * more rows are drawn at the end until they fill it, with nothing else to
 * draw for.
 */
export const LongConversationTallView: Story = {
  name: "Long conversation, tall view",
  render: (args, { globals }) =>
    frame(mount(LONG, args, globals.theme === "light" ? "light" : "dark")),
  play: async ({ canvasElement }) => {
    const chat = chatOf(canvasElement);
    const scroller = scrollerOf(canvasElement);
    await waitFor(() => expect(drawn(canvasElement, `Answer ${EXCHANGES}.`)).toBe(true));
    await chat.updateComplete;
    expect(drawn(canvasElement, "Question 1.")).toBe(false);
    // Taller than every row of the conversation, laid out.
    (chat.parentElement as HTMLElement).style.height = "40000px";
    await waitFor(() => expect(drawn(canvasElement, "Question 1.")).toBe(true), { timeout: 5000 });
    await chat.updateComplete;
    expect(scroller.scrollHeight).toBeLessThanOrEqual(scroller.clientHeight);
    // Back to the frame's own height, for the screenshot.
    (chat.parentElement as HTMLElement).style.height = "100vh";
  },
};

/**
 * The transcript's keys reach the rows not drawn yet: `gg` goes to the
 * first row of the conversation, and a search finds text in rows only the
 * reader scrolling back would have drawn.
 */
export const LongConversationKeys: Story = {
  name: "Long conversation, the transcript's keys",
  render: (args, { globals }) =>
    frame(mount(LONG, args, globals.theme === "light" ? "light" : "dark")),
  play: async ({ canvasElement }) => {
    const chat = chatOf(canvasElement);
    await waitFor(() => expect(drawn(canvasElement, `Answer ${EXCHANGES}.`)).toBe(true));
    await chat.updateComplete;
    expect(drawn(canvasElement, "Answer 3.")).toBe(false);
    chat.focusTranscript();

    expect(await chat.transcript.search("Answer 3.")).toBe(1);
    await waitFor(() => expect(chat.transcript.item?.textContent).toContain("Answer 3."));

    chat.transcript.last();
    await chat.transcript.first();
    await waitFor(() => expect(chat.transcript.item?.textContent).toContain("Question 1."));
    await waitFor(() => expect(scrollerOf(canvasElement).scrollTop).toBe(0));
  },
};

const WRITING: Scenario = {
  id: "writing",
  title: "Writing",
  description: "A step in the conversation, and a prompt being written.",
  steps: [
    { type: "user", text: "List the files." },
    { type: "start" },
    { type: "tool", title: "ls", kind: "execute", output: "a.ts" },
    { type: "stop" },
  ],
};

/** Writing in the composer draws the composer alone: the conversation above it is left as it is. */
export const WritingLeavesTheConversation: Story = {
  name: "Writing leaves the conversation",
  render: (args, { globals }) =>
    frame(mount(WRITING, args, globals.theme === "light" ? "light" : "dark")),
  play: async ({ canvasElement }) => {
    const chat = chatOf(canvasElement);
    await waitFor(() => expect(drawn(canvasElement, "ls")).toBe(true));
    await chat.updateComplete;
    let steps = 0;
    // What a step holds is drawn only while it is open.
    chat.openTools = true;
    chat.toolRenderer = () => {
      steps++;
      return null;
    };
    await chat.updateComplete;
    expect(steps).toBeGreaterThan(0);

    steps = 0;
    const area = rootOf(canvasElement).querySelector(".draft textarea") as HTMLTextAreaElement;
    await userEvent.type(area, "hello");
    await chat.updateComplete;
    expect(steps).toBe(0);
    // The composer itself follows what is written.
    const send = rootOf(canvasElement).querySelector(".composer-button.send") as HTMLButtonElement;
    expect(send.disabled).toBe(false);

    // What else changes along with the draft is drawn, whichever changed first.
    chat.draft = "hello again";
    chat.openTools = false;
    await chat.updateComplete;
    expect(rootOf(canvasElement).querySelector("details.tool")?.hasAttribute("open")).toBe(false);
    chat.openTools = true;
    chat.draft = "hello once more";
    await chat.updateComplete;
    expect(rootOf(canvasElement).querySelector("details.tool")?.hasAttribute("open")).toBe(true);
  },
};
