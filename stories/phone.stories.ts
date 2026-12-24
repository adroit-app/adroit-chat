import type { SessionUpdate } from "@adroit-app/chat-core";
import { type AdroitChat, SAFE_MARKDOWN } from "@adroit-app/chat-ui";
import { SCENARIOS, type Scenario } from "@adroit-app/fake-agent";
import type { Meta, StoryObj } from "@storybook/web-components-vite";
import { expect, userEvent, waitFor } from "storybook/test";
import { CHAT_ARG_TYPES, type ChatArgs, frame, mount } from "./play.ts";

const meta: Meta<ChatArgs> = {
  title: "Chat/Phone",
  args: { pace: "end", openTools: true, ...SAFE_MARKDOWN },
  argTypes: CHAT_ARG_TYPES,
};
export default meta;

type Story = StoryObj<ChatArgs>;

const theme = (globals: Record<string, unknown>) => (globals.theme === "light" ? "light" : "dark");

/** `chat` as wide as a phone, its text as large as Adroit draws it there. */
function phone(chat: AdroitChat, width = 390): HTMLElement {
  chat.fontScale = 1.2;
  const box = frame(chat);
  box.style.gridTemplateColumns = `${width}px`;
  return box;
}

const overhang = (el: Element) => el.scrollWidth - el.clientWidth;

const PATH = "/Users/me/src/github.com/example/dotfiles/home/claude/CLAUDE.md";
const ATTACHED = `${"0123456789abcdef".repeat(4)}.png`;

const wide: Scenario = {
  id: "phone-wide",
  title: "Content wider than a phone",
  description:
    "A long attachment name, a long edited path, a wide table and a long line of output.",
  steps: [
    {
      type: "update",
      update: {
        sessionUpdate: "user_message",
        messageId: "u1",
        content: [
          { type: "text", text: "Match the notes to this." },
          { type: "resource_link", name: ATTACHED, uri: `file:///tmp/${ATTACHED}` },
        ],
      } as SessionUpdate,
    },
    { type: "start" },
    {
      type: "tool",
      title: "Edit CLAUDE.md",
      kind: "edit",
      input: { file_path: PATH },
      content: [
        {
          type: "diff",
          changes: [{ operation: "modify", path: PATH }],
          patch: { format: "git_patch", text: "@@ -1 +1 @@\n-# Notes\n+# Working notes" },
        },
      ],
    },
    {
      type: "tool",
      title: "`cat build.log`",
      kind: "execute",
      input: { command: "cat build.log" },
      output: `\`\`\`\n${"compiled ".repeat(20)}in 12s\n\`\`\``,
    },
    {
      type: "say",
      text: [
        "| Package | Version | Released | Maintainer | Repository |",
        "| --- | --- | --- | --- | --- |",
        "| `chat-core` | `0.22.3` | `2026-12-21` | `example-maintainer` | `example/chat-core` |",
      ].join("\n"),
    },
    { type: "stop" },
  ],
};

/**
 * On a phone the conversation never moves sideways: a long path and a long
 * attachment name wrap, whole, and a table and unwrapped tool output each
 * scroll in their own box.
 */
export const WideContent: Story = {
  name: "Phone: wide content",
  render: (args, { globals }) => phone(mount(wide, args, theme(globals))),
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    const find = (selector: string) =>
      chat.shadowRoot?.querySelector<HTMLElement>(selector) as HTMLElement;
    await waitFor(
      () => {
        for (const part of [
          ".attachments .link",
          ".section.diff-0 .path",
          ".message.agent table",
          ".section.output pre > code",
        ])
          expect(find(part)).toBeTruthy();
      },
      { timeout: 5000 },
    );
    find(".section.output .wrap-toggle").click();
    await waitFor(() => expect(find(".section.output.scroll")).toBeTruthy());

    const parts = find(".parts");
    expect(overhang(parts)).toBe(0);
    const edge = parts.getBoundingClientRect().right;
    expect(find(".attachments .link").getBoundingClientRect().right).toBeLessThanOrEqual(edge);

    // What does overflow, whatever it is, gives a finger nothing to drag.
    expect(getComputedStyle(parts).overflowX).toBe("hidden");

    const scrolls = (from: HTMLElement) => {
      for (let el = from; el !== parts; el = el.parentElement as HTMLElement) {
        if (overhang(el) > 0 && /auto|scroll/.test(getComputedStyle(el).overflowX)) return true;
      }
      return false;
    };
    expect(scrolls(find(".message.agent table"))).toBe(true);
    expect(scrolls(find(".section.output pre > code"))).toBe(true);
  },
};

