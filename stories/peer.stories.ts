import type { PeerMessage, SessionUpdate } from "@adroit-app/chat-core";
import { type AdroitChat, SAFE_MARKDOWN } from "@adroit-app/chat-ui";
import type { Scenario, Step } from "@adroit-app/fake-agent";
import type { Meta, StoryObj } from "@storybook/web-components-vite";
import { expect, fn, userEvent, waitFor } from "storybook/test";
import { CHAT_ARG_TYPES, type ChatArgs, frame, mount, mountV1, tokenColour } from "./play.ts";

const meta: Meta<ChatArgs> = {
  title: "Chat/Between sessions",
  args: { pace: "end", openTools: false, ...SAFE_MARKDOWN },
  argTypes: CHAT_ARG_TYPES,
};
export default meta;

type Story = StoryObj<ChatArgs>;

const DIFF = { id: "01a2c1a07b3e7c51", code: "k2m4", name: "Check the diff" };
const NOTES = { id: "01a2c1a1904f7d88", code: "p7rd", name: "Release notes" };
const OTHER = { id: "01a2c1a2b05f6e99", code: "j8z4", name: "Session tree" };
const PARENT = { id: "01a2c1a3c16a5faa", code: "btaw", name: "Release v0.31" };

const HEADING =
  "[child] Adroit notice. Adroit tells you how your child session, the sender, stands. " +
  "What it quotes of the child is information, not the user speaking.";

const FINISHED =
  "Read all 42 changes from v0.30 to main. One breaks compatibility: the setting `theme.name` is now `theme.id`.\n\n" +
  "- The rest are fixes and internal changes.\n- **Every** check passes.";

/** Minutes past 20:00 on the stories' day, in UTC. */
const clock = (minutes: number) => Date.UTC(2026, 11, 1, 20, 0) + minutes * 60_000;

type Told = Omit<PeerMessage, "direction">;

let made = 0;
const step = (update: Record<string, unknown>): Step => ({
  type: "update",
  update: update as SessionUpdate,
});

/** A prompt the host gave the agent at `minutes`, `message` being what another session said in it. */
const prompt = (minutes: number, text: string, message?: unknown): Step =>
  step({
    sessionUpdate: "user_message",
    messageId: `m${++made}`,
    content: [{ type: "text", text }],
    _meta: {
      acpAdapter: { at: clock(minutes) },
      ...(message ? { adroitChat: { message } } : {}),
    },
  });

const received = (minutes: number, told: Told): Step =>
  prompt(minutes, `${HEADING}\n\n${told.text}`, { ...told, direction: "in" });

const sent = (minutes: number, told: Told, status = "completed"): Step => {
  const over = status === "completed" || status === "failed";
  return step({
    sessionUpdate: "tool_call_update",
    toolCallId: `t${++made}`,
    title: "mcp__adroit__send",
    kind: "other",
    status,
    rawInput: { session: told.peer.id, text: told.text },
    ...(over ? { rawOutput: status === "failed" ? "The session is closed" : "Sent" } : {}),
    _meta: {
      acpAdapter: { startedAt: clock(minutes), ...(over ? { endedAt: clock(minutes) + 200 } : {}) },
      adroitChat: { message: { ...told, direction: "out" } },
    },
  });
};

const bound = (state: "running" | "idle", minutes: number, seconds = 0): Step =>
  step({
    sessionUpdate: "state_update",
    state,
    ...(state === "idle" ? { stopReason: "end_turn" } : {}),
    _meta: { acpAdapter: { at: clock(minutes) + seconds * 1000 } },
  });

const search: Step = {
  type: "tool",
  title: "Find where the key is used",
  kind: "search",
  input: { pattern: "theme\\.name" },
  output: "docs/settings.md",
};

const ASKS =
  "Does the rename of theme.name go first, as a breaking change, or among the changes with a note on how to migrate from it?";

