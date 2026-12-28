import type { SessionUpdate } from "@adroit-app/chat-core";
import { type AdroitChat, SAFE_MARKDOWN } from "@adroit-app/chat-ui";
import type { FakeAgent, Scenario, Step } from "@adroit-app/fake-agent";
import type { Meta, StoryObj } from "@storybook/web-components-vite";
import { expect, userEvent, waitFor } from "storybook/test";
import {
  CHAT_ARG_TYPES,
  type ChatArgs,
  counting,
  frame,
  mount,
  mountV1,
  pause,
  tokenColour,
} from "./play.ts";

const meta: Meta<ChatArgs> = {
  title: "Chat/Progress",
  args: { pace: "end", openTools: false, ...SAFE_MARKDOWN },
  argTypes: CHAT_ARG_TYPES,
};
export default meta;

type Story = StoryObj<ChatArgs>;

const NOW = "assets/icons/toolbar/arrow-left.png";
const FAILED = ["assets/photos/hero-2x.png", "assets/legacy/map.png"];

interface Told {
  id?: string;
  title?: string;
  status?: string;
  progress?: unknown;
}

/** What a host tells of a script it follows: `told` over a run 68 seconds long, 312 of 840 done. */
function progress({ id = "p1", title = "Convert images to WebP", status, progress }: Told = {}) {
  const at = Date.now();
  const whole = {
    done: 312,
    failed: 0,
    total: 840,
    now: NOW,
    at,
    startedAt: at - 68_000,
  };
  return {
    type: "update",
    update: {
      sessionUpdate: "tool_call_update",
      toolCallId: `adroit-progress-${id}`,
      title,
      kind: "other",
      status: status ?? "in_progress",
      _meta: {
        adroitChat: {
          progress:
            typeof progress === "object" && progress !== null
              ? { ...whole, ...progress }
              : (progress ?? whole),
        },
      },
    } as SessionUpdate,
  } satisfies Step;
}

const asked: Step[] = [
  { type: "user", text: "Convert every PNG under assets to WebP." },
  { type: "start" },
  { type: "say", text: "There are 840. A script converts them while I fix what refers to them." },
];

const command: Step = {
  type: "tool",
  title: '`rg -l "\\.png" src`',
  kind: "execute",
  input: { command: 'rg -l "\\.png" src', description: "Find the references" },
  output: "src/view.ts",
};

const scenario = (title: string, description: string, steps: Step[]): Scenario => ({
  id: `progress-${title.toLowerCase().replaceAll(" ", "-")}`,
  title,
  description,
  steps,
});

const theme = (globals: Record<string, unknown>) => (globals.theme === "light" ? "light" : "dark");

/** A story of a turn that left a script running: its row told by `told`, as of when it is drawn. */
function story(
  name: string,
  description: string,
  told: () => Step[],
  after: Step[] = [command],
): Story {
  return {
    name,
    parameters: { docs: { description: { story: description } } },
    render: (args, { globals }) =>
      frame(
        mount(
          scenario(name, description, [...asked, ...told(), ...after, { type: "stop" }]),
          args,
          theme(globals),
        ),
      ),
  };
}

const chatOf = (canvas: HTMLElement) => canvas.querySelector("adroit-chat") as AdroitChat;
const rootOf = (canvas: HTMLElement) => chatOf(canvas).shadowRoot as ShadowRoot;
const agentOf = (canvas: HTMLElement) => chatOf(canvas).connection as FakeAgent;

async function rowOf(canvas: HTMLElement): Promise<HTMLElement> {
  await waitFor(() => expect(rootOf(canvas).querySelector(".progress-row")).not.toBeNull());
  return rootOf(canvas).querySelector(".progress-row") as HTMLElement;
}

const text = (row: Element, part: string) => row.querySelector(part)?.textContent?.trim() ?? null;
const bar = (row: Element) => row.querySelector<HTMLElement>("[role=progressbar]");
const animation = (row: Element, part: string) =>
  getComputedStyle(row.querySelector(part) as Element).animationName;
const values = (element: Element | null) =>
  ["valuemin", "valuemax", "valuenow", "valuetext"].map(
    (name) => element?.getAttribute(`aria-${name}`) ?? null,
  );

