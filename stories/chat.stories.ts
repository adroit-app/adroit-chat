import {
  formatClock,
  PathLookup,
  type SessionUpdate,
  type TextReferences,
} from "@adroit-app/chat-core";
import { type AdroitChat, SAFE_MARKDOWN } from "@adroit-app/chat-ui";
import {
  FAKE_FILES,
  type FakeAgent,
  fileFinder,
  SCENARIOS,
  type Scenario,
} from "@adroit-app/fake-agent";
import type { Meta, StoryObj } from "@storybook/web-components-vite";
import { expect, userEvent, waitFor } from "storybook/test";
import {
  CHAT_ARG_TYPES,
  type ChatArgs,
  clockNow,
  frame,
  labelled,
  mount,
  pause,
  tokenColour,
} from "./play.ts";

const meta: Meta<ChatArgs> = {
  title: "Chat/Scenarios",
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

function story(id: string, args: Partial<ChatArgs> = {}): Story {
  const s = scenario(id);
  return {
    name: s.title,
    args,
    parameters: { docs: { description: { story: s.description } } },
    render: (all, { globals }) =>
      frame(mount(s, all, globals.theme === "light" ? "light" : "dark")),
  };
}

export const Empty = story("empty");
export const Reply = story("reply");
export const ManyTools = story("many-tools");
export const LongOutput = story("long-output", { openTools: true });
export const Edits = story("edits", { openTools: true });
export const Thinking: Story = {
  ...story("thinking"),
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    const root = () => chat.shadowRoot;
    const head = () => root()?.querySelector<HTMLButtonElement>(".thinking-head");
    await waitFor(() => expect(root()?.querySelector(".message.agent")).toBeTruthy());
    // Done, the thinking has folded itself into a row; a click opens it.
    await waitFor(() => expect(root()?.querySelector(".thinking.done")).toBeTruthy());
    expect(head()?.getAttribute("aria-expanded")).toBe("false");
    expect(root()?.querySelector(".thinking-head .status svg")?.getAttribute("class")).toContain(
      "check",
    );
    expect(root()?.querySelector(".thinking .thinking-body")).toBeNull();
    head()?.click();
    await waitFor(() => expect(root()?.querySelector(".thinking .markdown-body li")).toBeTruthy());
    head()?.blur();
    const colour = (el: Element | null | undefined) => (el ? getComputedStyle(el).color : "");
    const thinking = getComputedStyle(root()?.querySelector(".chat") as Element)
      .getPropertyValue("--thinking")
      .trim();
    const probe = document.createElement("span");
    probe.style.color = thinking;
    document.body.append(probe);
    const expected = getComputedStyle(probe).color;
    probe.remove();
    // Every part of the thinking is drawn in the thinking colour, unlike the reply.
    for (const selector of ["p", "strong", "em", "code", "li"]) {
      const el = root()?.querySelector(`.thinking .markdown-body ${selector}`);
      expect(colour(el), selector).toBe(expected);
    }
    const reply = root()?.querySelector(".message.agent .markdown-body p, .agent .markdown-body p");
    expect(colour(reply)).not.toBe(expected);
    // Thinking is set smaller than the reply, and its bold is no heavier than its text.
    const body = root()?.querySelector(".thinking .markdown-body") as Element;
    expect(Number.parseFloat(getComputedStyle(body).fontSize)).toBeCloseTo(12, 1);
    const weight = (el: Element | null | undefined) => (el ? getComputedStyle(el).fontWeight : "");
    expect(weight(root()?.querySelector(".thinking .markdown-body strong"))).toBe(
      weight(root()?.querySelector(".thinking .markdown-body p")),
    );
    // Opened, a thought is there whole: nothing cuts it to its first lines.
    expect(root()?.querySelector(".thinking .read-more")).toBeNull();
  },
};
/**
 * While the agent is still thinking, its thinking is open, to show what it
 * weighs, and its mark spins blue as a running tool's does.
 */
export const ThinkingUnderWay: Story = {
  name: "Thinking under way",
  render: (args, { globals }) =>
    frame(
      mount(
        {
          id: "thinking-under-way",
          title: "Thinking under way",
          description: "The agent thinks, and has said nothing else yet.",
          steps: [
            { type: "user", text: "Should the cache live in the store or the component?" },
            { type: "start" },
            {
              type: "say",
              thought: true,
              text: "The component re-mounts on every route change, so a cache there is lost each time. The **store** outlives it, and two other views read the same list.",
            },
          ],
        },
        args,
        globals.theme === "light" ? "light" : "dark",
      ),
    ),
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    const root = () => chat.shadowRoot as ShadowRoot;
    await waitFor(() => expect(root().querySelector(".thinking.running")).not.toBeNull());
    expect(root().querySelector(".thinking-head")?.getAttribute("aria-expanded")).toBe("true");
    expect(root().querySelector(".thinking .thinking-body")?.textContent).toContain("re-mounts");
    const mark = root().querySelector(".thinking-head .status svg") as Element;
    expect(getComputedStyle(mark).animationName).toBe("spin");
    expect(getComputedStyle(mark).color).toBe(tokenColour(chat, "--run"));
  },
};
export const Plan: Story = {
  ...story("plan"),
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    const marks = () =>
      [...(chat.shadowRoot?.querySelectorAll(".plan .item .mark") ?? [])].map(
        (m) => m.getAttribute("data-mark") ?? "",
      );
    await waitFor(() => expect(marks()).toHaveLength(5));
    // Marked as tool rows are: a check when done, a spinner while running, nothing before.
    expect(marks()).toEqual(["done", "done", "doing", "todo", "todo"]);
    const spinner = chat.shadowRoot?.querySelector(".plan .item.doing .mark svg") as Element;
    expect(getComputedStyle(spinner).animationName).toBe("spin");
  },
};
/**
 * A subagent at work: a row on the tool rows' grid, its mark spinning blue,
 * its name and task flowing, and its latest three steps under a thin rule
 * with the earlier ones counted; the count opens them all.
 */
export const Subagent: Story = {
  ...story("subagent"),
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    const root = () => chat.shadowRoot as ShadowRoot;
    const row = () => root().querySelector(".subagent") as HTMLElement;
    await waitFor(() => expect(row()?.querySelectorAll(".subagent-steps .tool")).toHaveLength(3));
    expect(row().classList.contains("running")).toBe(true);
    const head = row().querySelector(".subagent-head") as HTMLElement;
    const shown = canvasElement.querySelector("adroit-chat") as AdroitChat;
    const [started] = Object.keys(shown.controller?.state.subagents ?? {});
    expect(await shown.showEntry(started as string)).toBe(true);
    (root().activeElement as HTMLElement).blur();
    expect(head.querySelector(".name")?.textContent).toBe("Explore");
    expect(head.querySelector(".description")?.textContent).toBe("Find hand-written date parsing");
    expect(head.querySelector(".count")?.textContent).toBe("5 steps");
    // How long it has run, by the agent's times, after its steps.
    expect(head.querySelector(".duration")?.textContent).toBe("4m 10s");
    expect(head.querySelector(".kind svg")).not.toBeNull();
    const status = head.querySelector(".status svg") as Element;
    expect(getComputedStyle(status).animationName).toBe("spin");
    expect(getComputedStyle(head.querySelector(".status") as Element).color).toBe(
      tokenColour(chat, "--run"),
    );
    expect(head.querySelector(".name")?.classList.contains("shimmer")).toBe(true);
    // The title of the step under way glows, and of no step done.
    expect(
      [...row().querySelectorAll(".subagent-steps .tool")].map((tool) => [
        tool.classList.contains("running"),
        getComputedStyle(tool.querySelector(".title") as Element).animationName,
      ]),
    ).toEqual([
      [false, "none"],
      [false, "none"],
      [true, "glow"],
    ]);
    // A row, not a framed card.
    expect(getComputedStyle(row()).borderTopWidth).toBe("0px");
    const more = row().querySelector(".subagent-more") as HTMLElement;
    expect(more.textContent?.trim()).toBe("2 earlier steps");
    expect(
      getComputedStyle(row().querySelector(".subagent-steps") as Element).borderLeftWidth,
    ).toBe("1px");
    await userEvent.click(more);
    await waitFor(() => expect(row().querySelectorAll(".subagent-steps .tool")).toHaveLength(5));
    const fewer = row().querySelector(".subagent-more") as HTMLElement;
    expect(fewer.textContent?.trim()).toBe("Fewer steps");
    await userEvent.click(fewer);
    await waitFor(() => expect(row().querySelectorAll(".subagent-steps .tool")).toHaveLength(3));
    // The row opens its sheet; Esc goes back to the conversation.
    await userEvent.click(head);
    await waitFor(() => expect(root().querySelector(".agent-view")).not.toBeNull());
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(root().querySelector(".agent-view")).toBeNull());
    expect(root().activeElement).toBe(head);
    head.blur();
  },
};

/** Opens the sheet of the subagent in the conversation once `ready` holds of its row. */
async function openSheet(
  canvasElement: HTMLElement,
  ready: (row: HTMLElement) => boolean,
): Promise<{ chat: AdroitChat; sheet: HTMLElement }> {
  const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
  const root = () => chat.shadowRoot as ShadowRoot;
  const row = () => root().querySelector(".subagent") as HTMLElement | null;
  await waitFor(() => expect(row() !== null && ready(row() as HTMLElement)).toBe(true));
  await userEvent.click(row()?.querySelector(".subagent-head") as HTMLElement);
  await waitFor(() => expect(root().querySelector(".agent-view")).not.toBeNull());
  return { chat, sheet: root().querySelector(".agent-view") as HTMLElement };
}

/**
 * A running subagent's sheet: its own transcript over the conversation, from
 * the task it was given, under a header that names it and says it runs; the
 * conversation stays in sight behind it, dimmed.
 */
export const SubagentSheet: Story = {
  ...story("subagent"),
  name: "Subagent sheet",
  play: async ({ canvasElement }) => {
    const { chat, sheet } = await openSheet(
      canvasElement,
      (row) => row.querySelectorAll(".subagent-steps .tool").length === 3,
    );
    const head = sheet.querySelector(".view-head") as HTMLElement;
    expect(head.querySelector(".view-back")?.textContent?.trim()).toBe("Conversation");
    expect(head.querySelector(".view-name")?.textContent).toBe("Explore");
    expect(head.querySelector(".view-desc")?.textContent).toBe("Find hand-written date parsing");
    expect(head.querySelector(".view-count")?.textContent).toBe("5 steps");
    expect(head.querySelector(".view-state")?.textContent).toBe("Running · 4m 10s");
    expect(getComputedStyle(head.querySelector(".status svg") as Element).animationName).toBe(
      "spin",
    );
    const body = sheet.querySelector(".view-body") as HTMLElement;
    expect(getComputedStyle(body).overflowX).toBe("hidden");
    expect(body.firstElementChild?.classList.contains("from-parent")).toBe(true);
    // The task reads as a prompt does: the same quiet card, no colour of its own, said so over it.
    const task = body.firstElementChild as Element;
    const prompt = chat.shadowRoot?.querySelector(".parts .message.user") as Element;
    expect(task.querySelector(".who")?.textContent).toBe(
      `Task from the agent · ${formatClock(Date.UTC(2026, 11, 1, 8, 55, 50))}`,
    );
    expect(task.querySelector(".who svg")).toBeNull();
    for (const side of [
      "borderLeftWidth",
      "borderLeftColor",
      "backgroundColor",
      "borderTopLeftRadius",
    ] as const) {
      expect(getComputedStyle(task)[side]).toBe(getComputedStyle(prompt)[side]);
    }
    expect(body.querySelectorAll(".tool")).toHaveLength(5);
    const parts = chat.shadowRoot?.querySelector(".parts") as Element;
    expect(getComputedStyle(parts).opacity).toBe("0.32");
    expect(chat.shadowRoot?.activeElement).toBe(head.querySelector(".view-back"));
  },
};