const formula: Scenario = {
  id: "phone-formula",
  title: "A formula wider than a phone",
  description: "A display formula, wide and tall.",
  steps: [
    { type: "user", text: "Write the sum out." },
    { type: "start" },
    {
      type: "say",
      text: [
        "Written out:",
        "",
        "$$",
        "\\sum_{k=0}^{n} \\frac{a_k}{k!} x^k = a_0 + a_1 x + \\frac{a_2}{2} x^2 + \\frac{a_3}{6} x^3 + \\frac{a_4}{24} x^4 + \\cdots + \\frac{a_n}{n!} x^n",
        "$$",
        "",
        "and it converges.",
      ].join("\n"),
    },
    { type: "stop" },
  ],
};

/** A display formula wider than a phone scrolls in its place, its height whole. */
export const WideFormula: Story = {
  name: "Phone: a wide formula",
  args: { math: true },
  render: (args, { globals }) => phone(mount(formula, args, theme(globals))),
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    const shown = () => chat.shadowRoot?.querySelector(".katex-display") as Element;
    await waitFor(() => expect(shown()).toBeTruthy(), { timeout: 5000 });
    await document.fonts.ready;
    expect(overhang(chat.shadowRoot?.querySelector(".parts") as Element)).toBe(0);
    expect(overhang(shown())).toBeGreaterThan(0);
    expect(getComputedStyle(shown()).overflowX).toBe("auto");
    expect(shown().scrollHeight).toBeLessThanOrEqual(shown().clientHeight);
  },
};

const LEVELS = Array.from({ length: 18 }, (_, i) => i);

const blocks: Scenario = {
  id: "phone-blocks",
  title: "Blocks wider than a phone",
  description: "A long inline formula, HTML of a fixed width, and a list and a quote nested deep.",
  steps: [
    { type: "user", text: "Show me what does not fit." },
    { type: "start" },
    {
      type: "say",
      text: [
        "The mean $\\frac{x_1 + x_2 + x_3 + x_4 + x_5 + x_6 + x_7 + x_8 + x_9 + x_{10} + x_{11} + x_{12} + x_{13} + x_{14} + x_{15} + x_{16}}{16}$ of them all.",
        "",
        '<div style="width:700px;display:flex;justify-content:space-between;background:#4a6fa5;color:#fff"><b>Start</b><b class="end">End</b></div>',
        "",
        ...LEVELS.map((i) => `${"  ".repeat(i)}- item ${i + 1}`),
        "",
        `${"> ".repeat(LEVELS.length)}quoted`,
        "",
        "A plain paragraph after them.",
      ].join("\n"),
    },
    { type: "stop" },
  ],
};

/**
 * What is wider than a phone in a message scrolls in its place, to its very
 * end and with its height whole; the text around it stays still.
 */
export const WideBlocks: Story = {
  name: "Phone: wide blocks in a message",
  args: { math: true, rawHtml: "allow" },
  render: (args, { globals }) => phone(mount(blocks, args, theme(globals))),
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    const all = (selector: string) => [
      ...(chat.shadowRoot?.querySelectorAll<HTMLElement>(`.message.agent ${selector}`) ?? []),
    ];
    await waitFor(() => expect(all("blockquote p")).toHaveLength(1));
    // A formula is drawn once it is in view.
    chat.scrollToStart();
    await waitFor(() => expect(all(".katex")).toHaveLength(1), { timeout: 5000 });
    await document.fonts.ready;
    const parts = chat.shadowRoot?.querySelector(".parts") as Element;
    expect(overhang(parts)).toBe(0);

    const edge = parts.getBoundingClientRect().right;
    for (const [what, end] of [
      ["formula", all(".katex-html").at(-1)],
      ["HTML", all(".end").at(-1)],
      ["list", all("li").at(-1)],
      ["quote", all("blockquote p").at(-1)],
    ] as const) {
      let box = end?.parentElement as Element;
      while (box !== parts && !/auto|scroll/.test(getComputedStyle(box).overflowX)) {
        box = box.parentElement as Element;
      }
      expect(box, what).not.toBe(parts);
      expect(overhang(box), what).toBeGreaterThan(0);
      expect(box.scrollHeight, what).toBeLessThanOrEqual(box.clientHeight);
      box.scrollLeft = box.scrollWidth;
      const text = document.createRange();
      text.selectNodeContents(end as Element);
      expect(text.getBoundingClientRect().right, what).toBeLessThanOrEqual(edge);
      box.scrollLeft = 0;
    }
  },
};