/** How much of the bar `part` takes, from 0 to 1. */
const share = (row: Element, part: string) =>
  (row.querySelector(part) as Element).getBoundingClientRect().width /
  (bar(row) as Element).getBoundingClientRect().width;

const moved = () => pause(400);

/** Work under way: how many of how many, a bar from the title's edge, and what is being handled. */
export const Running: Story = {
  ...story("Progress: running", "A script a third of the way through.", () => [
    progress({ progress: { done: 0, now: null } }),
    progress(),
  ]),
  play: async ({ canvasElement }) => {
    const root = rootOf(canvasElement);
    const row = await rowOf(canvasElement);
    await waitFor(() => expect(text(row, ".handled")).toBe("312 / 840"));
    expect(root.querySelectorAll(".progress-row")).toHaveLength(1);
    expect(text(row, ".title")).toBe("Convert images to WebP");
    expect(text(row, ".duration")).toBe("1m 08s");
    expect(text(row, ".now")).toBe(NOW);
    expect(row.querySelector(".failed-count")).toBeNull();
    expect(bar(row)?.getAttribute("aria-label")).toBe("Convert images to WebP");
    expect(values(bar(row))).toEqual(["0", "840", "312", "312 of 840"]);
    await waitFor(() => expect(share(row, ".did")).toBeCloseTo(312 / 840, 2));
    // The bar starts where the title does and ends where the row does.
    const edges = (bar(row) as Element).getBoundingClientRect();
    const title = (row.querySelector(".title") as Element).getBoundingClientRect();
    const chevron = (row.querySelector(".chevron") as Element).getBoundingClientRect();
    expect(edges.left).toBeCloseTo(title.left, 0);
    expect(edges.right).toBeCloseTo(chevron.right, 0);
    expect(animation(row, ".status svg")).toBe("spin");
    // The turn is over, and a script that goes on does not make it look otherwise.
    await waitFor(() => expect(root.querySelector(".turn-end")).not.toBeNull());
    expect(text(root.querySelector(".parts") as Element, ".turn-end")).toContain("1 tool");
    expect(root.querySelector(".reply-wait")).toBeNull();
    // In view, it needs no line over the composer.
    await moved();
    expect(root.querySelector(".foot")).toBeNull();
  },
};

/** The total is not known: the count alone, and a bar that only says that the work goes on. */
export const UnknownTotal: Story = {
  ...story("Progress: total not known", "A script that cannot say how much there is.", () => [
    progress({
      title: "Scan the logs",
      progress: { done: 1_204, total: null, now: "2026-12-27.log" },
    }),
  ]),
  play: async ({ canvasElement }) => {
    const row = await rowOf(canvasElement);
    expect(text(row, ".handled")).toBe("1,204");
    expect(values(bar(row))).toEqual([null, null, null, "1,204"]);
    expect(animation(row, ".unknown")).toBe("sweep");
    // It moves within the bar, from end to end.
    expect(share(row, ".unknown")).toBeCloseTo(0.28, 2);
  },
};

/** Some failed so far: their share of the bar after what succeeded, and how many. */
export const WithFailures: Story = {
  ...story("Progress: with failures", "A script some of whose items failed.", () => [
    progress({ progress: { done: 498, failed: 120, now: "assets/photos/hero-2x.png" } }),
  ]),
  play: async ({ canvasElement }) => {
    const row = await rowOf(canvasElement);
    expect(text(row, ".failed-count")).toBe("120 failed");
    expect(text(row, ".handled")).toBe("618 / 840");
    expect(values(bar(row))).toEqual(["0", "840", "618", "618 of 840, 120 failed"]);
    await waitFor(() => expect(share(row, ".progress-bar .failed")).toBeCloseTo(120 / 840, 2));
    const did = (row.querySelector(".did") as Element).getBoundingClientRect();
    const failed = (row.querySelector(".progress-bar .failed") as Element).getBoundingClientRect();
    expect(failed.left).toBeCloseTo(did.right, 0);
    expect(
      getComputedStyle(row.querySelector(".progress-bar .failed") as Element).backgroundColor,
    ).toBe(tokenColour(chatOf(canvasElement), "--fail"));
  },
};