/** A finished subagent's sheet: its steps, then its report whole, under a header that says it finished. */
export const SubagentSheetFinished: Story = {
  ...story("subagent-finished"),
  name: "Subagent sheet, finished",
  play: async ({ canvasElement }) => {
    const { sheet } = await openSheet(canvasElement, (row) => row.classList.contains("done"));
    expect(sheet.classList.contains("done")).toBe(true);
    expect(sheet.querySelector(".view-state")?.textContent).toBe("Finished · 6m 02s");
    const body = sheet.querySelector(".view-body") as HTMLElement;
    const report = [...body.querySelectorAll(".message.agent")].at(-1) as Element;
    expect(report.textContent).toContain("the import one also drops the time zone");
  },
};

/** Focuses the finished subagent's row, as Tab does, and opens its sheet with Enter. */
async function openSheetByKeyboard(canvasElement: HTMLElement) {
  const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
  const root = () => chat.shadowRoot as ShadowRoot;
  const head = () => root().querySelector<HTMLElement>(".subagent.done .subagent-head");
  await waitFor(() => expect(head()).not.toBeNull());
  // In the tab order, as a tool's row is.
  expect(head()?.tabIndex).toBe(0);
  head()?.focus();
  await userEvent.keyboard("{Enter}");
  await waitFor(() => expect(root().querySelector(".agent-view")).not.toBeNull());
  return { root, head };
}

/** The keyboard reaches a subagent's row and opens its sheet: the report is read without a pointer. */
export const SubagentSheetByKeyboard: Story = {
  ...story("subagent-finished"),
  name: "Subagent sheet, opened by the keyboard",
  play: async ({ canvasElement }) => {
    const { root } = await openSheetByKeyboard(canvasElement);
    expect(root().activeElement?.classList.contains("view-back")).toBe(true);
  },
};

/** Esc leaves the sheet for the row it was opened from, so the keyboard goes on where it was. */
export const SubagentSheetLeftByKeyboard: Story = {
  ...story("subagent-finished"),
  name: "Subagent sheet, left by the keyboard",
  play: async ({ canvasElement }) => {
    const { root, head } = await openSheetByKeyboard(canvasElement);
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(root().querySelector(".agent-view")).toBeNull());
    expect(root().activeElement).toBe(head());
  },
};

/** A call that names a subagent already started: its row, as the first one's, for the same session. */
const resumed = (id: string): Scenario["steps"][number] => ({
  type: "update",
  update: {
    sessionUpdate: "tool_call_update",
    toolCallId: id,
    title: "Resume Explore",
    kind: "other",
    status: "completed",
    content: [{ type: "session", sessionId: "explore-1" }],
  } as SessionUpdate,
});

/** Two rows for one subagent's session: Esc from the sheet opened at the second goes back to the second. */
export const SubagentSheetLeftToItsRow: Story = {
  name: "Subagent sheet, left to the row it was opened from",
  render: (args, { globals }) => {
    const base = scenario("subagent-finished");
    return frame(
      mount(
        {
          ...base,
          steps: [
            ...base.steps.slice(0, -2),
            resumed("task-2"),
            resumed("task-3"),
            ...base.steps.slice(-2),
          ],
        },
        args,
        globals.theme === "light" ? "light" : "dark",
      ),
    );
  },
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    const root = () => chat.shadowRoot as ShadowRoot;
    const heads = () => [...root().querySelectorAll<HTMLElement>(".subagent-head")];
    await waitFor(() => expect(heads()).toHaveLength(2));
    const second = heads()[1] as HTMLElement;
    second.focus();
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(root().querySelector(".agent-view")).not.toBeNull());
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(root().querySelector(".agent-view")).toBeNull());
    expect(root().activeElement).toBe(heads()[1]);
  },
};

/** A path in a subagent's report opens through the host, as one in the conversation does. */
export const SubagentSheetOpens: Story = {
  name: "Subagent sheet, a path opened",
  render: (args, { globals }) => {
    const chat = mount(
      scenario("subagent-finished"),
      args,
      globals.theme === "light" ? "light" : "dark",
    );
    const opened: unknown[] = [];
    (window as unknown as { opened: unknown[] }).opened = opened;
    chat.openLocation = (location) => {
      opened.push(location);
      return true;
    };
    return frame(chat);
  },
  play: async ({ canvasElement }) => {
    const { sheet } = await openSheet(canvasElement, (row) => row.classList.contains("done"));
    const opened = (window as unknown as { opened: Array<Record<string, unknown>> }).opened;
    const code = [...sheet.querySelectorAll(".view-body .message.agent code")].find(
      (c) => c.textContent === "src/report.ts:12",
    ) as HTMLElement;
    // Under the pointer it reads as a path to open.
    await userEvent.hover(code);
    expect(code.classList.contains("loc-code")).toBe(true);
    code.click();
    expect(opened.at(-1)).toMatchObject({ source: "code", path: "src/report.ts", line: 12 });
  },
};

/** A turn the agent timed: its prompt shows when it was taken, and the line under it how long it took; a prompt replayed without a time shows none. */
export const Timed: Story = {
  ...story("timed"),
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    const prompts = () => [...(chat.shadowRoot as ShadowRoot).querySelectorAll(".message.user")];
    await waitFor(() => expect(prompts()).toHaveLength(2));
    const [timed, untimed] = prompts();
    expect(timed?.querySelector(".who .when")?.textContent).toBe(
      formatClock(Date.UTC(2026, 11, 1, 15, 20, 10)),
    );
    expect(untimed?.querySelector(".when")).toBeNull();
    // Its turn ended: how long it took, the tools it ran and when, from the agent's times.
    const line = (chat.shadowRoot as ShadowRoot).querySelector(".turn-end");
    expect([...(line?.querySelectorAll("span:not(.sep)") ?? [])].map((s) => s.textContent)).toEqual(
      ["Took 6m 02s", "3 tools", formatClock(Date.UTC(2026, 11, 1, 15, 26, 12))],
    );
    // Under its own turn, before the prompt that came after it.
    expect(line?.compareDocumentPosition(untimed as Node)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  },
};
/** Turns begun before their prompts, as acp-adapter tells them: each line under its own reply, before the next prompt. */
export const TurnFirst: Story = {
  ...story("turn-first"),
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    const root = () => chat.shadowRoot as ShadowRoot;
    const lines = () => [...root().querySelectorAll(".turn-end")];
    await waitFor(() => expect(lines()).toHaveLength(3));
    const order = [...root().querySelectorAll(".message.user, .message.agent, .turn-end")].map(
      (e) =>
        e.classList.contains("turn-end")
          ? "line"
          : e.classList.contains("user")
            ? "prompt"
            : "reply",
    );
    expect(order).toEqual([
      ...["prompt", "reply", "line"],
      ...["prompt", "reply", "line"],
      ...["prompt", "reply", "line"],
    ]);
    // From when each turn began, before its prompt was taken in, to when it ended.
    const start = Date.UTC(2026, 11, 1, 2, 36, 10);
    const parts = (line: Element | undefined) =>
      [...(line?.querySelectorAll("span:not(.sep)") ?? [])].map((s) => s.textContent);
    expect(parts(lines()[0])).toEqual(["Took 9s", "1 tool", formatClock(start + 9_000)]);
    expect(parts(lines()[1])).toEqual(["Took 4s", formatClock(start + 64_000)]);
  },
};
/** A subagent done: its one row, checked, its steps and its report left to its sheet. */
export const SubagentFinished: Story = {
  ...story("subagent-finished"),
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    const root = () => chat.shadowRoot as ShadowRoot;
    const row = () => root().querySelector(".subagent") as HTMLElement;
    await waitFor(() => expect(row()?.classList.contains("done") ?? false).toBe(true));
    expect(row().querySelector(".subagent-head .count")?.textContent).toBe("5 steps");
    expect(row().querySelector(".subagent-head .duration")?.textContent).toBe("6m 02s");
    expect(row().querySelector(".subagent-steps")).toBeNull();
    expect(row().querySelector(".subagent-head .name")?.classList.contains("shimmer")).toBe(false);
    expect(row().querySelector(".subagent-head .status svg")).not.toBeNull();
    expect(row().textContent).not.toContain("Three places parse dates by hand");
    expect(row().children).toHaveLength(1);
  },
};
export const Permission: Story = {
  ...story("permission"),
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    const root = () => chat.shadowRoot as ShadowRoot;
    await waitFor(() => expect(root().querySelector(".asking .ask-answer.default")).not.toBeNull());
    // Waiting on the user is yellow: the answer Enter takes is filled with it, and no blue is
    // drawn but on a link.
    const wait = tokenColour(chat, "--wait");
    const run = tokenColour(chat, "--run");
    const answer = root().querySelector(".asking .ask-answer.default") as Element;
    expect(getComputedStyle(answer).backgroundColor).toBe(wait);
    for (const el of root().querySelectorAll(".asking, .asking :not(.link, .link *)")) {
      const style = getComputedStyle(el);
      expect([style.borderTopColor, style.backgroundColor, style.color]).not.toContain(run);
    }
    // The tool it asks about says so in words alone, and its icons sit on the row's centre line.
    const row = root().querySelector(".tool > summary:has(.waiting)") as Element;
    expect(row.querySelector(".waiting")?.textContent).toBe("Waiting for you");
    expect(row.querySelector(".waiting svg")).toBeNull();
    const middle = (el: Element) => {
      const box = el.getBoundingClientRect();
      return box.top + box.height / 2;
    };
    const title = middle(row.querySelector(".title") as Element);
    for (const part of row.querySelectorAll(".status svg, .kind svg, .chevron svg")) {
      expect(Math.abs(middle(part) - title)).toBeLessThan(1);
    }
  },
};
/** An ask the agent stopped waiting on: closed, and kept in the transcript as no longer asked. */
export const WithdrawnAsk: Story = {
  ...story("withdrawn-ask"),
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    const root = () => chat.shadowRoot as ShadowRoot;
    await waitFor(() => expect(root().querySelector(".ask-record")).not.toBeNull());
    // Laid out as a tool's row: what was asked as the title, how it stands at the right.
    expect(root().querySelector(".ask-record .title")?.textContent).toBe("rm -rf dist");
    expect(root().querySelector(".ask-record .ask-state")?.textContent).toBe("No longer asked");
    expect(chat.asking).toBe(false);
    expect(chat.openAsks).toBe(0);
  },
};
/**
 * A form waiting: its row laid out as a tool's, the question as the title and
 * Waiting for you at the right; its box leads with Answer? and the question,
 * as a permission's leads with Allow?, and its Submit is the answer Enter takes.
 */
