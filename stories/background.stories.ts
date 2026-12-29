import {
  type BackgroundWork as Listed,
  formatClock,
  type SessionUpdate,
} from "@adroit-app/chat-core";
import type { AdroitChat } from "@adroit-app/chat-ui";
import { SAFE_MARKDOWN } from "@adroit-app/chat-ui";
import { type FakeAgent, SCENARIOS, type Scenario } from "@adroit-app/fake-agent";
import type { Meta, StoryObj } from "@storybook/web-components-vite";
import { expect, userEvent, waitFor } from "storybook/test";
import {
  CHAT_ARG_TYPES,
  type ChatArgs,
  counting,
  frame,
  mount,
  pause,
  redraws,
  tokenColour,
} from "./play.ts";

const meta: Meta<ChatArgs> = {
  title: "Chat/Background",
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
    render: (args, { globals }) =>
      frame(mount(s, args, globals.theme === "light" ? "light" : "dark")),
  };
}

const chatOf = (canvas: HTMLElement) => canvas.querySelector("adroit-chat") as AdroitChat;
const rootOf = (canvas: HTMLElement) => chatOf(canvas).shadowRoot as ShadowRoot;
const lines = (canvas: HTMLElement) => [
  ...rootOf(canvas).querySelectorAll<HTMLElement>(".bg-item"),
];

/** What each line of the background list says: its name, what it is doing, and how long. */
const said = (line: HTMLElement) => [
  line.querySelector(".bg-name")?.textContent,
  line.querySelector(".bg-now")?.textContent,
  line.querySelector(".duration")?.textContent ?? null,
];

/**
 * The turn has ended, and two subagents and the VM checks go on: a line each
 * over the composer, under a quiet title that counts them, each with its mark
 * spinning blue, a robot or a terminal, its name, what it is doing and how
 * long it has run. A line opens what it is doing; the line of the work open
 * is marked while it is.
 */
export const BackgroundWork: Story = {
  ...story("background"),
  play: async ({ canvasElement }) => {
    const chat = chatOf(canvasElement);
    const root = rootOf(canvasElement);
    await waitFor(() => expect(lines(canvasElement)).toHaveLength(3));
    expect(root.querySelector(".foot .bg-head")?.textContent).toBe("Running in the background · 3");
    expect(lines(canvasElement).map(said)).toEqual([
      ["Rust", "cargo test --features neovim", "4m 10s"],
      ["chat-ui", "bun test packages/chat-ui", "3m 31s"],
      ["just ci-vm", "visual › 214 passed, 3 running", "0s"],
    ]);
    const [rust, , shell] = lines(canvasElement) as HTMLElement[];
    // Each line is a button a screen reader can press, in an item of the list.
    for (const line of lines(canvasElement)) {
      expect(line.tagName).toBe("BUTTON");
      expect(line.getAttribute("role")).toBeNull();
      expect(line.parentElement?.getAttribute("role")).toBe("listitem");
      expect(line.parentElement?.parentElement?.getAttribute("role")).toBe("list");
    }
    // What each is doing shimmers as a running title in the conversation does.
    const title = getComputedStyle(root.querySelector(".shimmer") as Element);
    for (const line of lines(canvasElement)) {
      const now = getComputedStyle(line.querySelector(".bg-now") as Element);
      expect([now.animationName, now.animationDuration, now.color]).toEqual([
        title.animationName,
        title.animationDuration,
        title.color,
      ]);
    }
    // A subagent's command is code, as a shell's name is.
    expect(rust?.querySelector(".bg-now code")).not.toBeNull();
    expect(shell?.querySelector(".bg-name code")).not.toBeNull();
    // Working is blue: the marks spin in it, and nothing here is yellow.
    const run = tokenColour(chat, "--run");
    for (const line of lines(canvasElement)) {
      const status = line.querySelector(".status") as Element;
      expect(getComputedStyle(status).color).toBe(run);
      expect(getComputedStyle(status.querySelector("svg") as Element).animationName).toBe("spin");
    }
    // In the conversation, the subagents' rows say they run outside the turn.
    expect([...root.querySelectorAll(".subagent-head .where")].map((w) => w.textContent)).toEqual([
      "background",
      "background",
    ]);
    // A subagent's line opens its sheet, marked while it is open; Esc goes back.
    await userEvent.click(rust as HTMLElement);
    await waitFor(() =>
      expect(root.querySelector(".agent-view .view-name")?.textContent).toBe("Rust"),
    );
    expect(lines(canvasElement)[0]?.classList.contains("current")).toBe(true);
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(root.querySelector(".agent-view")).toBeNull());
    expect(root.querySelector(".bg-item.current")).toBeNull();
    // Back where it was opened from: its line.
    expect(root.activeElement).toBe(lines(canvasElement)[0]);
    // A host opens either as their lines do.
    const work = chat.controller?.state;
    expect(chat.showSubagent(Object.keys(work?.subagents ?? {})[0] as string)).toBe(true);
    await waitFor(() =>
      expect(root.querySelector(".agent-view .view-name")?.textContent).toBe("Rust"),
    );
    expect(chat.showTerminal(Object.keys(work?.terminals ?? {})[0] as string)).toBe(true);
    await waitFor(() => expect(lines(canvasElement)[2]?.classList.contains("current")).toBe(true));
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(root.querySelector(".agent-view")).toBeNull());
    (root.activeElement as HTMLElement).blur();
    // The times count on by themselves: the Chat is not drawn again for them.
    expect(counting()).toBe(true);
    await pause(300);
    const drawn = redraws(chat);
    await pause(2_200);
    expect(drawn()).toBe(0);
  },
};