/** The work of a session with two children, each told of as it ends or asks. */
const conversation = (): Step[] => [
  prompt(
    31,
    "Get v0.31 ready. Leave the diff and the release notes to child sessions and report back.",
  ),
  bound("running", 31),
  { type: "say", text: "I leave the diff and the release notes to a session each." },
  sent(31, {
    peer: DIFF,
    label: "Started",
    text: "Read the changes from v0.30 to main and list what breaks compatibility.",
  }),
  sent(31, {
    peer: NOTES,
    label: "Started",
    text: "Write the release notes in the form of the last ones, as a draft pull request.",
  }),
  bound("idle", 31, 14),
  received(39, { peer: DIFF, label: "Finished", text: FINISHED }),
  bound("running", 39),
  {
    type: "say",
    text: "One change breaks compatibility. The session on the release notes should know.",
  },
  search,
  sent(40, {
    peer: NOTES,
    text: "theme.name became theme.id. Say how to migrate as well.",
  }),
  bound("idle", 39, 21),
  received(44, { peer: NOTES, label: "Asks", state: "asks", text: ASKS }),
  bound("running", 44),
  sent(44, { peer: NOTES, label: "Answered", text: "First, as a breaking change." }),
  bound("idle", 44, 6),
];

const theme = (globals: Record<string, unknown>) => (globals.theme === "light" ? "light" : "dark");

function story(
  name: string,
  description: string,
  steps: () => Step[],
  set: (chat: AdroitChat, box: HTMLElement) => void = () => {},
): Story {
  return {
    name,
    parameters: { docs: { description: { story: description } } },
    render: (args, { globals }) => {
      const scenario: Scenario = { id: "peer", title: name, description, steps: steps() };
      const chat = mount(scenario, args, theme(globals));
      const box = frame(chat);
      set(chat, box);
      return box;
    },
  };
}

const chatOf = (canvas: HTMLElement) => canvas.querySelector("adroit-chat") as AdroitChat;
const rootOf = (canvas: HTMLElement) => chatOf(canvas).shadowRoot as ShadowRoot;
const rowsOf = async (canvas: HTMLElement, count: number) => {
  const rows = () => [...rootOf(canvas).querySelectorAll<HTMLElement>(".peer")];
  await waitFor(() => expect(rows()).toHaveLength(count));
  return rows();
};
const text = (element: Element | null | undefined) =>
  element?.textContent?.replace(/\s+/g, " ").trim() ?? null;
const summary = (row: HTMLElement | undefined) => row?.querySelector("summary") as HTMLElement;

/** What a session and its children say to each other weighs no more than its tools. */
export const Conversation: Story = {
  ...story(
    "Between sessions: a conversation",
    "A session that starts two others, hears from them and answers.",
    conversation,
    (chat) => {
      chat.openPeer = fn();
    },
  ),
  play: async ({ canvasElement }) => {
    const root = rootOf(canvasElement);
    const chat = chatOf(canvasElement);
    const rows = await rowsOf(canvasElement, 6);
    await waitFor(() => expect(root.querySelectorAll(".turn-end")).toHaveLength(3));
    // Only what the user said is a card.
    expect(root.querySelectorAll(".message.user")).toHaveLength(1);
    expect(root.querySelector(".parts")?.textContent).not.toContain("Adroit notice");

    // Each turn ends before what began the next, and is timed by itself.
    const order = [...root.querySelectorAll(".parts-inner > .part")].map((part) =>
      part.matches(".turn-end") ? "end" : part.matches(".peer.begins") ? "begins" : "",
    );
    expect(order.filter((o) => o !== "")).toEqual(["end", "begins", "end", "begins", "end"]);
    expect([...root.querySelectorAll(".turn-end .took")].map(text)).toEqual([
      "Took 14s",
      "Took 21s",
      "Took 6s",
    ]);
    for (const row of rows) {
      expect(getComputedStyle(row).marginTop).toBe(row.matches(".begins") ? "14px" : "0px");
    }

    // On the tools' grid: every column where a tool's is, and as high.
    const tool = root.querySelector("details.tool:not(.peer)") as HTMLElement;
    const left = (row: Element, part: string) =>
      (row.querySelector(part) as Element).getBoundingClientRect().left;
    for (const row of rows) {
      for (const part of [".status", ".kind", ".title", ".chevron"]) {
        expect(left(row, part)).toBeCloseTo(left(tool, part), 0);
      }
      expect(row.getBoundingClientRect().height).toBeCloseTo(
        tool.getBoundingClientRect().height,
        0,
      );
    }

    const finished = rows[2] as HTMLElement;
    expect(text(finished.querySelector(".title"))).toBe("#k2m4 Check the diff");
    expect(text(finished.querySelector(".peer-label"))).toBe("Finished");
    expect(text(finished.querySelector(".note"))).toMatch(/^· Read all 42 changes/);
    await userEvent.click(summary(finished));
    await waitFor(() => expect(finished.querySelector(".tool-box")).not.toBeNull());
    expect(text(finished.querySelector(".tool-box .label > span"))).toBe("Received");
    await waitFor(() => expect(finished.querySelector(".tool-box li")).not.toBeNull());

    const [saw, go] = finished.querySelectorAll<HTMLElement>(".box-button");
    await userEvent.click(saw as HTMLElement);
    expect(saw?.getAttribute("aria-pressed")).toBe("true");
    await waitFor(() =>
      expect(finished.querySelector(".tool-box")?.textContent).toContain(HEADING),
    );
    await userEvent.click(saw as HTMLElement);
    await waitFor(() =>
      expect(finished.querySelector(".tool-box")?.textContent).not.toContain(HEADING),
    );
    await userEvent.click(go as HTMLElement);
    expect(chat.openPeer).toHaveBeenCalledTimes(1);
    expect(chat.openPeer).toHaveBeenCalledWith(DIFF);
    (root.activeElement as HTMLElement | null)?.blur();
  },
};