export const Elicitation: Story = {
  ...story("elicitation"),
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    const root = () => chat.shadowRoot as ShadowRoot;
    await waitFor(() => expect(root().querySelector(".ask-record.running")).not.toBeNull());
    const row = root().querySelector(".ask-record") as Element;
    expect(row.querySelector(".kind svg")).not.toBeNull();
    expect(row.querySelector(".title")?.textContent).toBe("How should the pull request be opened?");
    expect(row.querySelector(".waiting")?.textContent).toBe("Waiting for you");
    expect(getComputedStyle(row.querySelector(".status svg") as Element).animationName).toBe(
      "spin",
    );
    const head = root().querySelector(".asking .ask-head") as Element;
    expect(head.querySelector(".what")?.textContent).toBe("Answer?");
    expect(head.querySelector(".title")?.textContent).toBe(
      "How should the pull request be opened?",
    );
    const submit = [...root().querySelectorAll<HTMLButtonElement>(".asking button")].find(
      (b) => b.textContent?.trim() === "Submit",
    ) as HTMLButtonElement;
    expect(getComputedStyle(submit).backgroundColor).toBe(tokenColour(chat, "--wait"));
  },
};

/** A form once answered: each field as it was asked, read only, with what was entered and the button pressed. */
export const ElicitationAnswered: Story = {
  ...story("elicitation", { openTools: true }),
  name: "Elicitation answered",
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    const root = () => chat.shadowRoot as ShadowRoot;
    await waitFor(() => expect(root().querySelector(".ask .form")).not.toBeNull());
    const form = root().querySelector(".ask .form") as HTMLElement;
    const title = form.querySelector<HTMLInputElement>("input[name=title]") as HTMLInputElement;
    await userEvent.type(title, "Show the session's title");
    const priority = form.querySelector<HTMLSelectElement>(
      "select[name=priority]",
    ) as HTMLSelectElement;
    await userEvent.selectOptions(priority, "high");
    await userEvent.click(form.querySelector("input[name=reviewers][value=bob]") as HTMLElement);
    await userEvent.click(
      [...root().querySelectorAll<HTMLButtonElement>(".ask button")].find((b) =>
        b.textContent?.includes("Submit"),
      ) as HTMLElement,
    );
    await waitFor(() => expect(root().querySelector(".ask-form .form.answers")).not.toBeNull());
    const answered = root().querySelector(".ask-form .form.answers") as HTMLElement;
    expect(answered.querySelector("input, select")).toBeNull();
    const values = [...answered.querySelectorAll(".ro-value")].map((v) => v.textContent?.trim());
    expect(values).toEqual(["main", "Show the session's title", "High"]);
    expect(answered.querySelector(".outcome")?.textContent?.trim()).toBe("Submitted");
    // The row keeps the question as its title, what was sent after it, and Sent at the right;
    // the box opens as a tool's input does, without the question again.
    const row = root().querySelector(".ask-form > summary") as Element;
    expect(row.querySelector(".title")?.textContent).toBe("How should the pull request be opened?");
    expect(row.querySelector(".note")?.textContent).toContain("Base branch: main");
    expect(row.querySelector(".ask-state")?.textContent).toBe("Sent");
    expect(root().querySelector(".ask-form .tool-box .label")?.textContent).toBe("Answer");
    expect(answered.querySelector(".question")).toBeNull();
  },
};
/** A question of several lines, answered: its row names it by the first line; opened, the form leads with it whole. */
export const ElicitationAnsweredLong: Story = {
  ...story("elicitation-long", { openTools: true }),
  name: "Elicitation answered, a question of several lines",
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    const root = () => chat.shadowRoot as ShadowRoot;
    await waitFor(() => expect(root().querySelector(".ask .form")).not.toBeNull());
    await userEvent.click(
      [...root().querySelectorAll<HTMLButtonElement>(".ask button")].find((b) =>
        b.textContent?.includes("Submit"),
      ) as HTMLElement,
    );
    await waitFor(() => expect(root().querySelector(".ask-form .form.answers")).not.toBeNull());
    const row = root().querySelector(".ask-form > summary") as Element;
    expect(row.querySelector(".title")?.textContent).toBe("Which version should the release take?");
    const question = root().querySelector(".ask-form .form.answers .question") as HTMLElement;
    expect(question.textContent).toBe(
      "Which version should the release take?\nThe last tag is v1.4.2, and three changes since then break the settings file: https://github.com/example/app/compare/v1.4.2...main?expand=1&diff=split&w=1&settings_file_breaking_changes_since_the_last_release_tag=3",
    );
    expect(getComputedStyle(question).whiteSpace).toBe("pre-wrap");
    // A long link in it breaks within the form, which stays inside its box.
    const form = root().querySelector(".ask-form .form.answers") as HTMLElement;
    const box = form.parentElement as HTMLElement;
    expect(form.scrollWidth).toBeLessThanOrEqual(form.clientWidth);
    expect(form.getBoundingClientRect().right).toBeLessThanOrEqual(
      box.getBoundingClientRect().right,
    );
  },
};
export const ParallelAsks = story("parallel-asks");
export const NotSignedIn = story("not-signed-in");
export const SignedOut = story("signed-out");
export const Sending: Story = {
  ...story("sending"),
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    const root = () => chat.shadowRoot;
    await waitFor(() => expect(root()?.querySelector(".message.user.sending")).toBeTruthy());
    // On its way, it is the user's message, not a queued one.
    expect(root()?.querySelector(".queued-msg")).toBeNull();
    // Only once it has waited a while does a line below say that the agent works.
    expect(root()?.querySelector(".activity")).toBeNull();
  },
};
/** Each prompt sent while Claude Code works waits as a ghost that can be sent now, held or taken back. */
export const Queued: Story = {
  ...story("queued"),
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    const root = () => chat.shadowRoot as ShadowRoot;
    const ghosts = () => [...root().querySelectorAll<HTMLElement>(".queued-msg")];
    await waitFor(() => expect(ghosts()).toHaveLength(2));
    for (const ghost of ghosts()) {
      expect(ghost.querySelector(".queued-state")?.textContent?.trim()).toBe(
        `Queued · ${clockNow()}`,
      );
      const labels = [...ghost.querySelectorAll(".queued-btn")].map((b) =>
        b.getAttribute("aria-label"),
      );
      expect(labels).toEqual(["Send now", "Send after this turn", "Don't send"]);
      // A ghost names no sender: only how it stands and its buttons.
      expect(ghost.querySelector(".who")?.textContent).not.toMatch(/You/);
    }
  },
};
/**
 * A prompt sent while the agent works waits as a ghost; at the agent's next
 * step it lands as the user's message inside the turn, and the ghost goes.
 */
export const TakenInAtTheNextStep: Story = {
  ...story("next-step"),
  render: (args, { globals }) => {
    const s = scenario("next-step");
    const at = s.steps.findIndex((step) => step.type === "next-step");
    return frame(
      mount(
        { ...s, steps: s.steps.slice(0, at) },
        args,
        globals.theme === "light" ? "light" : "dark",
      ),
    );
  },
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    const root = () => chat.shadowRoot as ShadowRoot;
    const s = scenario("next-step");
    const at = s.steps.findIndex((step) => step.type === "next-step");
    await waitFor(() => expect(root().querySelectorAll(".queued-msg")).toHaveLength(1));
    expect(root().querySelector(".queued-msg")?.textContent).toMatch(
      /Skip anything under src\/legacy/,
    );

    await (chat.connection as FakeAgent).play(s.steps.slice(at));

    await waitFor(() => expect(root().querySelector(".queued-msg")).toBeNull());
    const users = [...root().querySelectorAll(".message.user")].map((m) => m.textContent ?? "");
    expect(users.at(-1)).toMatch(/Skip anything under src\/legacy/);
    // It landed inside the turn, before what the agent said after it.
    const landed = [...root().querySelectorAll(".message.user")].find((m) =>
      /Skip anything under src\/legacy/.test(m.textContent ?? ""),
    );
    const answered = [...root().querySelectorAll(".message")].find((m) =>
      /as it is/.test(m.textContent ?? ""),
    );
    expect(landed).toBeTruthy();
    expect(answered).toBeTruthy();
    expect(
      (landed as Node).compareDocumentPosition(answered as Node) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  },
};
export const Interrupted = story("interrupted");
/** A failed turn told by its message alone: its details hold that message. */
export const Failed: Story = {
  ...story("failed"),
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    const root = () => chat.shadowRoot as ShadowRoot;
    const line = () => root().querySelector<HTMLElement>("details.turn.failed > summary");
    await waitFor(() =>
      expect(line()?.textContent).toContain(
        "failed: Authentication required: the GitHub token has expired.",
      ),
    );
    await userEvent.click(line() as HTMLElement);
    await waitFor(() =>
      expect(root().querySelector(".error-box")?.textContent).toContain('"code": -32603'),
    );
  },
};
/**
 * A failed turn summed up by the reason in its error's data, under JSON-RPC's
 * generic message; opened, the details give the code, the message and the data.
 */
export const FailedWithDetails: Story = {
  ...story("failed-internal"),
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    const root = () => chat.shadowRoot as ShadowRoot;
    const line = () => root().querySelector<HTMLElement>("details.turn.failed > summary");
    await waitFor(() =>
      expect(line()?.textContent).toContain("failed: the agent's process exited with status 1"),
    );
    expect(root().querySelector(".error-box")).toBeNull();
    await userEvent.click(line() as HTMLElement);
    await waitFor(() => expect(root().querySelector(".error-box")).toBeTruthy());
    const details = root().querySelector(".error-box")?.textContent ?? "";
    expect(details).toContain('"message": "Internal error"');
    expect(details).toContain('"method": "session/prompt"');
    expect(details).toContain("ECONNREFUSED");
  },
};
const LONG_NOTICE =
  "The token in GITHUB_TOKEN expired on 1 December. Make a new one with the repo and workflow scopes at github.com/settings/tokens, put it in the environment the agent starts from, then sign in again with /login; until then pushes and pull requests fail, though reading the repository goes on.";

/** A notice whose description runs long: it wraps under the title, whole, the icons on its first line. */
export const NoticeLong: Story = {
  name: "Notice, a long description",
  render: (args, { globals }) =>
    frame(
      mount(
        {
          ...scenario("reply"),
          steps: [
            {
              type: "update",
              update: {
                sessionUpdate: "notice",
                severity: "error",
                title: "GitHub sign-in expired",
                description: LONG_NOTICE,
              } as SessionUpdate,
            },
          ],
        },
        args,
        globals.theme === "light" ? "light" : "dark",
      ),
    ),
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    const note = () => chat.shadowRoot?.querySelector<HTMLElement>(".notice .note");
    await waitFor(() => expect(note()?.textContent).toBe(LONG_NOTICE));
    const shown = note() as HTMLElement;
    const line = Number.parseFloat(getComputedStyle(shown).lineHeight);
    // Whole: wrapped onto more lines, nothing cut off at the side.
    expect(shown.getBoundingClientRect().height).toBeGreaterThan(line * 1.5);
    expect(shown.scrollWidth).toBeLessThanOrEqual(shown.clientWidth);
    // The icons stand on the first line, not in the middle of the block.
    const kind = chat.shadowRoot?.querySelector(".notice .kind") as Element;
    const top = shown.getBoundingClientRect().top;
    const icon = kind.getBoundingClientRect();
    expect(icon.top - top).toBeLessThan(line);
    expect(icon.bottom - top).toBeLessThanOrEqual(line + 1);
  },
};

