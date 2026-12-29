import type { SessionUpdate } from "@adroit-app/chat-core";
import { type AdroitChat, SAFE_MARKDOWN } from "@adroit-app/chat-ui";
import { type FakeAgent, SCENARIOS, type Scenario, type Step } from "@adroit-app/fake-agent";
import type { Meta, StoryObj } from "@storybook/web-components-vite";
import { expect, waitFor } from "storybook/test";
import {
  CHAT_ARG_TYPES,
  type ChatArgs,
  frame,
  mount,
  pause,
  redraws,
  tokenColour,
} from "./play.ts";

const meta: Meta<ChatArgs> = {
  title: "Chat/Activity",
  args: { pace: "end", openTools: false, ...SAFE_MARKDOWN },
  argTypes: CHAT_ARG_TYPES,
};
export default meta;

type Story = StoryObj<ChatArgs>;

function scenario(id: string): Scenario {
  const found = SCENARIOS.find((s) => s.id === id);
  if (!found) throw new Error(`no scenario ${id}`);
  return found;
}

function story(id: string): Story {
  const s = scenario(id);
  return {
    name: s.title,
    parameters: { docs: { description: { story: s.description } } },
    render: (all, { globals }) =>
      frame(mount(s, all, globals.theme === "light" ? "light" : "dark")),
  };
}

const chatOf = (canvas: HTMLElement) => canvas.querySelector("adroit-chat") as AdroitChat;
const rootOf = (canvas: HTMLElement) => chatOf(canvas).shadowRoot as ShadowRoot;
const lineOf = (canvas: HTMLElement) => rootOf(canvas).querySelector<HTMLElement>(".activity");
const partOf = (canvas: HTMLElement, part: string) =>
  lineOf(canvas)?.querySelector(part)?.textContent?.trim() ?? null;
const said = (canvas: HTMLElement) =>
  [".title", ".told", ".duration"].map((part) => partOf(canvas, part));
const play = (canvas: HTMLElement, ...steps: Step[]) =>
  (chatOf(canvas).connection as FakeAgent).play(steps);

/**
 * Has the clock the Chat reads stand `ms` later, until `clockPutBack`. Not a
 * spy: Storybook's own logging of its calls reads the clock too.
 */
function later(ms: number): void {
  const now = Date.now() + ms;
  Date.now = () => now;
}

/** A story's `beforeEach`: the clock is put back once the story is over, its screenshot taken. */
const clockPutBack = () => {
  const clock = Date.now;
  return () => {
    Date.now = clock;
  };
};

/** A turn begun a few seconds ago in which nothing has come yet. */
export const Working: Story = {
  render: (all, { globals }) => {
    const begun = {
      sessionUpdate: "state_update",
      state: "running",
      _meta: { acpAdapter: { at: Date.now() - 3000 } },
    } as SessionUpdate;
    const steps: Step[] = [
      { type: "user", text: "Fix the login form." },
      { type: "update", update: begun },
    ];
    const s = { id: "working", title: "Working", description: "", steps };
    return frame(mount(s, all, globals.theme === "light" ? "light" : "dark"));
  },
  play: async ({ canvasElement }) => {
    await waitFor(() => expect(partOf(canvasElement, ".title")).toBe("Working…"));
    expect(partOf(canvasElement, ".duration")).toMatch(/^\d+s$/);
  },
};

export const Thinking: Story = {
  ...story("activity-thinking"),
  play: async ({ canvasElement }) => {
    await waitFor(() => expect(said(canvasElement)).toEqual(["Thinking", "350 tokens", "12s"]));
  },
};

/** The line sits on a tool row's grid, moves as one does, and is announced without its counts. */
export const WritingAFile: Story = {
  ...story("activity-writing-file"),
  play: async ({ canvasElement }) => {
    await waitFor(() =>
      expect(said(canvasElement)).toEqual(["Writing mock.html", "312 lines", "24s"]),
    );
    const line = lineOf(canvasElement) as HTMLElement;
    const tool = rootOf(canvasElement).querySelector(".tool") as HTMLElement;
    const box = (row: HTMLElement, part: string) =>
      (row.querySelector(part) as Element).getBoundingClientRect();
    for (const part of [".status", ".kind", ".title"]) {
      expect(box(line, part).left).toBeCloseTo(box(tool, part).left, 1);
    }
    expect(box(line, ".duration").right).toBeCloseTo(box(tool, ".duration").right, 1);
    expect(line.querySelector(".chevron")).toBeNull();

    const loader = line.querySelector(".status svg") as Element;
    expect(getComputedStyle(loader).animationName).toBe("spin");
    expect(getComputedStyle(loader).color).toBe(tokenColour(chatOf(canvasElement), "--run"));
    expect(getComputedStyle(line.querySelector(".title") as Element).animationName).toBe("glow");

    expect(line.getAttribute("role")).toBe("status");
    for (const count of [".told", ".duration"]) {
      expect(line.querySelector(count)?.getAttribute("aria-hidden")).toBe("true");
    }
  },
};