/** Every item handled: one line as any tool row, with the count. */
export const Done: Story = {
  ...story("Progress: done", "A script that went through every item.", () => [
    progress(),
    progress({ status: "completed", progress: { done: 840, now: null } }),
  ]),
  play: async ({ canvasElement }) => {
    const root = rootOf(canvasElement);
    const row = await rowOf(canvasElement);
    await waitFor(() => expect(row.classList.contains("done")).toBe(true));
    expect(bar(row)).toBeNull();
    expect(row.querySelector(".now")).toBeNull();
    expect(text(row, ".handled")).toBe("840");
    expect(text(row, ".duration")).toBe("1m 08s");
    const tool = root.querySelector("details.tool") as Element;
    expect(row.getBoundingClientRect().height).toBeCloseTo(tool.getBoundingClientRect().height, 0);
    expect(counting()).toBe(false);
  },
};

/** Ended with failures: marked failed, and opened, what failed. */
export const EndedWithFailures: Story = {
  ...story("Progress: ended with failures", "A script that ended with two failures.", () => [
    progress({ status: "failed", progress: { done: 838, failed: 2, now: null, failures: FAILED } }),
  ]),
  play: async ({ canvasElement }) => {
    const row = await rowOf(canvasElement);
    expect(bar(row)).toBeNull();
    expect(text(row, ".failed-count")).toBe("2 failed");
    expect(text(row, ".handled")).toBe("840 / 840");
    expect(getComputedStyle(row.querySelector(".status") as Element).color).toBe(
      tokenColour(chatOf(canvasElement), "--fail"),
    );
    const head = row.querySelector(".progress-head") as HTMLElement;
    expect(head.getAttribute("aria-expanded")).toBe("false");
    await userEvent.click(head);
    await waitFor(() => expect(head.getAttribute("aria-expanded")).toBe("true"));
    expect([...row.querySelectorAll(".failures .path")].map((p) => p.textContent)).toEqual(FAILED);
    // The transcript's keys open and fold it as they do a tool's row.
    chatOf(canvasElement).transcript.foldAll();
    await waitFor(() => expect(row.querySelector(".failures")).toBeNull());
    chatOf(canvasElement).transcript.openAll();
    await waitFor(() => expect(row.querySelector(".failures")).not.toBeNull());
    (rootOf(canvasElement).activeElement as HTMLElement | null)?.blur();
  },
};

/** It ended before the script said it was done: grey, its bar where it stopped. */
export const Stopped: Story = {
  ...story("Progress: stopped", "A script that ended before all was handled.", () => [
    progress({ status: "failed", progress: { stopped: true } }),
  ]),
  play: async ({ canvasElement }) => {
    const row = await rowOf(canvasElement);
    expect(text(row, ".now")).toBe("Stopped");
    await waitFor(() => expect(share(row, ".did")).toBeCloseTo(312 / 840, 2));
    const grey = tokenColour(chatOf(canvasElement), "--text-4");
    expect(getComputedStyle(row.querySelector(".did") as Element).backgroundColor).toBe(grey);
    expect(getComputedStyle(row.querySelector(".status") as Element).color).toBe(grey);
    expect(animation(row, ".status svg")).toBe("none");
    expect(counting()).toBe(false);
  },
};

/** Nothing new for two minutes: still and grey, saying so, until an update comes. */
export const Silent: Story = {
  ...story("Progress: no update", "A script that has told nothing new for two minutes.", () => [
    progress({ progress: { at: Date.now() - 120_000, startedAt: Date.now() - 190_000 } }),
  ]),
  play: async ({ canvasElement }) => {
    const row = await rowOf(canvasElement);
    const agent = agentOf(canvasElement);
    expect(text(row, ".now")).toBe("No update for 2m");
    expect(animation(row, ".status svg")).toBe("none");
    expect(animation(row, ".title")).toBe("none");
    await agent.play([progress()]);
    await waitFor(() => expect(text(row, ".now")).toBe(NOW));
    expect(animation(row, ".status svg")).toBe("spin");
    // Told a moment short of the threshold, it falls silent by itself, with no update to draw it.
    const real = Date.now();
    await agent.play([progress({ progress: { at: real - 119_500, startedAt: real - 190_000 } })]);
    expect(text(row, ".now")).toBe(NOW);
    // Assigned rather than spied on: the spy reads the clock itself as it records a call.
    const clock = Date.now;
    Date.now = () => real + 1_000;
    try {
      await waitFor(() => expect(text(row, ".now")).toBe("No update for 2m"), { timeout: 3_000 });
    } finally {
      Date.now = clock;
    }
  },
};