/** A notice in the transcript, and what came before the compaction folded into the compaction's own line. */
export const Usage: Story = {
  ...story("usage"),
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    const root = () => chat.shadowRoot as ShadowRoot;
    const line = () => root().querySelector<HTMLElement>(".compaction > summary");
    const prompts = () => [...root().querySelectorAll(".message.user")].map((p) => p.textContent);
    await waitFor(() => expect(prompts().join()).toContain("And how long does it take?"));
    // A notice sits on the rows' grid, its icon in their icon column, and a warning asks
    // nothing of the user, so it is not in the yellow of waiting.
    const notice = root().querySelector(".notice") as Element;
    expect(notice.classList.contains("row")).toBe(true);
    expect(notice.querySelector(":scope > .status + .kind svg")).not.toBeNull();
    expect(notice.querySelector(".title")?.textContent).toBe("Rate limited");
    expect(notice.querySelector(".note")?.textContent).toBe("Retrying in 20 seconds.");
    const wait = tokenColour(chat, "--wait");
    for (const part of notice.querySelectorAll("*")) {
      expect(getComputedStyle(part).color).not.toBe(wait);
    }
    expect(line()?.textContent?.replace(/\s+/g, " ").trim()).toBe("Context compacted · 1 prompt");
    expect(line()?.getAttribute("aria-expanded")).toBe("false");
    expect(prompts().join()).not.toContain("Explain the build pipeline.");
    expect(root().querySelector(".earlier")).toBeNull();
  },
};

/** The compaction's line opens on a click: that conversation as it was, then the summary. */
export const UsageCompactionOpened: Story = {
  ...story("usage"),
  name: "Usage, compaction opened",
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    const root = () => chat.shadowRoot as ShadowRoot;
    const compaction = () => root().querySelector<HTMLDetailsElement>(".compaction");
    const line = () => root().querySelector<HTMLElement>(".compaction > summary");
    const prompts = () => [...root().querySelectorAll(".message.user")].map((p) => p.textContent);
    await waitFor(() => expect(prompts().join()).toContain("And how long does it take?"));
    await userEvent.click(line() as HTMLElement);
    await waitFor(() => expect(prompts().join()).toContain("Explain the build pipeline."));
    expect(line()?.getAttribute("aria-expanded")).toBe("true");
    const history = compaction()?.querySelector(".history") as Element;
    const summary = compaction()?.querySelector(".summary") as Element;
    expect(history.textContent).toContain("Explain the build pipeline.");
    expect(summary.textContent).toContain("it lints, tests and packages");
    expect(
      history.compareDocumentPosition(summary) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    line()?.blur();
    await userEvent.unhover(line() as HTMLElement);
  },
};

/**
 * Each compaction folds what came since the one before it, and opens on its
 * own; a turn compacted mid-way that then fails says so under what is shown.
 */
export const CompactedTwice: Story = {
  ...story("compacted-twice"),
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    const root = () => chat.shadowRoot as ShadowRoot;
    const lines = () => [...root().querySelectorAll<HTMLElement>(".compaction > summary")];
    const prompts = () => [...root().querySelectorAll(".message.user")].map((p) => p.textContent);
    const replies = () => [...root().querySelectorAll(".message.agent")].map((p) => p.textContent);
    await waitFor(() => expect(replies().join()).toContain("The suite needs a token."));
    expect(lines().map((f) => f.textContent?.replace(/\s+/g, " ").trim())).toEqual([
      "Context compacted · 2 prompts",
      "Context compacted · 2 prompts",
    ]);
    expect(prompts()).toHaveLength(0);
    await waitFor(() => expect(root().querySelector(".turn.failed")).not.toBeNull());

    const second = lines()[1] as HTMLElement;
    await userEvent.click(second);
    await waitFor(() => expect(prompts().join()).toContain("What talks to the API?"));
    expect(prompts().join()).not.toContain("What does the parser do?");
    expect(root().querySelectorAll(".turn.failed")).toHaveLength(1);

    // A host goes to a prompt that is folded, and is told of each as it is read.
    // Drawn low: a conversation that fits the view whole is always read at its end.
    const height = chat.style.height;
    chat.style.height = "240px";
    const asked = chat.controller?.state.entries.filter((entry) => entry.kind === "user") ?? [];
    for (const { id } of asked.slice(0, 2)) {
      expect(await chat.showEntry(id)).toBe(true);
      expect(chat.promptInView).toBe(id);
    }
    chat.style.height = height;
    await userEvent.click(lines()[0] as HTMLElement);
    await userEvent.click(second);
    await waitFor(() => expect(prompts()).toHaveLength(0));
    chat.scrollToEnd();
    second.blur();
    await userEvent.unhover(second);
  },
};

/**
 * The second compaction opened: its own history and the summary it carried
 * forward hang under its line behind one rule, the history dimmed, the summary
 * after a divider in a panel; the first compaction stays folded above.
 */
export const CompactedTwiceOpened: Story = {
  ...story("compacted-twice"),
  name: "Compacted twice, opened",
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    const root = () => chat.shadowRoot as ShadowRoot;
    const folds = () => [...root().querySelectorAll<HTMLDetailsElement>(".compaction.folded")];
    await waitFor(() => expect(root().querySelector(".turn.failed")).not.toBeNull());
    const second = folds()[1] as HTMLDetailsElement;
    await userEvent.click(second.querySelector("summary") as HTMLElement);
    await waitFor(() => expect(second.querySelector(".folded-body")).not.toBeNull());
    const body = second.querySelector(".folded-body") as Element;
    expect(body.querySelector(".history")?.textContent).toContain("What talks to the API?");
    expect(body.querySelector(".summary-rule")?.textContent).toBe("What the agent carried forward");
    expect(body.querySelector(".summary-rule + .summary")).not.toBeNull();
    expect(folds()[0]?.open).toBe(false);
    const summary = getComputedStyle(body.querySelector(".summary") as Element);
    expect(summary.borderTopWidth).toBe("1px");
    expect(summary.backgroundColor).not.toBe(getComputedStyle(chat).backgroundColor);
    (second.querySelector("summary") as HTMLElement).blur();
  },
};

const BRIEF = [
  "Split the session view in two:",
  "",
  "- the transcript keeps its rows and its scroll;",
  "- the composer moves into its own element, with the picks;",
  "- both read the same state, and neither owns the other.",
  "",
  "Keep the stories as they are, and run the visual tests in the VM.",
].join("\n");

/** A scenario whose prompt is a brief of several lines, worth folding. */
const briefed: Scenario = {
  id: "briefed",
  title: "A brief",
  description: "A prompt of several lines, and the agent's reply.",
  steps: [
    { type: "user", text: BRIEF },
    { type: "start" },
    {
      type: "say",
      text: "I'll start with the composer, since the transcript only reads the state.",
    },
    { type: "stop", reason: "end_turn" },
  ],
};

const briefStory = (name: string, play: Story["play"]): Story => ({
  name,
  render: (args, { globals }) =>
    frame(mount(briefed, args, globals.theme === "light" ? "light" : "dark")),
  play,
});

/**
 * A prompt folded: still the user's card, in its text's colour, its first line
 * fading at the right, and the corner saying how much it holds; the whole card
 * opens it.
 */
export const FoldedPrompt: Story = briefStory("A prompt folded", async ({ canvasElement }) => {
  const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
  const root = () => chat.shadowRoot as ShadowRoot;
  const prompt = () => root().querySelector(".message.user") as HTMLElement;
  const head = () => prompt().querySelector(".fold-prompt") as HTMLElement;
  await waitFor(() => expect(prompt()?.querySelector(".markdown-body")).not.toBeNull());
  const written = prompt().querySelector(".markdown-body")?.textContent?.trim() ?? "";
  const colour = getComputedStyle(prompt().querySelector(".markdown-body p") as Element).color;
  // A quiet card: no label, and none of the blue that says the agent works.
  expect(prompt().querySelector(".who .amount")).toBeNull();
  const card = getComputedStyle(prompt());
  const run = tokenColour(chat, "--run");
  for (const side of ["Top", "Right", "Bottom", "Left"] as const) {
    expect(card[`border${side}Color`]).not.toBe(run);
  }
  expect(card.borderLeftWidth).toBe(card.borderTopWidth);

  await userEvent.click(head());
  await waitFor(() => expect(prompt().querySelector(".first-line")).not.toBeNull());
  expect(head().getAttribute("aria-expanded")).toBe("false");
  expect(prompt().querySelector(".markdown-body")).toBeNull();
  expect(written.startsWith(prompt().querySelector(".first-line")?.textContent ?? "-")).toBe(true);
  expect(getComputedStyle(prompt().querySelector(".first-line") as Element).color).toBe(colour);
  expect(prompt().querySelector(".who .amount")?.textContent).toBe("7 lines");

  // The whole card opens it, and its button folds it again by the keys.
  await userEvent.click(prompt().querySelector(".first-line") as HTMLElement);
  await waitFor(() => expect(prompt().querySelector(".markdown-body")).not.toBeNull());
  expect(head().getAttribute("aria-expanded")).toBe("true");
  head().focus();
  await userEvent.keyboard("{Enter}");
  await waitFor(() => expect(prompt().querySelector(".first-line")).not.toBeNull());
  head().blur();
  await userEvent.unhover(head());
});

/** A prompt open: the chevron that folds it stays in the same corner, turned. */
export const PromptOpened: Story = briefStory("A prompt open", async ({ canvasElement }) => {
  const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
  const root = () => chat.shadowRoot as ShadowRoot;
  await waitFor(() => expect(root().querySelector(".message.user .markdown-body")).not.toBeNull());
  const chevron = root().querySelector(".message.user .fold-prompt .chevron") as Element;
  expect(getComputedStyle(chevron).opacity).toBe("1");
  expect(getComputedStyle(chevron).transform).not.toBe("none");
});
export const LongConversation: Story = {
  ...story("long-conversation"),
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    const root = () => chat.shadowRoot as ShadowRoot;
    const last = () => [...root().querySelectorAll(".part.tool .title")].at(-1)?.textContent;
    await waitFor(() => expect(last()).toContain("src/index.ts"), { timeout: 5000 });
    // Output came while the user was reading further up: a way down to it is offered.
    await waitFor(() => expect(root().querySelector(".jump-latest.on")).not.toBeNull());
  },
};
/** A host's keys scroll the transcript by lines, halves and pages, and back to the end, where it follows again. */
export const ScrolledByTheHost: Story = {
  ...story("long-conversation"),
  name: "Scrolled by the host",
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    const root = () => chat.shadowRoot as ShadowRoot;
    const last = () => [...root().querySelectorAll(".part.tool .title")].at(-1)?.textContent;
    await waitFor(() => expect(last()).toContain("src/index.ts"), { timeout: 5000 });
    await waitFor(() => expect(root().querySelector(".jump-latest.on")).not.toBeNull());
    const scroller = root().querySelector(".parts") as HTMLElement;
    const end = () => scroller.scrollHeight - scroller.clientHeight;
    const line = Number.parseFloat(getComputedStyle(scroller).lineHeight);
    const near = (a: number, b: number) => expect(Math.abs(a - b)).toBeLessThanOrEqual(1);

    chat.scrollToEnd();
    await waitFor(() => near(scroller.scrollTop, end()));
    await waitFor(() => expect(root().querySelector(".jump-latest.on")).toBeNull());

    // A move stops at either end, as a reader's scrolling does.
    const moved = (from: number, by: number) => Math.min(Math.max(from + by, 0), end());
    const at = () => scroller.scrollTop;
    const step = (amount: "line" | "half" | "page", direction: 1 | -1, by: number) => {
      const from = at();
      chat.scrollTranscript(amount, direction);
      near(at(), moved(from, direction * by));
    };
    step("line", -1, line);
    step("half", -1, Math.floor(scroller.clientHeight / 2));
    expect(at()).toBeGreaterThan(0);
    step("page", -1, scroller.clientHeight - 2 * line);
    expect(at()).toBe(0);
    step("page", 1, scroller.clientHeight - 2 * line);
    near(at(), end());
  },
};
/** Presses `keys` in the focused transcript, one keydown each; `^d` holds Ctrl. */
function press(chat: AdroitChat, ...keys: string[]): void {
  const parts = (chat.shadowRoot as ShadowRoot).querySelector(".parts") as HTMLElement;
  for (const key of keys) {
    const ctrlKey = key.startsWith("^") && key.length > 1;
    parts.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: ctrlKey ? key.slice(1) : key,
        ctrlKey,
        bubbles: true,
        composed: true,
        cancelable: true,
      }),
    );
  }
}