/**
 * Work listed in a history the agent replayed has no time this Chat saw it
 * start: its line counts nothing, and nothing counts on once a second.
 */
export const BackgroundReplayed: Story = {
  name: "Background work, replayed",
  render: (args, { globals }) =>
    frame(
      mount(
        {
          id: "background-replayed",
          title: "Background work, replayed",
          description: "A history that ends with work the agent listed in the background.",
          steps: [
            { type: "user", text: "Index the docs in the background." },
            { type: "start" },
            { type: "say", text: "Indexing runs in the background; I'll report when it is done." },
            {
              type: "stop",
              background: [{ type: "_acp-adapter/unreported-work" } as Listed],
            },
          ],
        },
        args,
        globals.theme === "light" ? "light" : "dark",
      ),
    ),
  play: async ({ canvasElement }) => {
    const chat = chatOf(canvasElement);
    await waitFor(() => expect(lines(canvasElement)).toHaveLength(1));
    // Told live, the line counts from when it was first listed.
    expect(said(lines(canvasElement)[0] as HTMLElement)[2]).toBe("0s");
    expect(counting()).toBe(true);
    await (chat.connection as FakeAgent).play([
      { type: "update", update: { sessionUpdate: "replay_complete" } as SessionUpdate },
    ]);
    await waitFor(() => expect(said(lines(canvasElement)[0] as HTMLElement)[2]).toBeNull());
    expect(counting()).toBe(false);
  },
};

/**
 * Work the Chat has no view of still has a line, so the title counts what
 * the agent lists: a task by what the agent calls it and what it last
 * reported, or its type, timed from when its run started; work the agent
 * does not name by why it cannot; the rest timed from when it was first
 * listed. Hovering a task tells what it has spent. Only a subagent's line
 * opens something.
 */