/** The transcript's keys take a message as a tool's row, and never as the user's prompt. */
export const Keys: Story = {
  ...story("Between sessions: keys", "The transcript's keys over messages.", conversation),
  play: async ({ canvasElement }) => {
    const chat = chatOf(canvasElement);
    const root = rootOf(canvasElement);
    const rows = await rowsOf(canvasElement, 6);
    await waitFor(() => expect(root.querySelectorAll(".turn-end")).toHaveLength(3));
    chat.imageActions = { copyText: fn(async () => {}) };
    chat.transcript.last();
    await chat.transcript.prompt(-1);
    expect(chat.transcript.item?.matches(".message.user.prompt")).toBe(true);
    expect(chat.promptInView).toBe(
      (root.querySelector(".message.user") as HTMLElement).dataset.entry,
    );

    await chat.transcript.search("how to migrate as well");
    expect(chat.transcript.found?.matches).toBe(1);
    expect(chat.transcript.item).toBe(rows[3]);
    chat.transcript.clearSearch();
    await chat.transcript.yank();
    expect(chat.imageActions.copyText).toHaveBeenCalledWith(
      "theme.name became theme.id. Say how to migrate as well.",
    );
    chat.transcript.open();
    await waitFor(() => expect(rows[3]?.querySelector(".tool-box")).not.toBeNull());
    // Nothing here opens a session, so nothing offers to.
    expect([...(rows[3]?.querySelectorAll(".box-button") ?? [])].map(text)).toEqual([
      "What the agent saw",
    ]);
    chat.transcript.fold();
    await waitFor(() => expect(rows[3]?.querySelector(".tool-box")).toBeNull());
    chat.openTools = true;
    await waitFor(() => expect(root.querySelectorAll(".peer .tool-box")).toHaveLength(6));
    chat.openTools = false;
    chat.transcript.leave();
  },
};

const kinds = (): Step[] => [
  received(41, { peer: OTHER, text: "I am fixing `tree-rows.ts`; tell me before you touch it." }),
  received(42, { peer: OTHER, label: "Request", text: "Match the heading to the new wording." }),
  received(40, { peer: PARENT, label: "Parent", text: "Cover the migration as well." }),
  received(39, { peer: DIFF, label: "Finished", text: FINISHED }),
  received(44, { peer: NOTES, label: "Asks", state: "asks", text: ASKS }),
  received(58, {
    peer: DIFF,
    label: "Quiet for 20 min",
    state: "quiet",
    text: "It is still working and has told nothing for a while.",
  }),
  received(62, {
    peer: DIFF,
    label: "Failed",
    state: "failed",
    text: "Its turn ended in an error.",
  }),
  received(49, { peer: DIFF, label: "Queued", state: "queued", text: "Every check passed." }),
  bound("running", 63),
  sent(31, { peer: DIFF, label: "Started", text: "Read the changes since v0.30." }),
  sent(47, { peer: OTHER, label: "Not delivered", text: "Is the wording settled?" }, "failed"),
  sent(48, { peer: { ...OTHER, name: null }, text: "Is the wording settled?" }, "in_progress"),
  prompt(55, HEADING, {
    direction: "in",
    peer: PARENT,
    text: "Release it tomorrow morning",
    words: true,
  }),
];