async function readTranscript(canvasElement: HTMLElement): Promise<AdroitChat> {
  const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
  const root = chat.shadowRoot as ShadowRoot;
  const last = () => [...root.querySelectorAll(".part.tool .title")].at(-1)?.textContent;
  await waitFor(() => expect(last()).toContain("src/index.ts"), { timeout: 5000 });
  await waitFor(() => expect(root.querySelector(".part.tool.done:last-of-type")).not.toBeNull());
  chat.focusTranscript();
  return chat;
}

function items(chat: AdroitChat): HTMLElement[] {
  return [...(chat.shadowRoot as ShadowRoot).querySelectorAll<HTMLElement>(".parts-inner > .part")];
}

const cursorAt = (chat: AdroitChat) => items(chat).findIndex((i) => i.hasAttribute("data-cursor"));

/** Vim's keys move a cursor over the transcript's items, open what one folds and leave it. */
export const TranscriptCursor: Story = {
  ...story("long-conversation"),
  name: "Transcript keys: cursor",
  play: async ({ canvasElement }) => {
    const chat = await readTranscript(canvasElement);
    // Turned off, the transcript takes none of the keys.
    chat.transcriptKeys = false;
    press(chat, "j");
    expect(cursorAt(chat)).toBe(-1);
    chat.transcriptKeys = true;

    press(chat, "g", "g");
    await waitFor(() => expect(cursorAt(chat)).toBe(0));
    press(chat, "j", "j", "k");
    expect(cursorAt(chat)).toBe(1);
    // Keys it does not take pass on, untouched: the host's Ctrl-q, Space.
    const passed = new KeyboardEvent("keydown", {
      key: "q",
      ctrlKey: true,
      bubbles: true,
      composed: true,
      cancelable: true,
    });
    (chat.shadowRoot as ShadowRoot).querySelector(".parts")?.dispatchEvent(passed);
    expect(passed.defaultPrevented).toBe(false);

    press(chat, "]", "]");
    const prompt = items(chat)[cursorAt(chat)] as HTMLElement;
    expect(prompt.matches(".message.user")).toBe(true);
    expect(prompt.textContent).toContain("module 2");
    press(chat, "[", "[");
    expect(items(chat)[cursorAt(chat)]?.textContent).toContain("module 1");

    // A tool call opens and folds under the cursor.
    press(chat, "]", "]", "j");
    const tool = items(chat)[cursorAt(chat)] as HTMLDetailsElement;
    expect(tool.matches("details.tool")).toBe(true);
    press(chat, "l");
    await waitFor(() => expect(tool.open).toBe(true));
    press(chat, "h");
    await waitFor(() => expect(tool.open).toBe(false));
    press(chat, "z", "a");
    await waitFor(() => expect(tool.open).toBe(true));

    // G goes to the end, where the transcript follows again.
    const scroller = (chat.shadowRoot as ShadowRoot).querySelector(".parts") as HTMLElement;
    press(chat, "G");
    expect(cursorAt(chat)).toBe(items(chat).length - 1);
    await waitFor(() =>
      expect(scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop).toBeLessThan(2),
    );
    // i hands the keys to the input; back in the transcript the cursor is where it was.
    press(chat, "i");
    expect(chat.shadowRoot?.activeElement?.closest(".parts")).toBeFalsy();
    chat.focusTranscript();
    await chat.transcript.first();
    press(chat, "]", "]", "j");
    chat.transcript.place("top");
  },
};

/** / finds text in the transcript, every match highlighted and the current one apart. */
export const TranscriptSearch: Story = {
  ...story("long-conversation"),
  name: "Transcript keys: search",
  play: async ({ canvasElement }) => {
    const chat = await readTranscript(canvasElement);
    const root = chat.shadowRoot as ShadowRoot;
    press(chat, "g", "g");
    await waitFor(() => expect(cursorAt(chat)).toBe(0));
    press(chat, "/");
    const field = await waitFor(() => {
      const input = root.querySelector<HTMLInputElement>(".transcript-search input");
      expect(input).not.toBeNull();
      expect(root.activeElement).toBe(input);
      return input as HTMLInputElement;
    });
    await userEvent.type(field, "caches");
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(root.querySelector(".transcript-search.found")).not.toBeNull());
    const found = chat.transcript.found;
    expect(found?.matches).toBeGreaterThan(0);
    expect(found?.current).toBe(1);
    expect(items(chat)[cursorAt(chat)]?.textContent?.toLowerCase()).toContain("caches");

    // A capital makes the search mind case.
    const capital = await chat.transcript.search("Module");
    // With the search over, no highlight is left registered in the page.
    chat.transcript.clearSearch();
    expect(CSS.highlights.size).toBe(0);
    await chat.transcript.first();
    const all = await chat.transcript.search("module");
    expect([...CSS.highlights.values()].reduce((sum, { size }) => sum + size, 0)).toBe(all);
    expect(capital).toBeLessThan(all);
    expect(all).toBeGreaterThan(2);
    expect(chat.transcript.found?.current).toBe(1);
    press(chat, "n");
    expect(chat.transcript.found?.current).toBe(2);
    press(chat, "N", "N");
    expect(chat.transcript.found?.current).toBe(all);
    press(chat, "n");
    expect(chat.transcript.found?.current).toBe(1);
    press(chat, "n", "n");
    await waitFor(() =>
      expect(root.querySelector(".transcript-search.found .count")?.textContent).toBe(`3/${all}`),
    );
  },
};

/** A search keeps up with the transcript: text that comes in, text drawn anew, and blocks that end. */
export const TranscriptSearchFollows: Story = {
  ...story("long-conversation"),
  name: "Transcript keys: search follows the transcript",
  play: async ({ canvasElement }) => {
    const chat = await readTranscript(canvasElement);
    const root = chat.shadowRoot as ShadowRoot;
    const replies = () => [
      ...root.querySelectorAll<HTMLElement>(".part.message.agent .markdown-body"),
    ];
    const count = () => chat.transcript.found?.matches;

    expect(await chat.transcript.search("plugins")).toBe(1);
    // Output that comes in after the search is searched too.
    const last = replies().at(-1) as HTMLElement;
    const added = document.createElement("p");
    added.textContent = "It loads plugins as well.";
    last.append(added);
    await waitFor(() => expect(count()).toBe(2));

    // A reply drawn anew, as a streamed one is, is searched again: its match is still found, once.
    const first = replies()[1] as HTMLElement;
    first.replaceChildren(...[...first.childNodes].map((node) => node.cloneNode(true)));
    await waitFor(() => expect(count()).toBe(2));
    const ranges = () =>
      [...(CSS.highlights.values() as Iterable<Highlight>)].flatMap((h) => [...h]);
    await waitFor(() =>
      expect(
        ranges().filter((r) => r.startContainer.isConnected && r.toString() !== ""),
      ).toHaveLength(2),
    );

    // The match gone to stays current as one comes in above it.
    press(chat, "n");
    expect(chat.transcript.found?.current).toBe(2);
    const above = document.createElement("p");
    above.textContent = "No plugins here.";
    (replies()[0] as HTMLElement).prepend(above);
    await waitFor(() => expect(count()).toBe(3));
    expect(chat.transcript.found?.current).toBe(3);
    above.remove();
    await waitFor(() => expect(count()).toBe(2));
    expect(chat.transcript.found?.current).toBe(2);

    // Text on either side of a block, ending or starting, does not run on.
    const block = document.createElement("div");
    block.textContent = "ends here";
    added.replaceChildren(block, "Next");
    await waitFor(async () => expect(await chat.transcript.search("hereNext")).toBe(0));
    expect(await chat.transcript.search("ends here")).toBe(1);
    const empty = document.createElement("div");
    empty.append(document.createElement("span"));
    added.replaceChildren("Start", empty, "Over");
    await waitFor(async () => expect(await chat.transcript.search("StartOver")).toBe(0));
  },
};