/** The connection closed on it: cut off, as any call left running is. */
export const CutOff: Story = {
  ...story("Progress: cut off", "The session closed while a script ran.", () => [progress()], [
    command,
    { type: "close" },
  ]),
  play: async ({ canvasElement }) => {
    const row = await rowOf(canvasElement);
    await waitFor(() => expect(text(row, ".now")).toBe("Cut off"));
    expect(row.querySelector(".duration")).toBeNull();
    expect(animation(row, ".status svg")).toBe("none");
    expect(counting()).toBe(false);
  },
};

/** What does not read as progress is a plain tool row. */
export const Malformed: Story = {
  ...story("Progress: malformed", "A call whose progress does not read.", () => [
    progress({ progress: { done: "312" } }),
  ]),
  play: async ({ canvasElement }) => {
    const root = rootOf(canvasElement);
    await waitFor(() => expect(root.querySelectorAll("details.tool")).toHaveLength(2));
    expect(root.querySelector(".progress-row")).toBeNull();
    expect(text(root.querySelector("details.tool") as Element, ".title")).toBe(
      "Convert images to WebP",
    );
  },
};

/** An agent side that speaks v1: the start is a `tool_call`, and it does not part a reply. */
export const V1: Story = {
  name: "Progress: ACP v1",
  render: (args, { globals }) =>
    frame(
      mountV1(
        {
          id: "progress-v1",
          title: "Progress: ACP v1",
          description: "A script followed for an agent that speaks v1.",
          extensions: true,
          steps: [...asked, progress(), command, { type: "stop" }],
        },
        args,
        theme(globals),
      ),
    ),
  play: async ({ canvasElement }) => {
    const row = await rowOf(canvasElement);
    expect(text(row, ".handled")).toBe("312 / 840");
    expect(values(bar(row))).toEqual(["0", "840", "312", "312 of 840"]);
  },
};

const LONG: Step[] = Array.from({ length: 40 }, (_, n) => ({
  type: "tool",
  title: `\`sd .png .webp src/view-${n + 1}.ts\``,
  kind: "execute",
  output: "",
}));

/**
 * Scrolled out of view, the row has a line over the composer, which goes to
 * it when pressed and leaves once it is in view. Neither moves what is read,
 * nor do they take turns.
 */
export const ScrolledAway: Story = {
  ...story(
    "Progress: out of view",
    "A script that goes on while the conversation moved past its row.",
    () => [progress({ progress: { done: 498, failed: 12 } })],
    LONG,
  ),
  play: async ({ canvasElement }) => {
    const root = rootOf(canvasElement);
    const parts = root.querySelector(".parts") as HTMLElement;
    const line = () => root.querySelector<HTMLElement>(".bg-item.progress");
    await waitFor(() => expect(line()).not.toBeNull());
    expect(text(root as unknown as Element, ".bg-head")).toBe("Running in the background · 1");
    expect([".bg-name", ".handled", ".duration"].map((p) => text(line() as Element, p))).toEqual([
      "Convert images to WebP",
      "510 / 840",
      "1m 08s",
    ]);
    // The line's own words say what its bar does.
    expect(line()?.querySelector(".progress-bar")?.getAttribute("aria-hidden")).toBe("true");
    expect(line()?.querySelector("[role=progressbar]")).toBeNull();
    // The newest output is still in view above it.
    await moved();
    expect(parts.scrollHeight - parts.clientHeight - parts.scrollTop).toBeLessThan(2);

    // It comes and goes at most once as the row passes the edge, a pixel at a time.
    let turns = 0;
    let shown = true;
    const watch = new MutationObserver(() => {
      if ((line() !== null) === shown) return;
      shown = !shown;
      turns++;
    });
    watch.observe(root, { childList: true, subtree: true });
    const row = root.querySelector(".progress-row") as HTMLElement;
    const under = () => row.getBoundingClientRect().bottom - parts.getBoundingClientRect().top;
    parts.scrollTop += under() + 20;
    await moved();
    expect(line()).not.toBeNull();
    const at = parts.scrollTop;
    for (let n = 0; n < 50; n++) {
      parts.scrollTop -= 1;
      await pause(20);
    }
    await waitFor(() => expect(line()).toBeNull());
    expect(parts.scrollTop).toBe(at - 50);
    for (let n = 0; n < 50; n++) {
      parts.scrollTop += 1;
      await pause(20);
    }
    await waitFor(() => expect(line()).not.toBeNull());
    expect(parts.scrollTop).toBe(at);
    expect(turns).toBe(2);
    watch.disconnect();

    // Pressed, it goes to the row, and is gone with it in view.
    chatOf(canvasElement).scrollToEnd();
    await moved();
    await userEvent.click(line() as HTMLElement);
    await waitFor(() => expect(line()).toBeNull());
    const found = root.querySelector(".progress-row") as HTMLElement;
    const view = parts.getBoundingClientRect();
    expect(found.getBoundingClientRect().top).toBeGreaterThanOrEqual(view.top - 1);
    expect(found.getBoundingClientRect().bottom).toBeLessThanOrEqual(view.bottom + 1);

    // Over, it needs no line, wherever it is.
    chatOf(canvasElement).scrollToEnd();
    await waitFor(() => expect(line()).not.toBeNull());
    await agentOf(canvasElement).play([
      progress({ status: "completed", progress: { done: 840, now: null } }),
    ]);
    await waitFor(() => expect(line()).toBeNull());
    await agentOf(canvasElement).play([progress({ progress: { done: 498, failed: 12 } })]);
    await waitFor(() => expect(line()).not.toBeNull());
    (root.activeElement as HTMLElement | null)?.blur();
  },
};