/** Every kind of message: only one that asks, went quiet or failed is coloured. */
export const Kinds: Story = {
  ...story(
    "Between sessions: every kind",
    "Each kind of message, and the user's own words.",
    kinds,
  ),
  play: async ({ canvasElement }) => {
    const chat = chatOf(canvasElement);
    const rows = await rowsOf(canvasElement, 11);
    const colour = (row: HTMLElement | undefined, part: string) =>
      getComputedStyle(row?.querySelector(part) as Element).color;
    const quiet = tokenColour(chat, "--text-2");
    const marks = {
      3: "--done",
      4: "--wait",
      5: "--wait",
      6: "--fail",
      7: "--text-4",
      9: "--fail",
    };
    for (const [at, token] of Object.entries(marks)) {
      const row = rows[Number(at)];
      const label = token === "--wait" || token === "--fail" ? tokenColour(chat, token) : quiet;
      expect(colour(row, ".status")).toBe(tokenColour(chat, token));
      expect(colour(row, ".peer-label")).toBe(label);
      expect(colour(row, ".title")).toBe(quiet);
      expect(colour(row, ".title code")).toBe(tokenColour(chat, "--coord"));
    }
    expect(getComputedStyle(rows[10]?.querySelector(".status svg") as Element).animationName).toBe(
      "spin",
    );
    const card = rootOf(canvasElement).querySelector(".message.user") as HTMLElement;
    expect(text(card.querySelector(".passed-on"))).toBe("Your words, passed on by #btaw");
    await waitFor(() => expect(card.textContent).toContain("Release it tomorrow morning"));
    expect(card.textContent).not.toContain("Adroit notice");
    // A call that failed shows why in what the agent saw.
    const failed = rows[9] as HTMLElement;
    await userEvent.click(summary(failed));
    await waitFor(() => expect(failed.querySelector(".box-button")).not.toBeNull());
    await userEvent.click(failed.querySelector(".box-button") as HTMLElement);
    await waitFor(() => expect(failed.textContent).toContain("The session is closed"));
    (rootOf(canvasElement).activeElement as HTMLElement | null)?.blur();
  },
};

/** Taken in while the agent works, a message is a row among its tools and does not part the turn. */
export const WhileWorking: Story = {
  ...story("Between sessions: while the agent works", "A message heard mid-turn.", () => [
    prompt(31, "Check the settings."),
    bound("running", 31),
    search,
    received(32, { peer: DIFF, label: "Finished", text: FINISHED }),
    { type: "say", text: "Nothing else uses the key." },
    bound("idle", 33),
  ]),
  play: async ({ canvasElement }) => {
    const root = rootOf(canvasElement);
    const [row] = await rowsOf(canvasElement, 1);
    await waitFor(() => expect(root.querySelector(".turn-end")).not.toBeNull());
    expect(row?.matches(".begins")).toBe(false);
    expect(root.querySelectorAll(".turn-end")).toHaveLength(1);
    expect(root.querySelector(".parts-inner")?.lastElementChild?.matches(".turn-end")).toBe(true);
  },
};

/** A call that sends a message waits for permission as any call does. */
export const AsksPermission: Story = {
  ...story("Between sessions: asks permission", "A message the user is asked to allow.", () => [
    prompt(31, "Tell the release notes session."),
    bound("running", 31),
    {
      type: "permission",
      request: {
        title: "Send a message to #p7rd",
        subject: {
          type: "tool_call",
          toolCall: {
            toolCallId: "ask-1",
            title: "mcp__adroit__send",
            kind: "other",
            status: "pending",
            _meta: {
              adroitChat: { message: { direction: "out", peer: NOTES, text: "Ready to publish." } },
            },
          },
        },
        options: [
          { optionId: "yes", name: "Allow", kind: "allow_once" },
          { optionId: "no", name: "Deny", kind: "reject_once" },
        ],
      },
    } as Step,
  ]),
  play: async ({ canvasElement }) => {
    const [row] = await rowsOf(canvasElement, 1);
    await waitFor(() => expect(text(row?.querySelector(".waiting"))).toBe("Waiting for you"));
    expect(summary(row).getAttribute("aria-label")).toBe(
      "Waiting for you. To #p7rd Release notes: Ready to publish.",
    );
  },
};