/** V selects whole items; y copies them, each as its own text. */
export const TranscriptSelection: Story = {
  ...story("long-conversation"),
  name: "Transcript keys: selection",
  play: async ({ canvasElement }) => {
    const chat = await readTranscript(canvasElement);
    const copied: string[] = [];
    chat.imageActions = {
      copyText: async (text) => {
        copied.push(text);
      },
    };
    const selected = () =>
      items(chat).flatMap((item, i) => (item.hasAttribute("data-selected") ? [i] : []));

    press(chat, "g", "g");
    await waitFor(() => expect(cursorAt(chat)).toBe(0));
    press(chat, "y", "y");
    await waitFor(() => expect(copied).toEqual(["What does module 1 do?"]));

    press(chat, "V", "j", "j");
    expect(selected()).toEqual([0, 1, 2]);
    press(chat, "Escape");
    expect(selected()).toEqual([]);

    // Ending the selection leaves the cursor where it went.
    expect(cursorAt(chat)).toBe(2);
    press(chat, "g", "g");
    await waitFor(() => expect(cursorAt(chat)).toBe(0));
    press(chat, "V", "j", "j", "y");
    await waitFor(() => expect(copied).toHaveLength(2));
    expect(copied[1]).toMatch(/^What does module 1 do\?\n\n/);
    expect(copied[1]).toContain("Module 1 parses the config.");
    expect(selected()).toEqual([]);

    // The look: a selection going on, over a prompt and what answered it.
    press(chat, "]", "]", "V", "j", "j");
    expect(selected()).toHaveLength(3);
  },
};
export const ToolKinds = story("tool-kinds", { openTools: true });
/** A turn of tools, the agent's own machinery among them; every row carries its mark. */
export const MixedTurn: Story = {
  ...story("mixed-turn"),
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    const root = () => chat.shadowRoot as ShadowRoot;
    await waitFor(() => expect(root().querySelector(".row.quiet")).not.toBeNull());
    await waitFor(() => expect(chat.working).toBe(false));
    // A quiet row's status column holds the check a finished tool row holds, in its colour.
    const quiet = root().querySelector(".row.quiet") as Element;
    expect(quiet.querySelector(".status svg")).not.toBeNull();
    const done = root().querySelector(".tool.done > summary .status") as Element;
    expect(getComputedStyle(quiet.querySelector(".status") as Element).color).toBe(
      getComputedStyle(done).color,
    );
  },
};
/** Reads drawn by their file's type, a part saying which lines it holds. */
export const Reads: Story = {
  ...story("reads", { openTools: true }),
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    const root = chat.shadowRoot as ShadowRoot;
    const outputs = () => [...root.querySelectorAll<HTMLElement>(".tool-box .section.output")];
    await waitFor(() => expect(outputs()).toHaveLength(4));
    const [readme, icon, code, shot] = outputs() as [
      HTMLElement,
      HTMLElement,
      HTMLElement,
      HTMLElement,
    ];
    const tabs = (output: HTMLElement) =>
      [...output.querySelectorAll<HTMLButtonElement>(".view-switch button")].map((b) => [
        b.textContent,
        b.getAttribute("aria-selected"),
      ]);
    // Markdown rendered, without the numbers the tool put before its lines; its code a click away.
    expect(tabs(readme)).toEqual([
      ["Rendered", "true"],
      ["Code", "false"],
    ]);
    await waitFor(() =>
      expect(readme.querySelector(".markdown-body h1")?.textContent).toBe("Session store"),
    );
    expect(readme.textContent).not.toContain("system-reminder");
    await userEvent.click(readme.querySelector(".view-switch button:last-child") as HTMLElement);
    await waitFor(() => expect(readme.querySelector("code.language-markdown")).not.toBeNull());
    expect(readme.querySelector("code")?.textContent?.startsWith("# Session store")).toBe(true);
    // An SVG as its image, its code a click away.
    expect(tabs(icon)).toEqual([
      ["Image", "true"],
      ["Code", "false"],
    ]);
    expect(icon.querySelector(".image-thumb img")?.getAttribute("src")).toMatch(
      /^data:image\/svg\+xml;base64,/,
    );
    await userEvent.click(icon.querySelector(".view-switch button:last-child") as HTMLElement);
    await waitFor(() => expect(icon.querySelector("code.language-xml")).not.toBeNull());
    // Part of a file: which lines, then the code, highlighted as its extension says.
    expect(code.querySelector(".fields dd")?.textContent).toBe("lines 40–42, part of the file");
    await waitFor(() =>
      expect(code.querySelector("code.language-typescript .hljs-keyword")).not.toBeNull(),
    );
    expect(code.querySelector("code")?.textContent?.startsWith("export function setSession")).toBe(
      true,
    );
    // An image read is the image, opening over the Chat on a click.
    const thumb = shot.querySelector(".image-thumb") as HTMLElement;
    expect(thumb.querySelector("img")?.getAttribute("src")).toMatch(/^data:image\/png;base64,/);
    await userEvent.click(thumb);
    await waitFor(() => expect(root.querySelector(".lightbox")).not.toBeNull());
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(root.querySelector(".lightbox")).toBeNull());
    // Switched back, each shows its first view again.
    await userEvent.click(readme.querySelector(".view-switch button") as HTMLElement);
    await userEvent.click(icon.querySelector(".view-switch button") as HTMLElement);
    await waitFor(() => expect(readme.querySelector(".markdown-body h1")).not.toBeNull());
    expect(icon.querySelector(".image-thumb img")).not.toBeNull();
  },
};
export const Questions: Story = {
  ...story("questions", { openTools: true }),
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    const root = () => chat.shadowRoot;
    await waitFor(() => expect(root()?.querySelectorAll(".form.answers")).toHaveLength(3));
    // Laid out as the form that asked: one choice a radio, several checkboxes, the chosen checked.
    const first = root()?.querySelector(".form.answers") as HTMLElement;
    const radios = [...first.querySelectorAll("[role=radio]")];
    expect(radios.map((r) => r.getAttribute("aria-checked"))).toEqual(["true", "false"]);
    const second = root()?.querySelectorAll(".form.answers")[1] as HTMLElement;
    expect(second.querySelectorAll("[role=checkbox][aria-checked=true]")).toHaveLength(2);
    expect(second.textContent).toContain("Later, once the window settles");
    expect(root()?.querySelectorAll(".form.answers")[2]?.textContent).toContain("Cancelled");
    // Each row is titled by its questions, its answers after them, how it went at the right.
    const rows = [...(root()?.querySelectorAll(".tool > summary") ?? [])];
    expect(rows.map((r) => r.querySelector(".title")?.textContent)).toEqual([
      "Which UI tech should adroit-chat use?",
      "2 questions · Which platforms first? · Ship a CLI too?",
      "Which licence?",
    ]);
    expect(rows.map((r) => r.querySelector(".ask-state")?.textContent)).toEqual([
      "Answered",
      "Answered",
      "Cancelled",
    ]);
  },
};
export const ToolOutput = story("tool-output", { openTools: true });

/** One scenario in both themes, side by side. */
export const BothThemes: StoryObj<ChatArgs & { scenario: string }> = {
  name: "Both themes",
  args: { scenario: "reply" },
  argTypes: { scenario: { control: "select", options: SCENARIOS.map((s) => s.id) } },
  render: ({ scenario: id, ...args }) =>
    frame(
      labelled("Light", mount(scenario(id), args, "light")),
      labelled("Dark", mount(scenario(id), args, "dark")),
    ),
};

/** Thinking started folded, as a host can choose; a click on its header opens it. */
export const ThinkingFolded: Story = {
  name: "Thinking, folded",
  render: (args, { globals }) => {
    const chat = mount(scenario("thinking"), args, globals.theme === "light" ? "light" : "dark");
    chat.foldThinking = true;
    return frame(chat);
  },
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    const head = () => chat.shadowRoot?.querySelector<HTMLButtonElement>(".thinking-head");
    await waitFor(() => expect(head()).toBeTruthy());
    expect(chat.shadowRoot?.querySelector(".thinking .thinking-body")).toBeNull();
    head()?.click();
    await waitFor(() =>
      expect(chat.shadowRoot?.querySelector(".thinking .thinking-body")).not.toBeNull(),
    );
    head()?.click();
    await waitFor(() =>
      expect(chat.shadowRoot?.querySelector(".thinking .thinking-body")).toBeNull(),
    );
  },
};

/** Signed out mid-session, signed in again with a method the agent handles, and the prompt sent again. */
const signedOut: Story["render"] = (args, { globals }) =>
  frame(mount(scenario("signed-out"), args, globals.theme === "light" ? "light" : "dark"));

/** Signs in to the signed-out scenario and waits for the offer to send the failed prompt again. */
async function signInAgain(canvasElement: HTMLElement): Promise<AdroitChat> {
  const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
  const root = () => chat.shadowRoot as ShadowRoot;
  await waitFor(() => expect(root().querySelector(".signin")).not.toBeNull());
  const method = [...root().querySelectorAll<HTMLButtonElement>(".signin .ask-answer")].find((b) =>
    b.textContent?.includes("API key"),
  );
  method?.click();
  await waitFor(() => expect(root().querySelector(".retry")).not.toBeNull());
  return chat;
}

/**
 * Signed in again after being signed out: the prompt that failed is offered
 * to send again, as an ask over the composer.
 */
export const RetryOffered: Story = {
  name: "Signed in, retry offered",
  render: signedOut,
  play: async ({ canvasElement }) => {
    const chat = await signInAgain(canvasElement);
    const offer = chat.shadowRoot?.querySelector(".retry") as Element;
    expect(offer.classList.contains("asking")).toBe(true);
    expect(offer.querySelector(".ask-head .what")?.textContent).toBe("Send again?");
    expect(offer.querySelector(".ask-head .title")?.textContent).toBe("Now add a test for it.");
    const answers = [...offer.querySelectorAll<HTMLElement>(".ask-answer")];
    expect(answers.map((a) => a.textContent?.trim())).toEqual(["Send again", "Dismiss"]);
    expect(getComputedStyle(answers[0] as Element).backgroundColor).toBe(
      tokenColour(chat, "--wait"),
    );
  },
};

/** The offer taken: the prompt that failed goes again, in its place after the sign-in. */
export const RetrySent: Story = {
  name: "Signed in, prompt sent again",
  render: signedOut,
  play: async ({ canvasElement }) => {
    const chat = await signInAgain(canvasElement);
    const root = () => chat.shadowRoot as ShadowRoot;
    root().querySelector<HTMLButtonElement>(".retry .ask-answer.default")?.click();
    await waitFor(() => expect(root().querySelector(".retry")).toBeNull());
    await waitFor(() =>
      expect(
        [...root().querySelectorAll(".message.user")].map((m) => m.textContent).join(),
      ).toContain("Now add a test for it."),
    );
    await waitFor(() => expect(chat.working).toBe(false));
  },
};

/**
 * Signed in without the Chat's own Continue, as a host does when its terminal
 * ends: the next sign-in asked for starts from its ways again, even when the
 * terminal of the last one is told of only then.
 */
export const SignInAskedAnew: Story = {
  name: "Signed in elsewhere, asked anew",
  render: signedOut,
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    const card = () => chat.shadowRoot?.querySelector(".signin") ?? null;
    const asksForWays = () =>
      waitFor(() => {
        expect(card()?.textContent).toContain("Anthropic Console");
        expect(card()?.textContent).not.toContain("then continue");
      });
    const press = () => card()?.querySelector<HTMLButtonElement>(".ask-answer")?.click();
    const signInElsewhere = async () => {
      chat.controller?.signedIn();
      await waitFor(() => expect(card()).toBeNull());
    };
    await asksForWays();

    chat.terminalSignIn = async () => null;
    press();
    await waitFor(() => expect(card()?.textContent).toContain("then continue"));
    await signInElsewhere();
    chat.send("Go on.");
    await asksForWays();

    let opened = () => {};
    chat.terminalSignIn = () =>
      new Promise((resolve) => {
        opened = () => resolve(null);
      });
    press();
    await signInElsewhere();
    chat.send("Go on.");
    await asksForWays();
    opened();
    await pause(0);
    await chat.updateComplete;
    await asksForWays();
  },
};

const apiKeyScenario: Story["render"] = (args, { globals }) =>
  frame(mount(scenario("api-key-sign-in"), args, globals.theme === "light" ? "light" : "dark"));

/** Chooses the API key way to sign in and types a key, which stays masked. */
async function typeKey(canvasElement: HTMLElement): Promise<AdroitChat> {
  const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
  const root = () => chat.shadowRoot as ShadowRoot;
  await waitFor(() => expect(root().querySelector(".signin")).not.toBeNull());
  const key = [...root().querySelectorAll<HTMLButtonElement>(".signin .ask-answer")].find((b) =>
    b.textContent?.includes("Gemini API key"),
  );
  await userEvent.click(key as HTMLElement);
  await waitFor(() => expect(root().querySelector(".signin-key input")).not.toBeNull());
  await userEvent.type(root().querySelector(".signin-key input") as HTMLElement, "AIza-story-key");
  return chat;
}

/** A way to sign in that takes an API key asks for it in a password field, the key masked. */
export const ApiKeySignIn: Story = {
  name: "API key sign-in",
  render: apiKeyScenario,
  play: async ({ canvasElement }) => {
    const chat = await typeKey(canvasElement);
    const root = chat.shadowRoot as ShadowRoot;
    expect(root.querySelector(".signin .ask-head .what")?.textContent).toBe("Sign in?");
    const field = root.querySelector(".signin-key input") as HTMLInputElement;
    expect(field.type).toBe("password");
    expect(field.value).toBe("AIza-story-key");
    const submit = root.querySelector(".signin-key button[type=submit]") as HTMLButtonElement;
    expect(submit.disabled).toBe(false);
    expect(getComputedStyle(submit).backgroundColor).toBe(tokenColour(chat, "--wait"));
    // A field of an open ask takes the yellow of waiting on the user, not the blue of working.
    expect(getComputedStyle(field).borderTopColor).toBe(tokenColour(chat, "--wait"));
  },
};

/** The key goes with the sign-in, and is left nowhere on the page. */
export const ApiKeySent: Story = {
  name: "API key sent with the sign-in",
  render: apiKeyScenario,
  play: async ({ canvasElement }) => {
    const chat = await typeKey(canvasElement);
    const root = () => chat.shadowRoot as ShadowRoot;
    await userEvent.click(root().querySelector(".signin-key button[type=submit]") as HTMLElement);
    await waitFor(() => expect(root().querySelector(".signin")).toBeNull());
    const agent = chat.connection as FakeAgent;
    expect(agent.signIns).toEqual([
      { methodId: "gemini-api-key", meta: { "api-key": "AIza-story-key" } },
    ]);
    expect(root().innerHTML).not.toContain("AIza-story-key");
  },
};