export const WritingACommand: Story = {
  ...story("activity-writing-command"),
  play: async ({ canvasElement }) => {
    await waitFor(() =>
      expect(said(canvasElement)).toEqual(["Writing a command", "86 lines", "18s"]),
    );
  },
};

export const PreparingATool: Story = {
  ...story("activity-preparing-tool"),
  play: async ({ canvasElement }) => {
    await waitFor(() => expect(said(canvasElement)).toEqual(["Preparing start_session", "", "9s"]));
  },
};

/** The next tool's input is written while a tool runs: both are shown. */
export const BesideATool: Story = {
  ...story("activity-beside-tool"),
  play: async ({ canvasElement }) => {
    await waitFor(() => expect(partOf(canvasElement, ".title")).toBe("Writing mock.html"));
    expect(rootOf(canvasElement).querySelector(".tool.running")).not.toBeNull();
  },
};

/** Prompts not yet taken in stay below the line. */
export const AboveAQueuedPrompt: Story = {
  ...story("activity-queued"),
  play: async ({ canvasElement }) => {
    const ghost = () => rootOf(canvasElement).querySelector(".queued-msg");
    await waitFor(() => expect(ghost()).not.toBeNull());
    const line = lineOf(canvasElement) as HTMLElement;
    expect(line.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      (ghost() as Element).getBoundingClientRect().top,
    );
  },
};

/** The tool call the line announced lands in its very place, and nothing jumps. */
export const TheCallTakesItsPlace: Story = {
  ...story("activity-writing-file"),
  name: "The call takes its place",
  play: async ({ canvasElement }) => {
    await waitFor(() => expect(lineOf(canvasElement)).not.toBeNull());
    const before = lineOf(canvasElement)?.getBoundingClientRect() as DOMRect;
    await play(
      canvasElement,
      { type: "tool", title: "Write mock.html", kind: "edit", open: true },
      { type: "activity", activity: null },
    );
    const row = () => rootOf(canvasElement).querySelector(".tool.running");
    await waitFor(() => expect(row()).not.toBeNull());
    expect(lineOf(canvasElement)).toBeNull();
    const after = (row() as Element).getBoundingClientRect();
    expect(after.top).toBeCloseTo(before.top, 1);
    expect(after.height).toBeCloseTo(before.height, 1);
  },
};

/** One activity's end and the next are told apart: the line stands through both, at one height. */
export const OneAfterAnother: Story = {
  ...story("activity-thinking"),
  name: "One after another",
  play: async ({ canvasElement }) => {
    await waitFor(() => expect(partOf(canvasElement, ".title")).toBe("Thinking"));
    const line = lineOf(canvasElement) as HTMLElement;
    const before = line.getBoundingClientRect();
    await play(canvasElement, { type: "activity", activity: null });
    await pause(100);
    expect(lineOf(canvasElement)).toBe(line);
    expect(partOf(canvasElement, ".title")).toBe("Thinking");
    await play(canvasElement, {
      type: "activity",
      activity: { type: "tool_input", name: "Write", kind: "edit" },
    });
    await waitFor(() => expect(said(canvasElement)).toEqual(["Preparing Write", "", "0s"]));
    expect(lineOf(canvasElement)).toBe(line);
    const after = line.getBoundingClientRect();
    expect(after.top).toBeCloseTo(before.top, 1);
    expect(after.height).toBeCloseTo(before.height, 1);
  },
};

/** An agent that tells nothing: once it has been quiet a while after its last words, it works. */
export const QuietAfterAReply: Story = {
  beforeEach: clockPutBack,
  render: (all, { globals }) => {
    const steps: Step[] = [
      { type: "user", text: "Fix the login form." },
      { type: "start" },
      { type: "say", text: "I will look at the form first." },
    ];
    const s = { id: "quiet", title: "Quiet", description: "", steps };
    return frame(mount(s, all, globals.theme === "light" ? "light" : "dark"));
  },
  play: async ({ canvasElement }) => {
    const reply = () => rootOf(canvasElement).querySelector(".message.agent");
    await waitFor(() => expect(reply()).not.toBeNull());
    expect(lineOf(canvasElement)).toBeNull();

    later(5000);
    await waitFor(() => expect(said(canvasElement)).toEqual(["Working…", "", "5s"]), {
      timeout: 3000,
    });
  },
};

/** The seconds count on by themselves: the conversation is not drawn again for them. */
export const CountsByItself: Story = {
  ...story("activity-writing-file"),
  name: "Counts by itself",
  beforeEach: clockPutBack,
  play: async ({ canvasElement }) => {
    await waitFor(() => expect(partOf(canvasElement, ".duration")).toBe("24s"));
    await pause(100);
    const drawn = redraws(chatOf(canvasElement));
    later(2000);
    await waitFor(() => expect(partOf(canvasElement, ".duration")).toBe("26s"), { timeout: 3000 });
    expect(drawn()).toBe(0);
  },
};