/** Rows let go of far above the end, and those a compaction folded, are out of view too. */
export const NotDrawn: Story = {
  ...story(
    "Progress: not drawn",
    "A script whose row is folded in a compaction, far above the end.",
    () => [progress()],
    [
      {
        type: "update",
        update: {
          sessionUpdate: "compaction_update",
          compactionId: "k1",
          status: "completed",
          summary: [{ type: "text", text: "The images are being converted." }],
        } as SessionUpdate,
      },
      ...LONG,
      ...LONG,
    ],
  ),
  play: async ({ canvasElement }) => {
    const root = rootOf(canvasElement);
    const line = () => root.querySelector<HTMLElement>(".bg-item.progress");
    await waitFor(() => expect(line()).not.toBeNull());
    expect(root.querySelector(".progress-row")).toBeNull();
    await userEvent.click(line() as HTMLElement);
    await waitFor(() => expect(root.querySelector(".progress-row")).not.toBeNull());
    await waitFor(() => expect(line()).toBeNull());
    await moved();
    expect(line()).toBeNull();
    (root.activeElement as HTMLElement | null)?.blur();
  },
};

/** On a phone: the title gives way to the figures, and nothing moves sideways. */
export const Phone: Story = {
  name: "Progress: on a phone",
  render: (args, { globals }) => {
    const chat = mount(
      scenario("On a phone", "Two scripts on a phone, one out of view.", [
        ...asked,
        progress({ id: "p2", title: "Upload every picture to the bucket", progress: { done: 40 } }),
        ...LONG,
        progress({
          title: "Convert images to WebP and drop what nothing refers to",
          progress: { done: 498, failed: 12, now: `assets/${NOW}/${NOW}` },
        }),
        progress({
          id: "p3",
          title: "Scan the logs",
          status: "failed",
          progress: { done: 9, failed: 3, total: 12, now: null, failures: FAILED },
        }),
        { type: "stop" },
      ]),
      { ...args, openTools: true },
      theme(globals),
    );
    chat.fontScale = 1.2;
    const box = frame(chat);
    box.style.gridTemplateColumns = "390px";
    return box;
  },
  play: async ({ canvasElement }) => {
    const root = rootOf(canvasElement);
    const parts = root.querySelector(".parts") as HTMLElement;
    await waitFor(() => expect(root.querySelector(".bg-item.progress")).not.toBeNull());
    expect(parts.scrollWidth).toBe(parts.clientWidth);
    for (const title of root.querySelectorAll(".progress-row .title, .bg-item.progress .bg-name")) {
      expect(title.getBoundingClientRect().width).toBeGreaterThan(90);
    }
    for (const row of root.querySelectorAll(".progress-row, .bg-item.progress")) {
      expect(row.scrollWidth).toBeLessThanOrEqual(row.clientWidth + 8);
    }
  },
};