const COMMAND = "rm -rf dist target node_modules/.cache";

const asks: Scenario = {
  id: "phone-asks",
  title: "A permission asked on a phone",
  description: "A tool with a long title waits for permission.",
  steps: [
    { type: "user", text: "Clean the build." },
    { type: "start" },
    {
      type: "update",
      update: {
        sessionUpdate: "tool_call_update",
        toolCallId: "rm",
        title: `\`${COMMAND}\``,
        kind: "delete",
        status: "pending",
        rawInput: { command: COMMAND },
      } as SessionUpdate,
    },
    {
      type: "permission",
      request: {
        title: `Run \`${COMMAND}\`?`,
        subject: { type: "command", command: COMMAND, cwd: "/work/app", toolCallId: "rm" },
        options: [
          { optionId: "once", name: "Allow once", kind: "allow_once" },
          { optionId: "reject", name: "Reject", kind: "reject_once" },
        ],
      },
    },
  ],
};

/**
 * On the narrowest phone, a waiting tool's row holds both its title and
 * the words that call for the user, and the card's key hint has a line to itself.
 */
export const NarrowPermission: Story = {
  name: "Phone: a permission on a narrow phone",
  args: { openTools: false },
  render: (args, { globals }) => phone(mount(asks, args, theme(globals)), 320),
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    const find = (selector: string) => chat.shadowRoot?.querySelector(selector) as Element;
    const box = (selector: string) => find(selector).getBoundingClientRect();
    await waitFor(() => {
      expect(find(".tool .waiting")).toBeTruthy();
      expect(find(".ask-foot .hint")).toBeTruthy();
    });
    const row = box(".tool > summary");
    expect(box(".tool .waiting").right).toBeLessThanOrEqual(row.right);
    expect(box(".tool > summary > .chevron").right).toBeLessThanOrEqual(row.right);
    expect(box(".tool .title").width).toBeGreaterThan(row.width / 4);
    expect(overhang(find(".parts"))).toBe(0);

    expect(box(".ask-foot .link").top).toBeGreaterThanOrEqual(box(".ask-foot .hint").bottom);
  },
};

/** What `make` returns, made where the page answers as a device with a touch screen and no pointer. */
function onTouch<T>(make: () => T): T {
  const real = window.matchMedia;
  window.matchMedia = (query) =>
    real.call(window, query.includes("pointer: coarse") ? "all" : query);
  try {
    return make();
  } finally {
    window.matchMedia = real;
  }
}

/** With no keyboard to press them on, no key is named: not in the card, nor in the composer behind it. */
export const TouchPermission: Story = {
  name: "Phone: a permission on a touch screen",
  args: { openTools: false },
  render: (args, { globals }) => phone(onTouch(() => mount(asks, args, theme(globals)))),
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    const all = (selector: string) => [...(chat.shadowRoot?.querySelectorAll(selector) ?? [])];
    const texts = (selector: string) => all(selector).map((el) => el.textContent?.trim());
    await waitFor(() => expect(texts(".ask-answer")).toEqual(["Allow once", "Reject"]));
    expect(all("kbd")).toHaveLength(0);
    expect(texts(".ask-foot")).toEqual(["Write a message instead"]);
    const reason = all(".ask-reason")[0] as HTMLInputElement;
    expect(reason.placeholder).not.toContain("Enter");
    expect(reason.placeholder).toContain("Reject");

    chat.composeInstead(true);
    await waitFor(() => expect(all("textarea")).toHaveLength(1));
    const { placeholder } = all("textarea")[0] as HTMLTextAreaElement;
    expect(placeholder).not.toBe("");
    expect(placeholder).not.toContain("Enter");
    chat.composeInstead(false);
    await waitFor(() => expect(all(".ask-foot")).toHaveLength(1));
  },
};

/** What the user wrote in the card goes to the agent with a tap on the option that rejects. */
export const TouchRejectWithReason: Story = {
  name: "Phone: a permission rejected with a reason by touch",
  args: { openTools: false },
  render: TouchPermission.render,
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    const all = (selector: string) => [
      ...(chat.shadowRoot?.querySelectorAll<HTMLElement>(selector) ?? []),
    ];
    await waitFor(() => expect(all(".ask-reason")).toHaveLength(1));
    await userEvent.type(all(".ask-reason")[0] as HTMLElement, "Only remove dist.");
    const reject = all(".ask-answer").find((el) => el.textContent?.trim() === "Reject");
    await userEvent.click(reject as HTMLElement);
    await waitFor(() => {
      expect(all(".ask.open")).toHaveLength(0);
      expect(chat.shadowRoot?.querySelector(".chat")?.textContent).toContain("Only remove dist.");
    });
  },
};