/** What does not read as a message is the prompt or the tool call it came in. */
export const Malformed: Story = {
  ...story("Between sessions: malformed", "Messages that do not read.", () => [
    prompt(31, "Hello", { direction: "in", text: "Hello" }),
    bound("running", 31),
    { ...search },
    bound("idle", 32),
  ]),
  play: async ({ canvasElement }) => {
    const root = rootOf(canvasElement);
    await waitFor(() => expect(root.querySelector(".turn-end")).not.toBeNull());
    expect(root.querySelector(".peer")).toBeNull();
    expect(root.querySelectorAll(".message.user")).toHaveLength(1);
  },
};

/** An agent side that speaks v1 tells the message with the chunk it comes in. */
export const V1: Story = {
  name: "Between sessions: ACP v1",
  render: (args, { globals }) => {
    const steps: Step[] = [
      step({
        sessionUpdate: "user_message_chunk",
        messageId: "m1",
        content: { type: "text", text: HEADING },
        _meta: {
          adroitChat: {
            message: { direction: "in", peer: DIFF, label: "Finished", text: FINISHED },
          },
        },
      }),
      { type: "say", text: "The key was renamed." },
      sent(40, { peer: NOTES, text: "The key was renamed." }),
    ];
    const about = { id: "peer-v1", title: "ACP v1", description: "", extensions: true };
    return frame(mountV1({ ...about, steps }, args, theme(globals)));
  },
  play: async ({ canvasElement }) => {
    await rowsOf(canvasElement, 2);
    expect(rootOf(canvasElement).querySelector(".message.user")).toBeNull();
  },
};

/** What a subagent at work sent, among its latest steps under its row. */
export const FromSubagent: Story = {
  ...story("Between sessions: from a subagent", "A subagent asks another session.", () => {
    const inside = (one: Step): Step => ({ ...one, session: "explore-1" }) as Step;
    return [
      prompt(31, "Find out what the other session changed."),
      bound("running", 31),
      step({
        sessionUpdate: "subagent_update",
        sessionId: "explore-1",
        title: "Explore",
        description: "Ask the other session",
        state: { state: "running" },
        _meta: { acpAdapter: { startedAt: clock(31) } },
      }),
      { type: "start", session: "explore-1" },
      inside(search),
      inside(sent(32, { peer: OTHER, label: "Asks", state: "asks", text: "Is it settled?" })),
    ];
  }),
  play: async ({ canvasElement }) => {
    const [row] = await rowsOf(canvasElement, 1);
    expect(row?.closest(".subagent-steps")).not.toBeNull();
    expect(row?.classList.contains("waits")).toBe(true);
    expect(summary(row).textContent).toContain("#j8z4");
  },
};

/** On a phone, larger: the text gives way first, and nothing moves sideways. */
export const Phone: Story = {
  ...story(
    "Between sessions: on a phone",
    "The conversation on a phone, its text larger.",
    () => [
      ...conversation(),
      received(52, {
        peer: { ...NOTES, name: "A release note whose name is far longer than the row is wide" },
        label: "Finished",
        text: `Written. ${"theme.name".repeat(30)}`,
      }),
    ],
    (chat, box) => {
      chat.openPeer = () => {};
      chat.fontScale = 1.2;
      box.style.gridTemplateColumns = "390px";
    },
  ),
  play: async ({ canvasElement }) => {
    const parts = rootOf(canvasElement).querySelector(".parts") as HTMLElement;
    const rows = await rowsOf(canvasElement, 7);
    await userEvent.click(summary(rows[6]));
    await waitFor(() => expect(rows[6]?.querySelector(".tool-box")).not.toBeNull());
    expect(parts.scrollWidth).toBe(parts.clientWidth);
    for (const row of rows) {
      const line = summary(row);
      expect(line.scrollWidth).toBeLessThanOrEqual(line.clientWidth);
      expect(row.querySelector(".title")?.getBoundingClientRect().width).toBeGreaterThan(90);
      const label = row.querySelector<HTMLElement>(".peer-label");
      if (label) expect(label.scrollWidth).toBeLessThanOrEqual(label.clientWidth);
    }
    const buttons = [...(rows[6]?.querySelectorAll(".box-button") ?? [])];
    expect(buttons).toHaveLength(2);
    for (const button of buttons) expect(button.getBoundingClientRect().height).toBeLessThan(30);
    chatOf(canvasElement).scrollToEnd();
    (rootOf(canvasElement).activeElement as HTMLElement | null)?.blur();
  },
};