export const BackgroundOther: Story = {
  ...story("background-other"),
  play: async ({ canvasElement }) => {
    const root = rootOf(canvasElement);
    await waitFor(() => expect(lines(canvasElement)).toHaveLength(4));
    expect(root.querySelector(".bg-head")?.textContent).toBe("Running in the background · 4");
    expect(lines(canvasElement).map(said)).toEqual([
      ["Watch the docs deploy", "Build 3 of 5 steps done · Bash", "1m 35s"],
      ["Index the docs", "local_agent", "0s"],
      ["Unreported work", "The agent says something runs, but lists no task for it", "0s"],
      ["Subagent", "", "0s"],
    ]);
    const [reported, typed] = lines(canvasElement);
    expect(reported?.querySelector(".bg-now code")?.textContent).toBe("Bash");
    expect(typed?.querySelector(".bg-now code")).not.toBeNull();
    expect(reported?.title).toBe(
      "A task the agent runs in the background\nSo far: 10.6k tokens · 4 tool uses · 1m 32s of work",
    );
    // Their times line up with those of lines that open, which keep room for the chevron.
    const right = (l: HTMLElement) =>
      (l.querySelector(".duration") as HTMLElement).getBoundingClientRect().right;
    const [task, other, unreported, opens] = lines(canvasElement).map(right);
    expect([task, other, unreported]).toEqual([opens, opens, opens]);
    expect(lines(canvasElement).map((l) => l.tagName)).toEqual(["DIV", "DIV", "DIV", "BUTTON"]);
  },
};

/**
 * The stop key between turns stops the work the agent cannot name, and only
 * that: its line leaves once the agent says so, and what the agent names runs
 * on. Where the agent lost track of its work, the line says that the key
 * cannot stop it, and what does.
 */
export const BackgroundStopKey: Story = {
  ...story("background-other"),
  name: "Stop key, work the agent cannot name",
  play: async ({ canvasElement }) => {
    const chat = chatOf(canvasElement);
    await waitFor(() => expect(lines(canvasElement)).toHaveLength(4));
    const press = () => {
      const key = new KeyboardEvent("keydown", {
        key: "c",
        ctrlKey: true,
        bubbles: true,
        composed: true,
        cancelable: true,
      });
      chat.dispatchEvent(key);
      return key.defaultPrevented;
    };
    expect(press()).toBe(true);
    await waitFor(() =>
      expect(lines(canvasElement).map((l) => said(l)[0])).toEqual([
        "Watch the docs deploy",
        "Index the docs",
        "Subagent",
      ]),
    );
    // Nothing is left for the key to stop, so it is left to the page.
    expect(press()).toBe(false);
    expect(lines(canvasElement)).toHaveLength(3);

    const lost = { type: "_acp-adapter/unreported-work", reason: "coverage_lost" } as Listed;
    await (chat.connection as FakeAgent).play([{ type: "stop", background: [lost] }]);
    const now = () => lines(canvasElement).map((l) => said(l)[1]);
    await waitFor(() =>
      expect(now()).toEqual(["The agent can no longer account for work it reported"]),
    );
    expect(press()).toBe(true);
    await waitFor(() =>
      expect(now()).toEqual(["Cannot tell what to stop; closing the session ends it"]),
    );
  },
};

/** A shell's line opens its output over the conversation, the line marked as the one open. */
export const BackgroundShell: Story = {
  ...story("background"),
  name: "Background shell's output",
  play: async ({ canvasElement }) => {
    const root = rootOf(canvasElement);
    await waitFor(() => expect(lines(canvasElement)).toHaveLength(3));
    await userEvent.click(lines(canvasElement)[2] as HTMLElement);
    await waitFor(() => expect(root.querySelector(".agent-view.shell")).not.toBeNull());
    const sheet = root.querySelector(".agent-view") as HTMLElement;
    expect(sheet.querySelector(".view-name")?.textContent).toBe("just ci-vm");
    expect(sheet.querySelector(".view-state")?.textContent).toBe("Running · 0s");
    const output = sheet.querySelector(".view-output") as HTMLElement;
    expect(output.textContent).toContain("$ just ci-vm");
    expect(output.textContent).toContain("visual › 214 passed, 3 running");
    expect(getComputedStyle(output).fontFamily).toContain("Mono");
    expect(lines(canvasElement)[2]?.classList.contains("current")).toBe(true);
    (root.querySelector(".view-back") as HTMLElement).blur();
  },
};