const MODELS = ["Opus 5.5 with a million tokens of context", "Sonnet 5.5 for everyday work"];

/** An agent at work whose settings have long names, and which says how full its context is. */
const settingsAtWork: Scenario = {
  id: "phone-settings",
  title: "Settings with long names on a phone",
  description: "The agent works, its settings named at length and its context window filling.",
  configOptions: [
    ["mode", "Permission mode", "mode", ["Bypass permissions", "Accept edits automatically"]],
    ["model", "Model", "model", MODELS],
    ["effort", "Effort", "thought_level", ["Extra high (slowest)", "Medium"]],
  ].map(([configId, name, category, names]) => ({
    type: "select",
    configId,
    name,
    category,
    currentValue: (names as string[])[0],
    options: (names as string[]).map((n) => ({ value: n, name: n })),
  })) as Scenario["configOptions"],
  breakdown: SCENARIOS.find((s) => s.id === "context-breakdown")?.breakdown,
  steps: [
    { type: "user", text: "Move the session store to IndexedDB." },
    { type: "start" },
    { type: "say", text: "Opening the database first." },
    {
      type: "update",
      update: { sessionUpdate: "usage_update", used: 200_000, size: 200_000 } as SessionUpdate,
    },
  ],
};

/** Why a finger on the middle of `target` would not reach it in `chat`, or null when it would. */
function outOfReach(chat: AdroitChat, target: Element): string | null {
  const box = chat.getBoundingClientRect();
  const { left, right, top, bottom, width, height } = target.getBoundingClientRect();
  if (left < box.left || right > box.right || top < box.top || bottom > box.bottom) {
    return `at ${[left, right, top, bottom].map(Math.round)}, outside ${box.width} x ${box.height}`;
  }
  if (width < 28 || height < 28) return `only ${Math.round(width)} x ${Math.round(height)}`;
  const hit = chat.shadowRoot?.elementFromPoint(left + width / 2, top + height / 2);
  return hit && target.contains(hit) ? null : `covered by ${hit?.className || hit?.tagName}`;
}

/**
 * However large its text, on a phone every control under the composer's text
 * is inside it and takes a press, Send with Stop, and a setting's choices
 * open within the screen.
 */
export const LargeComposer: Story = {
  name: "Phone: the composer in large text",
  render: (args, { globals }) => phone(mount(settingsAtWork, args, theme(globals))),
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    const box = chat.parentElement as HTMLElement;
    const all = (selector: string) => [
      ...(chat.shadowRoot?.querySelectorAll<HTMLElement>(selector) ?? []),
    ];
    chat.draft = "Then the reads.";
    await waitFor(() => {
      expect(all(".composer-pick")).toHaveLength(3);
      expect(all("button.composer-context")).toHaveLength(1);
      expect(all(".composer-button")).toHaveLength(2);
    });

    const show = async (width: number, scale: number) => {
      box.style.gridTemplateColumns = `${width}px`;
      chat.fontScale = scale;
      await chat.updateComplete;
    };
    const problems: string[] = [];
    for (const width of [320, 390]) {
      for (const scale of [1.2, 1.5, 1.8, 2.4]) {
        await show(width, scale);
        const check = (what: string, target: Element) => {
          const why = outOfReach(chat, target);
          if (why) problems.push(`${width}px at ${scale}: ${what} ${why}`);
        };
        for (const button of all(".composer-foot button")) {
          check(button.getAttribute("aria-label") ?? "", button);
        }
        for (const pick of all(".composer-pick > button")) {
          await userEvent.click(pick);
          await waitFor(() => expect(all(".pick-choice")).toHaveLength(2));
          for (const choice of all(".pick-choice")) {
            choice.scrollIntoView({ block: "nearest" });
            check(`the choice ${choice.textContent?.trim()}`, choice);
          }
          await userEvent.keyboard("{Escape}");
          await waitFor(() => expect(all(".pick-choice")).toHaveLength(0));
        }
      }
    }
    expect(problems.join("\n")).toBe("");
    await show(390, 1.5);
  },
};