const LONG = `jj log -r 'trunk()..@ | @- | bookmarks() & ~remote_bookmarks()' -T 'change_id.short() ++ " " ++ description.first_line() ++ " " ++ author.email() ++ "\\n"' --no-graph --color never`;

/** Long lines in a tool box wrap, indentation kept; a section's button scrolls them instead. */
export const ToolBoxWrap: Story = {
  name: "Tool box wrap",
  args: { openTools: true },
  render: (args, { globals }) =>
    frame(
      mount(
        {
          id: "tool-box-wrap",
          title: "Tool box wrap",
          description: "A long command and a long output line.",
          steps: [
            { type: "user", text: "Show me the stack." },
            { type: "start" },
            {
              type: "tool",
              title: "`jj log`",
              kind: "execute",
              input: { command: LONG },
              output: `${"0123456789abcdef".repeat(14)}\n    indented line kept indented`,
            },
            { type: "stop" },
          ],
        },
        args,
        globals.theme === "light" ? "light" : "dark",
      ),
    ),
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    const pre = () => chat.shadowRoot?.querySelector<HTMLElement>(".tool-box .section.input pre");
    await waitFor(() => expect(pre()).toBeTruthy());
    expect(getComputedStyle(pre() as HTMLElement).whiteSpace).toBe("pre-wrap");
    chat.shadowRoot?.querySelector<HTMLButtonElement>(".section.input .wrap-toggle")?.click();
    await waitFor(() => expect(getComputedStyle(pre() as HTMLElement).whiteSpace).toBe("pre"));
    expect(chat.shadowRoot?.querySelector(".section.output.wrap")).not.toBeNull();
    // A section scrolls only when its content is taller than it may be: the
    // block around the code never scrolls, so the copy button in it adds none.
    for (const pre of chat.shadowRoot?.querySelectorAll<HTMLElement>(".section pre") ?? []) {
      expect(getComputedStyle(pre).overflowY).toBe("visible");
      const code = pre.querySelector("code") as HTMLElement;
      expect(code.scrollHeight).toBeLessThanOrEqual(code.clientHeight);
    }
    // The copy button fits within a single line of code, clear of the next section.
    const input = pre() as HTMLElement;
    await waitFor(() => expect(input.querySelector(".copy-button")).not.toBeNull());
    const button = (input.querySelector(".copy-button") as HTMLElement).getBoundingClientRect();
    expect(button.bottom).toBeLessThanOrEqual(input.getBoundingClientRect().bottom + 1);
  },
};

/** Paths and links open through the host: here a handler that only logs what it was asked to open. */
export const OpenLocations: Story = {
  name: "Open locations",
  args: { openTools: true },
  render: (args, { globals }) => {
    const chat = mount(scenario("many-tools"), args, globals.theme === "light" ? "light" : "dark");
    const opened: unknown[] = [];
    (window as unknown as { opened: unknown[] }).opened = opened;
    chat.openLocation = (location) => {
      opened.push(location);
      return true;
    };
    chat.addEventListener("open-link", (e) => opened.push((e as CustomEvent).detail));
    void chat.updateComplete.then(() =>
      chat.send(
        "Also look at @src/config.ts and @../lib/util.ts and [the docs](https://example.com/docs).",
      ),
    );
    return frame(chat);
  },
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    const opened = (window as unknown as { opened: Array<Record<string, unknown>> }).opened;
    const root = () => chat.shadowRoot;
    await waitFor(() => expect(root()?.querySelector(".tool-box a.loc")).toBeTruthy());
    root()?.querySelector<HTMLAnchorElement>(".tool-box a.loc")?.click();
    expect(opened.at(-1)).toMatchObject({ source: "tool", absolutePath: "/work/app/src" });

    const code = [...(root()?.querySelectorAll(".message.agent code") ?? [])].find(
      (c) => c.textContent === "src/server/login.ts",
    ) as HTMLElement;
    code.click();
    expect(opened.at(-1)).toMatchObject({ source: "code", path: "src/server/login.ts" });

    await waitFor(() => expect(root()?.querySelector(".message.user [data-md-link]")).toBeTruthy());
    const [mention, above] =
      root()?.querySelectorAll<HTMLElement>(".message.user [data-md-link]") ?? [];
    const docs = root()?.querySelector<HTMLElement>(".message.user a[href]");
    mention?.click();
    expect(opened.at(-1)).toMatchObject({
      source: "mention",
      absolutePath: "/work/app/src/config.ts",
    });
    above?.click();
    expect(opened.at(-1)).toMatchObject({ source: "mention", absolutePath: "/work/lib/util.ts" });
    docs?.click();
    expect(opened.at(-1)).toEqual({ url: "https://example.com/docs" });
  },
};

/**
 * Files named by their bare names, resolved through a host's file finder: one
 * opens, one offers the files the session read, one is said to be found nowhere.
 */
export const BareNames: Story = {
  name: "Files named without their folder",
  render: (args, { globals }) => {
    const chat = mount(scenario("bare-names"), args, globals.theme === "light" ? "light" : "dark");
    const opened: unknown[] = [];
    (window as unknown as { opened: unknown[] }).opened = opened;
    chat.fileFinder = fileFinder([...FAKE_FILES, "src/auth/session.ts"]);
    chat.openLocation = (location) => {
      opened.push(location);
      return true;
    };
    return frame(chat);
  },
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    const opened = (window as unknown as { opened: Array<Record<string, unknown>> }).opened;
    const root = () => chat.shadowRoot;
    const code = (text: string) =>
      [...(root()?.querySelectorAll<HTMLElement>(".message.agent code") ?? [])].find(
        (c) => c.textContent === text,
      );
    const items = () => [
      ...(root()?.querySelectorAll<HTMLElement>(".file-menu [role=menuitem]") ?? []),
    ];
    await waitFor(() => expect(code("routes.ts")).toBeTruthy());

    // A name the folder has once opens that file, its line kept.
    code("login.ts:17")?.click();
    await waitFor(() =>
      expect(opened.at(-1)).toMatchObject({
        path: "login.ts",
        line: 17,
        absolutePath: "/work/app/src/server/login.ts",
      }),
    );

    // A name no file has is said beside it, and goes away.
    code("routes.ts")?.click();
    await waitFor(() =>
      expect(root()?.querySelector(".unfound")?.textContent).toContain("routes.ts"),
    );
    expect(opened).toHaveLength(1);
    await waitFor(() => expect(root()?.querySelector(".unfound")).toBeNull(), { timeout: 5000 });

    // A name the session read in two folders offers both, the latest first, from the keys.
    code("session.ts")?.click();
    await waitFor(() => expect(items()).toHaveLength(2));
    expect(items().map((i) => i.textContent?.trim())).toEqual([
      "src/server/session.ts",
      "src/auth/session.ts",
    ]);
    expect(root()?.activeElement).toBe(items()[0]);
    await userEvent.keyboard("{ArrowDown}");
    expect(root()?.activeElement).toBe(items()[1]);
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(items()).toHaveLength(0));
    expect(opened).toHaveLength(1);

    code("session.ts")?.click();
    await waitFor(() => expect(items()).toHaveLength(2));
    items()[1]?.click();
    await waitFor(() =>
      expect(opened.at(-1)).toMatchObject({
        path: "session.ts",
        absolutePath: "/work/app/src/auth/session.ts",
      }),
    );
    expect(items()).toHaveLength(0);

    // Left open, as it is drawn.
    code("session.ts")?.click();
    await waitFor(() => expect(items()).toHaveLength(2));
  },
};

const ABSOLUTE_FILES = [
  "home/me/Documents/garden/garden 観察レポート- 夏の水やりを減らしてよいか.md",
  "home/me/Documents/garden/garden plan 植え替えリストの一覧（初版）.md",
  "tmp/scratchpad/slack.md",
  "etc/app/My Settings.toml",
  "tmp/2024/notes.md",
  ...FAKE_FILES.map((file) => `work/app/${file}`),
];