/**
 * One of them finished: its line turns to a check and says so, dimming
 * before it leaves, the title counting the two still running; the
 * conversation keeps a quiet line of when it finished, which opens what it did.
 */
export const BackgroundFinished: Story = {
  ...story("background-finished"),
  play: async ({ canvasElement }) => {
    const chat = chatOf(canvasElement);
    const root = rootOf(canvasElement);
    await waitFor(() => expect(root.querySelector(".bg-item.done")).not.toBeNull());
    expect(root.querySelector(".bg-head")?.textContent).toBe("Running in the background · 2");
    expect(lines(canvasElement).map(said)).toEqual([
      ["Rust", "cargo test --features neovim", "4m 10s"],
      ["just ci-vm", "visual › 214 passed, 3 running", "0s"],
      ["chat-ui", "Finished", "6m 02s"],
    ]);
    const finished = root.querySelector(".bg-item.done") as HTMLElement;
    expect(finished.classList.contains("leaving")).toBe(true);
    expect(getComputedStyle(finished.querySelector(".status") as Element).color).toBe(
      tokenColour(chat, "--done"),
    );
    const done = root.querySelector(".parts .bg-done") as HTMLElement;
    expect(
      [...done.querySelectorAll(":scope > span:not(.status, .kind, .chevron, .sep)")].map(
        (s) => s.textContent,
      ),
    ).toEqual([
      "chat-ui",
      "finished in the background",
      "6m 02s",
      formatClock(Date.UTC(2026, 11, 1, 9, 0, 0)),
    ]);
    // Too narrow for all of it, the line stays one line and cuts its name short.
    const name = done.querySelector(".bg-done-name") as HTMLElement;
    const height = done.getBoundingClientRect().height;
    done.style.width = "220px";
    expect(done.getBoundingClientRect().height).toBe(height);
    expect(name.scrollWidth).toBeGreaterThan(name.clientWidth);
    expect(getComputedStyle(name).textOverflow).toBe("ellipsis");
    done.style.width = "";
    // The quiet line comes after the turn that left the work running, and opens what it did.
    const reply = [...root.querySelectorAll(".parts > .parts-inner .message.agent")].at(-1) as Node;
    expect(reply.compareDocumentPosition(done)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    // The turn had ended: its line stays under it, before the work that finished after it.
    const turnEnd = root.querySelector(".parts .turn-end") as Node;
    expect(turnEnd.compareDocumentPosition(done)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    await userEvent.click(done);
    await waitFor(() =>
      expect(root.querySelector(".agent-view .view-state")?.textContent).toBe("Finished · 6m 02s"),
    );
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(root.querySelector(".agent-view")).toBeNull());
    (root.activeElement as HTMLElement | null)?.blur();
  },
};

/**
 * The session closed while work ran in the background: nothing is listed as
 * running, spins or counts on. The conversation keeps a quiet line for each
 * that says it was cut off, marked as neither done nor failed, which opens
 * what it did.
 */
export const BackgroundCutOff: Story = {
  ...story("background-closed"),
  play: async ({ canvasElement }) => {
    const root = rootOf(canvasElement);
    await waitFor(() => expect(root.querySelectorAll(".parts .bg-done")).toHaveLength(3));
    expect(root.querySelector(".foot")).toBeNull();
    expect(
      [...root.querySelectorAll(".bg-done")].map((line) =>
        [...line.querySelectorAll(":scope > span:not(.status, .kind, .chevron, .sep)")].map(
          (s) => s.textContent,
        ),
      ),
    ).toEqual([
      ["Rust", "cut off when the session closed"],
      ["chat-ui", "cut off when the session closed"],
      ["just ci-vm", "cut off when the session closed"],
    ]);
    const spinning = () =>
      [...root.querySelectorAll("svg")].filter((s) => getComputedStyle(s).animationName === "spin");
    expect(spinning()).toEqual([]);
    expect(root.querySelector("adroit-elapsed")).toBeNull();
    for (const [at, name] of [
      [0, "Rust"],
      [2, "just ci-vm"],
    ] as const) {
      await userEvent.click(root.querySelectorAll<HTMLElement>(".bg-done")[at] as HTMLElement);
      await waitFor(() =>
        expect(root.querySelector(".agent-view .view-name")?.textContent).toBe(name),
      );
      expect(root.querySelector(".agent-view .view-state")?.textContent).toBe("Cut off");
      expect(spinning()).toEqual([]);
      expect(root.querySelector("adroit-elapsed")).toBeNull();
      await userEvent.keyboard("{Escape}");
      await waitFor(() => expect(root.querySelector(".agent-view")).toBeNull());
    }
    (root.activeElement as HTMLElement | null)?.blur();
  },
};

/**
 * The agent works with four more at work in the background, and two prompts
 * wait last in the conversation: the list keeps over the composer, the
 * queue in the conversation where the prompts will land.
 */
export const BackgroundAndQueue: Story = {
  ...story("background-queue"),
  play: async ({ canvasElement }) => {
    const root = rootOf(canvasElement);
    await waitFor(() => expect(lines(canvasElement)).toHaveLength(4));
    await waitFor(() => expect(root.querySelectorAll(".queued-msg")).toHaveLength(2));
    expect(root.querySelector(".bg-head")?.textContent).toBe("Running in the background · 4");
    expect(lines(canvasElement).map((l) => l.querySelector(".bg-name")?.textContent)).toEqual([
      "Rust",
      "Contract gaps",
      "just ci-vm",
      "Docs",
    ]);
    const list = root.querySelector(".bg-list") as HTMLElement;
    // Four lines fit: nothing scrolls, nothing fades.
    expect(list.scrollHeight).toBeLessThanOrEqual(list.clientHeight);
    expect(list.classList.contains("below")).toBe(false);
  },
};

/**
 * Fifty at once: the list keeps to five lines and scrolls inside, its lower
 * edge fading while more lies below, so the conversation and the composer
 * keep their place.
 */
export const ManyInBackground: Story = {
  ...story("background-many"),
  play: async ({ canvasElement }) => {
    const root = rootOf(canvasElement);
    await waitFor(() => expect(lines(canvasElement)).toHaveLength(50));
    expect(root.querySelector(".bg-head")?.textContent).toBe("Running in the background · 50");
    // The list took its room from the transcript, which still follows its end.
    const parts = root.querySelector(".parts") as HTMLElement;
    await waitFor(() =>
      expect(parts.scrollTop + parts.clientHeight).toBeGreaterThanOrEqual(parts.scrollHeight - 1),
    );
    expect(root.querySelector(".jump-latest.on")).toBeNull();
    expect(root.querySelector("[data-new-from]")).toBeNull();
    const list = root.querySelector(".bg-list") as HTMLElement;
    const line = (lines(canvasElement)[0] as HTMLElement).getBoundingClientRect().height;
    expect(list.clientHeight).toBeLessThan(line * 6);
    expect(list.clientHeight).toBeGreaterThanOrEqual(line * 5);
    await waitFor(() => expect(list.classList.contains("below")).toBe(true));
    expect(getComputedStyle(list).maskImage).toContain("linear-gradient");
    // Scrolled to its end, nothing more lies below, and the edge is clear.
    list.scrollTop = list.scrollHeight;
    await waitFor(() => expect(list.classList.contains("below")).toBe(false));
    list.scrollTop = 0;
    await waitFor(() => expect(list.classList.contains("below")).toBe(true));
  },
};