/** Files a reply names by their absolute paths, each a link as far as the host's file finder says it goes. */
export const AbsolutePaths: Story = {
  name: "Files named by their absolute paths",
  render: (args, { globals }) => {
    const chat = mount(
      scenario("absolute-paths"),
      args,
      globals.theme === "light" ? "light" : "dark",
    );
    const opened: unknown[] = [];
    const files = [...ABSOLUTE_FILES];
    Object.assign(window, { opened, files });
    chat.fileFinder = {
      existing: (paths) => fileFinder(files, "").existing(paths),
      find: (path) => fileFinder(files, "").find(path),
    };
    chat.openLocation = (location) => {
      opened.push(location);
      return true;
    };
    return frame(chat);
  },
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    const { opened, files } = window as unknown as {
      opened: Array<Record<string, unknown>>;
      files: string[];
    };
    const root = () => chat.shadowRoot as ShadowRoot;
    const links = () => [...root().querySelectorAll<HTMLElement>(".message.agent a.loc")];
    const slack = "/tmp/scratchpad/slack.md";
    const written = [
      `/${ABSOLUTE_FILES[0]}`,
      `/${ABSOLUTE_FILES[1]}`,
      slack,
      "/etc/app/My Settings.toml:12:3",
      "/work/app/src/main.ts",
      slack,
      // In the code blocks: a path on a line of its own, a folder after a flag, and
      // a path the highlighter splits at its number.
      slack,
      "/tmp/scratchpad",
      "/tmp/2024/notes.md",
    ];
    await waitFor(() => expect(links().map((l) => l.textContent)).toEqual(written));
    expect(links()[2]?.closest("li")?.textContent).toBe(`${slack}（Slack の下書き）`);
    const ini = root().querySelector(".message.agent pre code.language-ini") as HTMLElement;
    await waitFor(() => expect(ini.querySelector(".hljs-number")?.textContent).toBe("2024"));
    expect(ini.querySelector("a.loc")?.textContent).toBe("/tmp/2024/notes.md");
    expect(ini.textContent).toBe("notes=/tmp/2024/notes.md\n");

    links()[1]?.click();
    expect(opened.at(-1)).toEqual({
      path: written[1],
      absolutePath: written[1],
      source: "link",
    });
    links()[3]?.focus();
    await userEvent.keyboard("{Enter}");
    expect(opened.at(-1)).toEqual({
      path: "/etc/app/My Settings.toml",
      absolutePath: "/etc/app/My Settings.toml",
      line: 12,
      column: 3,
      source: "code",
    });
    expect(opened).toHaveLength(2);
    links()[3]?.blur();

    // A file written after the reply named it is a link once a turn ends.
    files.push("tmp/scratchpad/later.md");
    await chat.send("続けて");
    await waitFor(() =>
      expect(links().map((l) => l.textContent)).toContain("/tmp/scratchpad/later.md"),
    );

    // A longer path that turns up takes the place of the shorter one linked before it.
    const remark = `${slack}（Slack の下書き）`;
    files.push(remark.slice(1));
    await chat.send("もう一度");
    await waitFor(() => expect(links()[2]?.textContent).toBe(remark));
    links()[2]?.click();
    expect(opened.at(-1)).toMatchObject({ absolutePath: remark, source: "link" });
    files.pop();

    // A path at the end of a reply is as long as it is once the reply is complete.
    files.push("tmp/notes/a.md", "tmp/notes old.md");
    const reply = root().querySelector(".message.agent adroit-markdown") as HTMLElement;
    const view = document.createElement("adroit-markdown");
    for (const name of ["policy", "host", "theme", "paths"]) {
      Reflect.set(view, name, Reflect.get(reply, name));
    }
    Object.assign(view, { source: "See /tmp/notes old.md", streaming: true });
    // Beside the Chat, not in its transcript: a view that grows there marks new output.
    canvasElement.append(view);
    const last = () => [...view.querySelectorAll("a.loc")].map((l) => l.textContent);
    await waitFor(() => expect(last()).toEqual(["/tmp/notes"]));
    Object.assign(view, { streaming: false });
    await waitFor(() => expect(last()).toEqual(["/tmp/notes old.md"]));

    // A path with a double dash in it is drawn as typed, and linked whole.
    const dashed = "/tmp/claude/-Users-me--local-share-adroit/mock-dark.png";
    files.push(dashed.slice(1));
    Object.assign(view, { source: `Saved to ${dashed}.` });
    await waitFor(() => expect(last()).toEqual([dashed]));
    files.pop();

    // In a code block still being written, a line a newline closed is complete; only the last may grow.
    Object.assign(view, { source: "```\n/tmp/notes/a.md\n/tmp/notes old", streaming: true });
    await waitFor(() => expect(last()).toEqual(["/tmp/notes/a.md", "/tmp/notes"]));
    Object.assign(view, {
      source: "```\n/tmp/notes/a.md\n/tmp/notes old.md\n```",
      streaming: false,
    });
    await waitFor(() => expect(last()).toEqual(["/tmp/notes/a.md", "/tmp/notes old.md"]));

    // A finder that knows none of them takes the links out of a code block kept as it was drawn.
    const none = new PathLookup({ existing: async () => [], find: async () => [] });
    Object.assign(view, { paths: none });
    await waitFor(() => expect(last()).toEqual([]));
    Object.assign(view, { paths: Reflect.get(reply, "paths") });
    await waitFor(() => expect(last()).toEqual(["/tmp/notes/a.md", "/tmp/notes old.md"]));

    // The text on either side of a link already in a code block is not one path.
    Object.assign(view, {
      source: '<pre><code>/tmp/notes<a href="https://example.com/">x</a>/a.md</code></pre>',
      policy: { ...SAFE_MARKDOWN, rawHtml: "allow", highlight: "off" },
    });
    await waitFor(() => expect(last()).toEqual(["/tmp/notes"]));
    expect(view.querySelector("a.loc a, a a.loc")).toBeNull();
    Object.assign(view, { policy: Reflect.get(reply, "policy") });

    // A Markdown link to a `file:` URL opens the file the URL names.
    reply.after(view);
    files.push("work/app/C#.md", "work/app/a%20b.md");
    for (const [url, absolutePath, line] of [
      ["file:///work/app/My%20Notes.md", "/work/app/My Notes.md"],
      ["file:///work/app/src/main.rs", "/work/app/src/main.rs"],
      ["file:///work/app/Makefile", "/work/app/Makefile"],
      ["file:///work/app/notes.md#part", "/work/app/notes.md"],
      ["file:///work/app/src/main.rs#L10", "/work/app/src/main.rs", 10],
      ["file:///work/app/Makefile#L3", "/work/app/Makefile", 3],
      ["file:///work/app/C%23.md#L4", "/work/app/C#.md", 4],
      ["file:///work/app/a%2520b.md", "/work/app/a%20b.md"],
    ] as const) {
      Object.assign(view, { source: `See [${url}](${url})` });
      const link = () =>
        [...view.querySelectorAll<HTMLElement>("a, [data-md-link]")].find(
          (l) => l.textContent === url,
        );
      await waitFor(() => expect(link()).toBeTruthy());
      const before = opened.length;
      link()?.click();
      await waitFor(() => expect(opened).toHaveLength(before + 1));
      expect(opened.at(-1)).toMatchObject({ source: "link", absolutePath });
      expect(opened.at(-1)?.line).toBe(line);
    }
    files.splice(-2);
    view.remove();

    chat.linkifyPaths = false;
    await waitFor(() => expect(links()).toHaveLength(0));
    chat.linkifyPaths = true;
    await waitFor(() => expect(links().length).toBeGreaterThan(written.length));
    chat.scrollToStart();
  },
};

/** What the host opens by its name, such as another session by its code, is a link in messages and in the draft. */
export const References: Story = {
  name: "Names the host opens",
  render: (args, { globals }) => {
    const chat = mount(scenario("references"), args, globals.theme === "light" ? "light" : "dark");
    const opened: string[] = [];
    Object.assign(window, { opened });
    chat.references = sessionsNamed({ k2m4: "Fix the login", p7q9: "Write the docs" }, opened);
    return frame(chat);
  },
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    const { opened } = window as unknown as { opened: string[] };
    const root = () => chat.shadowRoot as ShadowRoot;
    const links = (within: string) => [...root().querySelectorAll<HTMLElement>(`${within} a.ref`)];
    const names = (within: string) => links(within).map((l) => l.textContent);
    await waitFor(() => expect(names(".message.agent")).toEqual(["#k2m4", "#p7q9", "#k2m4"]));
    expect(names(".message.user")).toEqual(["#k2m4", "#p7q9"]);
    expect(links(".message.agent")[0]?.title).toBe("Open Fix the login");

    const address = location.hash;
    links(".message.agent")[1]?.click();
    links(".message.user")[0]?.focus();
    await userEvent.keyboard("{Enter}");
    expect(opened).toEqual(["#p7q9", "#k2m4"]);
    expect(location.hash).toBe(address);
    links(".message.user")[0]?.blur();

    // A link that still leads somewhere is left as it is; the others come and go.
    const kept = links(".message.agent")[0];
    chat.references = sessionsNamed({ k2m4: "Renamed", zzzz: "New" }, opened);
    await waitFor(() => expect(names(".message.agent")).toEqual(["#k2m4", "#k2m4", "#zzzz"]));
    expect(links(".message.agent")[0]).toBe(kept);
    expect(kept?.title).toBe("Open Renamed");
    chat.references = null;
    await waitFor(() => expect(names("")).toEqual([]));
    chat.references = sessionsNamed({ k2m4: "Fix the login", p7q9: "Write the docs" }, opened);
    await waitFor(() => expect(names(".message.agent")).toHaveLength(3));

    // At the end of a reply still written, a name may be cut short.
    const reply = root().querySelector(".message.agent adroit-markdown") as HTMLElement;
    const view = document.createElement("adroit-markdown");
    for (const name of ["policy", "host", "theme", "references"]) {
      Reflect.set(view, name, Reflect.get(reply, name));
    }
    Object.assign(view, { source: "Ask #k2m4", streaming: true });
    reply.after(view);
    await waitFor(() => expect(view.textContent).toContain("#k2m4"));
    expect(view.querySelector("a.ref")).toBeNull();
    Object.assign(view, { streaming: false });
    await waitFor(() => expect(view.querySelector("a.ref")?.textContent).toBe("#k2m4"));
    // A path that holds a name is one path, however late the finder answers.
    let answer = () => {};
    const slow = new PathLookup({
      existing: (paths) =>
        new Promise((resolve) => {
          answer = () => resolve(paths.filter((path) => path === "/repo/fix #k2m4.md"));
        }),
      find: async () => [],
    });
    Object.assign(view, { source: "Read /repo/fix #k2m4.md, #k2m4", paths: slow });
    const linked = () => [...view.querySelectorAll("a")].map((l) => l.textContent);
    await waitFor(() => expect(linked()).toEqual(["#k2m4", "#k2m4"]));
    answer();
    await waitFor(() => expect(linked()).toEqual(["/repo/fix #k2m4.md", "#k2m4"]));
    Object.assign(view, { paths: null });
    // HTML in a message cannot make a link that opens one.
    Object.assign(view, {
      source: '<a class="ref" href="#">#p7q9</a>',
      policy: { ...SAFE_MARKDOWN, rawHtml: "allow" },
    });
    await waitFor(() => expect(view.textContent?.trim()).toBe("#p7q9"));
    const before = opened.length;
    // Its own address would take the test's page away.
    view.addEventListener("click", (e) => e.preventDefault(), { once: true });
    view.querySelector<HTMLElement>("a")?.click();
    expect(opened).toHaveLength(before);
    view.remove();

    // In the draft, a plain click on the name opens it and leaves the text as it was.
    chat.draft = "Ask #k2m4 again, not #zzzz";
    const token = () => root().querySelector<HTMLElement>(".tokens .token.opens");
    await waitFor(() => expect(token()?.textContent).toBe("#k2m4"));
    // Its mark lies right under the text, which alone is seen.
    const plain = root().querySelector(".tokens") as HTMLElement;
    const drawn = getComputedStyle(token() as HTMLElement);
    expect(drawn.color).toBe("rgba(0, 0, 0, 0)");
    expect(drawn.fontSize).toBe(getComputedStyle(plain).fontSize);
    const area = root().querySelector(".draft textarea") as HTMLTextAreaElement;
    const click = (x: number, more: MouseEventInit = {}) => {
      const box = (token() as HTMLElement).getBoundingClientRect();
      const at = { clientX: box.left + x, clientY: box.top + box.height / 2 };
      area.dispatchEvent(new PointerEvent("pointermove", at));
      area.dispatchEvent(new MouseEvent("click", { ...at, detail: 1, ...more }));
    };
    click(-4);
    expect(area.style.cursor).toBe("");
    click(4, { shiftKey: true });
    click(4, { detail: 2 });
    expect(opened).toHaveLength(before);
    area.setSelectionRange(4, 7);
    click(4);
    expect(opened).toHaveLength(before);
    area.setSelectionRange(6, 6);
    click(4);
    expect(area.style.cursor).toBe("pointer");
    expect(area.title).toBe("Open Fix the login");
    expect(opened.slice(before)).toEqual(["#k2m4"]);
    expect(chat.draft).toBe("Ask #k2m4 again, not #zzzz");
    area.dispatchEvent(new PointerEvent("pointerleave"));
    chat.scrollToStart();
  },
};

/** Sessions by their codes, as a host that runs several gives them. */
function sessionsNamed(sessions: Record<string, string>, opened: string[]): TextReferences {
  return {
    find: (text) =>
      [...text.matchAll(/(?<![\w#])#([a-z0-9]{4})(?!\w)/g)].flatMap((found) => {
        const title = sessions[found[1] ?? ""];
        return title ? [{ from: found.index, to: found.index + found[0].length, title }] : [];
      }),
    open: (reference) => opened.push(reference),
  };
}

/** A host whose file finder fails leaves the reply as it was written. */
export const AbsolutePathsUnanswered: Story = {
  name: "Files named by their absolute paths, the finder failing",
  render: (args, { globals }) => {
    const chat = mount(
      scenario("absolute-paths"),
      args,
      globals.theme === "light" ? "light" : "dark",
    );
    chat.openLocationEnabled = true;
    const asked: string[][] = [];
    Object.assign(window, { asked });
    chat.fileFinder = {
      existing: async (paths) => {
        asked.push(paths);
        throw new Error("the host went away");
      },
      find: async () => [],
    };
    return frame(chat);
  },
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    const { asked } = window as unknown as { asked: string[][] };
    await waitFor(() => expect(asked.length).toBeGreaterThan(0));
    await pause(50);
    const reply = chat.shadowRoot?.querySelector(".message.agent");
    expect(reply?.textContent).toContain("/tmp/scratchpad/slack.md（Slack の下書き）");
    expect(reply?.querySelector("a.loc")).toBeNull();
  },
};
