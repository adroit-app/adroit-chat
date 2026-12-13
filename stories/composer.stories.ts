import type {
  AdroitChat,
  MarkRange,
  PromptEditable,
  PromptInput,
  PromptInputClosed,
  PromptState,
} from "@adroit-app/chat-ui";
import { PromptChangeEvent, SAFE_MARKDOWN } from "@adroit-app/chat-ui";
import type { PromptDelivery } from "@adroit-app/chat-core";
import { type FakeAgent, fileProvider, SCENARIOS, type Scenario } from "@adroit-app/fake-agent";
import type { Meta, StoryObj } from "@storybook/web-components-vite";
import { css } from "lit";
import { expect, userEvent, waitFor } from "storybook/test";
import { CHAT_ARG_TYPES, type ChatArgs, clockNow, frame, mount, tokenColour } from "./play.ts";

const meta: Meta<ChatArgs> = {
  title: "Chat/Host input",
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

/** `s` played by an agent that delivers no prompt per prompt. */
function withoutDelivery(s: Scenario): Scenario {
  const { delivery: _, ...rest } = s;
  return rest;
}

/**
 * An input a host gives the Chat in `promptInput`: here one line, with the
 * mentions it is told of listed under it, as an embedded editor might draw
 * them its own way. Completion, recall, images and sending are the Chat's.
 */
class LineInput extends EventTarget implements PromptInput {
  readonly element = document.createElement("div");
  readonly #field = document.createElement("input");
  readonly field: HTMLElement = this.#field;
  readonly #hint = document.createElement("span");
  readonly #tokens = document.createElement("div");
  readonly styles = [
    css`
      .line-input {
        margin: 8px 12px 4px;
        padding: 6px 10px;
        border: 1px dashed #7a8aa0;
        border-radius: 6px;
        font: 13px/1.5 monospace;
      }
      .line-input .row {
        display: flex;
        gap: 1ch;
      }
      .line-input input {
        flex: 1;
        min-width: 0;
        border: 0;
        outline: none;
        background: transparent;
        color: inherit;
        font: inherit;
      }
      .line-input .hint {
        opacity: 0.5;
      }
      .line-input .marks:empty {
        display: none;
      }
      .line-input .token {
        margin-right: 1ch;
        padding: 0 4px;
        border-radius: 4px;
        background: rgba(122, 138, 160, 0.3);
      }
    `,
  ];

  constructor() {
    super();
    this.element.className = "line-input";
    this.#field.setAttribute("aria-label", "Host input");
    this.#hint.className = "hint";
    this.#tokens.className = "marks";
    const row = document.createElement("div");
    row.className = "row";
    row.append(this.#field, this.#hint);
    this.element.append(row, this.#tokens);
    const tell = () => this.dispatchEvent(new PromptChangeEvent(this.state));
    this.#field.addEventListener("input", tell);
    this.#field.addEventListener("click", tell);
  }

  get state(): PromptState {
    const text = this.#field.value;
    const start = this.#field.selectionStart ?? text.length;
    const end = this.#field.selectionEnd ?? start;
    const backward = this.#field.selectionDirection === "backward";
    return {
      text,
      caret: backward ? start : end,
      anchor: backward ? end : start,
      inserting: true,
    };
  }

  set(text: string, caret: number = text.length): void {
    this.#field.value = text;
    this.#field.setSelectionRange(caret, caret);
  }

  replace(from: number, to: number, text: string): void {
    this.#field.setRangeText(text, from, to, "end");
  }

  marks(ranges: readonly MarkRange[]): void {
    const text = this.#field.value;
    this.#tokens.replaceChildren(
      ...ranges.map(({ from, to }) => {
        const token = document.createElement("span");
        token.className = "token";
        token.textContent = text.slice(from, to);
        return token;
      }),
    );
  }

  hint(text: string | null): void {
    this.#hint.textContent = text ?? "";
  }

  placeholder(text: string): void {
    this.#field.placeholder = text;
  }

  editable(state: PromptEditable): void {
    this.#field.disabled = state === "disabled";
    this.#field.readOnly = state === "readonly";
  }

  focus(): void {
    this.#field.focus();
  }
}

function withHostInput(id: string, args: ChatArgs, theme: "light" | "dark"): AdroitChat {
  const chat = mount(scenario(id), args, theme);
  chat.promptInput = new LineInput();
  chat.completionProviders = [fileProvider()];
  return chat;
}

function field(chat: AdroitChat): HTMLInputElement {
  return chat.shadowRoot?.querySelector(".line-input input") as HTMLInputElement;
}

/** The host's input is written in the composer's card; the queued prompts and asks stay where they are. */
export const HostInput: Story = {
  name: "Host input",
  render: (args, { globals }) =>
    frame(withHostInput("queued", args, globals.theme === "light" ? "light" : "dark")),
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    await waitFor(() => expect(chat.shadowRoot?.querySelector(".queued-msg")).not.toBeNull());
    // The built-in text area is not drawn while the host's input is given.
    expect(chat.shadowRoot?.querySelector(".composer textarea")).toBeNull();
    const input = chat.shadowRoot?.querySelector(".composer .line-input") as HTMLElement;
    const transcript = chat.shadowRoot?.querySelector(".parts") as HTMLElement;
    expect(input.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      transcript.getBoundingClientRect().bottom,
    );
  },
};

/** Completion, mention tokens and sending work in the host's input as in the built-in one. */
export const HostInputCompletes: Story = {
  name: "Host input: completes and sends",
  render: (args, { globals }) =>
    frame(withHostInput("empty", args, globals.theme === "light" ? "light" : "dark")),
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    await chat.updateComplete;
    const line = field(chat);
    await waitFor(() => expect(line.disabled).toBe(false));
    line.focus();
    await userEvent.keyboard("Look at @src/ma");
    const labels = () =>
      [...(chat.shadowRoot?.querySelectorAll(".commands .command .name") ?? [])].map(
        (n) => n.textContent,
      );
    await waitFor(() => expect(labels()).toEqual(["main.ts"]));
    expect(line.getAttribute("aria-expanded")).toBe("true");
    await userEvent.keyboard("{Tab}");
    expect(line.value).toBe("Look at @src/main.ts ");
    expect(chat.draft).toBe("Look at @src/main.ts ");
    const tokens = () =>
      [...(chat.shadowRoot?.querySelectorAll(".line-input .token") ?? [])].map(
        (t) => t.textContent,
      );
    expect(tokens()).toEqual(["@src/main.ts"]);

    chat.draft = "Look at @src/main.ts please";
    await chat.updateComplete;
    expect(line.value).toBe("Look at @src/main.ts please");

    line.focus();
    await userEvent.keyboard("{Control>}{Enter}{/Control}");
    await waitFor(() => expect(line.value).toBe(""));
    await waitFor(() =>
      expect(chat.shadowRoot?.querySelector(".message.user")?.textContent).toContain(
        "Look at @src/main.ts please",
      ),
    );
  },
};

/** The host's input closes: the built-in one takes its place with the draft, and the host hears it. */
export const HostInputCloses: Story = {
  name: "Host input: closes",
  render: (args, { globals }) =>
    frame(withHostInput("empty", args, globals.theme === "light" ? "light" : "dark")),
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    await chat.updateComplete;
    const input = chat.promptInput as PromptInput;
    const line = field(chat);
    await waitFor(() => expect(line.disabled).toBe(false));
    line.focus();
    await userEvent.keyboard("half written");
    const closed: PromptInput[] = [];
    chat.addEventListener("prompt-input-closed", (e) =>
      closed.push((e as CustomEvent<PromptInputClosed>).detail.input),
    );

    input.dispatchEvent(new Event("prompt-closed"));
    await chat.updateComplete;

    expect(closed).toEqual([input]);
    expect(chat.promptInput).toBeNull();
    const area = chat.shadowRoot?.querySelector(".composer textarea") as HTMLTextAreaElement;
    expect(area.value).toBe("half written");
    expect(chat.shadowRoot?.activeElement).toBe(area);
  },
};

/** An ask takes the host's input's place, and its keys. */
export const HostInputKeys: Story = {
  name: "Host input keys",
  render: (args, { globals }) =>
    frame(withHostInput("permission", args, globals.theme === "light" ? "light" : "dark")),
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    const open = () => chat.shadowRoot?.querySelector(".asking");
    await waitFor(() => expect(open()).not.toBeNull());
    // The ask takes the host's input's place, and its keys.
    expect(chat.asking).toBe(true);
    expect(field(chat).getClientRects().length).toBe(0);
  },
};

/**
 * Composing instead gives the host's input back, where a number is text; the
 * ask, returned to, takes its number as the answer.
 */
export const HostInputAskAnswered: Story = {
  name: "Host input keys: the ask answered by its key",
  render: (args, { globals }) =>
    frame(withHostInput("permission", args, globals.theme === "light" ? "light" : "dark")),
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    const open = () => chat.shadowRoot?.querySelector(".asking");
    await waitFor(() => expect(open()).not.toBeNull());
    // The ask takes the host's input's place, and its keys.
    expect(chat.asking).toBe(true);
    expect(field(chat).getClientRects().length).toBe(0);

    chat.composeInstead();
    await chat.updateComplete;
    expect(chat.asking).toBe(false);
    chat.focusInput();
    expect(chat.shadowRoot?.activeElement).toBe(field(chat));
    // A number typed in the input is text, not an answer.
    await userEvent.keyboard("1");
    await userEvent.keyboard("{Escape}");
    expect(field(chat).value).toBe("1");
    expect(chat.openAsks).toBe(1);
    expect(chat.working).toBe(true);

    chat.composeInstead(false);
    await chat.updateComplete;
    chat.focusInput();
    expect(chat.shadowRoot?.activeElement?.classList.contains("asking")).toBe(true);
    await userEvent.keyboard("1");
    await waitFor(() => expect(chat.openAsks).toBe(0));
    expect(chat.shadowRoot?.querySelector(".ask-record")?.textContent).toContain("Allow once");
  },
};

/** An ask in the host's input's place, and the host's draft kept for when it closes. */
export const HostInputAsked: Story = {
  name: "Host input: asked",
  render: (args, { globals }) =>
    frame(withHostInput("parallel-asks", args, globals.theme === "light" ? "light" : "dark")),
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    await waitFor(() => expect(chat.openAsks).toBe(2));
    expect(chat.shadowRoot?.querySelector(".pager")?.textContent).toContain("1 of 2");
  },
};

/** The built-in composer: Enter writes a new line, the send key sends. */
export const ComposerKeys: Story = {
  name: "Composer keys",
  render: (args, { globals }) =>
    frame(mount(scenario("empty"), args, globals.theme === "light" ? "light" : "dark")),
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    await chat.updateComplete;
    const area = chat.shadowRoot?.querySelector("textarea") as HTMLTextAreaElement;
    area.focus();
    await userEvent.keyboard("one{Enter}two");
    expect(area.value).toBe("one\ntwo");
    await userEvent.keyboard("{Control>}{Enter}{/Control}");
    await waitFor(() => expect(area.value).toBe(""));
    await waitFor(() => expect(chat.shadowRoot?.querySelector(".message.user")).not.toBeNull());
  },
};

/** The send key is named in the composer's empty text, as the host's keys say; the toolbar spells out none. */
export const ComposerKeysShown: Story = {
  name: "Composer keys, shown",
  render: (args, { globals }) =>
    frame(mount(scenario("empty"), args, globals.theme === "light" ? "light" : "dark")),
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    await chat.updateComplete;
    const root = chat.shadowRoot as ShadowRoot;
    const area = root.querySelector("textarea") as HTMLTextAreaElement;
    expect(area.placeholder).toMatch(/^Ask anything, \/ for commands · (Cmd|Ctrl)\+Enter sends$/);
    expect(area.title).toBe("");
    expect(root.querySelector(".composer-foot")?.textContent?.trim()).toBe("");
    chat.keymap = { send: ["Enter"], newline: ["Shift+Enter"] };
    await waitFor(() =>
      expect(area.placeholder).toBe("Ask anything, / for commands · Enter sends"),
    );
  },
};

/** A host that chose Enter to send and Shift+Enter for a new line. */
export const EnterSends: Story = {
  name: "Composer keys: Enter sends",
  render: (args, { globals }) => {
    const chat = mount(scenario("empty"), args, globals.theme === "light" ? "light" : "dark");
    chat.keymap = { send: ["Enter"], newline: ["Shift+Enter"] };
    return frame(chat);
  },
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    await chat.updateComplete;
    const area = chat.shadowRoot?.querySelector("textarea") as HTMLTextAreaElement;
    area.focus();
    await userEvent.keyboard("one{Shift>}{Enter}{/Shift}two");
    expect(area.value).toBe("one\ntwo");
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(area.value).toBe(""));
  },
};

/**
 * A host gives each prompt context the agent reads with it: the agent is
 * sent the host's text beside the prompt, and the user's message shows only
 * what they wrote.
 */
export const PromptContextFromTheHost: Story = {
  name: "Context the host gives a prompt",
  render: (args, { globals }) => {
    const chat = mount(
      { ...scenario("empty"), context: true },
      args,
      globals.theme === "light" ? "light" : "dark",
    );
    chat.promptContext = () => ["The task timeline is empty: record your plan there."];
    return frame(chat);
  },
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    await chat.updateComplete;
    chat.send("Fix the login loop.");
    const agent = chat.connection as FakeAgent;
    await waitFor(() =>
      expect(agent.contexts).toEqual([["The task timeline is empty: record your plan there."]]),
    );
    const said = () => chat.shadowRoot?.querySelector<HTMLElement>(".message.user .markdown-body");
    await waitFor(() => expect(said()?.textContent?.trim()).toBe("Fix the login loop."));
  },
};

/** A prompt written over several lines keeps its lines in the user's message, Markdown and all. */
export const MultilinePrompt: Story = {
  name: "Multi-line prompt",
  render: (args, { globals }) =>
    frame(mount(scenario("empty"), args, globals.theme === "light" ? "light" : "dark")),
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    await chat.updateComplete;
    chat.send(
      "Fix the login loop.\nKeep the retry.\nThen run the tests:\n\n- `just test`\n- `just ci`",
    );
    const paragraph = () =>
      chat.shadowRoot?.querySelector<HTMLElement>(".message.user .markdown-body p");
    await waitFor(() => expect(paragraph()).toBeTruthy());
    // innerText reads the lines as drawn: soft breaks joined would read as one line.
    // biome-ignore lint/performance/useDomNodeTextContent: the lines as drawn are what is checked
    expect(paragraph()?.innerText).toBe(
      "Fix the login loop.\nKeep the retry.\nThen run the tests:",
    );
    expect(chat.shadowRoot?.querySelectorAll(".message.user .markdown-body li code")).toHaveLength(
      2,
    );
    // A nested list keeps its items line to line: the newlines between its tags draw nothing.
    chat.send("Steps:\n\n1. Shorten\n   - write the note\n   - stop\n2. Check");
    const nested = () =>
      chat.shadowRoot?.querySelectorAll<HTMLElement>(".message.user .markdown-body ol li li");
    await waitFor(() => expect(nested()).toHaveLength(2));
    const [first, second] = [...(nested() ?? [])];
    const lineHeight = Number.parseFloat(getComputedStyle(first as Element).lineHeight);
    const gap =
      (second as Element).getBoundingClientRect().top -
      (first as Element).getBoundingClientRect().bottom;
    expect(gap).toBeLessThan(lineHeight / 2);
    // The agent's replies keep Markdown's soft breaks.
    const reply = chat.shadowRoot?.querySelector<HTMLElement>(".message.agent .markdown-body p");
    if (reply) expect(getComputedStyle(reply).whiteSpace).not.toBe("pre-line");
  },
};

/** Ctrl+C stops the work, unless text is selected, which it then copies; Escape stops nothing. */
export const StopKey: Story = {
  name: "Stop key",
  render: (args, { globals }) =>
    frame(mount(scenario("queued"), args, globals.theme === "light" ? "light" : "dark")),
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    await waitFor(() => expect(chat.working).toBe(true));
    const press = (init: KeyboardEventInit) =>
      chat.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, composed: true, ...init }));

    press({ key: "Escape" });
    expect(chat.working).toBe(true);

    const message = chat.shadowRoot?.querySelector(".message.user") as HTMLElement;
    document.getSelection()?.selectAllChildren(message);
    press({ key: "c", ctrlKey: true });
    expect(chat.working).toBe(true);

    document.getSelection()?.removeAllRanges();
    press({ key: "c", ctrlKey: true });
    await waitFor(() => expect(chat.working).toBe(false));
  },
};

/** The composer at rest: one card, its text area and its toolbar, Send disabled with nothing to send. */
export const ComposerIdle: Story = {
  name: "Composer: idle",
  render: (args, { globals }) =>
    frame(mount(scenario("empty"), args, globals.theme === "light" ? "light" : "dark")),
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    await chat.updateComplete;
    const root = chat.shadowRoot as ShadowRoot;
    expect(root.querySelector<HTMLButtonElement>(".composer-button.send")?.disabled).toBe(true);
    expect(root.querySelector(".composer-button.stop")).toBeNull();
    // Nothing to send: an outline in the faintest text colour, no fill.
    const send = getComputedStyle(root.querySelector(".composer-button.send") as Element);
    expect(send.backgroundColor).toBe("rgba(0, 0, 0, 0)");
    expect(send.color).toBe(tokenColour(chat, "--text-4"));
    expect(send.boxShadow).toContain("inset");
  },
};

/** Text written: Send is ready, and its key is spelled out in its tooltip. */
export const ComposerTyping: Story = {
  name: "Composer: typing",
  render: (args, { globals }) =>
    frame(mount(scenario("reply"), args, globals.theme === "light" ? "light" : "dark")),
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    await chat.updateComplete;
    const root = chat.shadowRoot as ShadowRoot;
    const area = root.querySelector("textarea") as HTMLTextAreaElement;
    await userEvent.type(area, "Now add a test for the empty case.");
    const send = root.querySelector<HTMLButtonElement>(
      ".composer-button.send",
    ) as HTMLButtonElement;
    await waitFor(() => expect(send.disabled).toBe(false));
    expect(send.title).toMatch(/^Send \((Cmd|Ctrl)\+Enter\)$/);
    // Something to send: filled with the text colour, its arrow in the ground's, never blue.
    expect(getComputedStyle(send).backgroundColor).toBe(tokenColour(chat, "--text"));
    expect(getComputedStyle(send).color).toBe(tokenColour(chat, "--ground"));
    expect(getComputedStyle(send).backgroundColor).not.toBe(tokenColour(chat, "--run"));
  },
};

/** A line or two has no scrollbar; text taller than the field may grow scrolls. */
export const ComposerScrolls: Story = {
  name: "Composer: scrolls only when it must",
  render: (args, { globals }) =>
    frame(mount(scenario("reply"), args, globals.theme === "light" ? "light" : "dark")),
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    await chat.updateComplete;
    const area = chat.shadowRoot?.querySelector("textarea") as HTMLTextAreaElement;
    await userEvent.type(area, "/review");
    expect(getComputedStyle(area).overflowY).toBe("hidden");
    expect(area.scrollHeight).toBeLessThanOrEqual(area.clientHeight);
    area.value = Array.from({ length: 60 }, (_, i) => `line ${i}`).join("\n");
    area.dispatchEvent(new Event("input", { bubbles: true }));
    await waitFor(() => expect(getComputedStyle(area).overflowY).toBe("auto"));
  },
};

/**
 * While a turn runs: prompts sent meanwhile wait last in the conversation, as
 * faint copies of the user's message, each with its own buttons. On Claude
 * Code each goes next and can be sent now, held or taken back: the first is
 * sent now, and the agent side has yet to answer; the second is held until
 * the turn ends.
 */
export const ComposerRunning: Story = {
  name: "Composer: running",
  render: (args, { globals }) => {
    const chat = mount(
      { ...scenario("queued"), delivery: { now: "now", next: "next", recall: true } },
      args,
      globals.theme === "light" ? "light" : "dark",
    );
    const agent = chat.connection as FakeAgent;
    const deliver = agent.deliver;
    // An agent side that has not answered a send now yet, to show the prompt on its way.
    Object.assign(agent, {
      deliver: (key: string, delivery: PromptDelivery) =>
        delivery === "now" ? new Promise(() => {}) : deliver?.(key, delivery),
    });
    return frame(chat);
  },
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    const root = () => chat.shadowRoot as ShadowRoot;
    const ghosts = () => [...root().querySelectorAll<HTMLElement>(".queued-msg")];
    const button = (ghost: HTMLElement | undefined, label: string) =>
      ghost?.querySelector<HTMLButtonElement>(`.queued-btn[aria-label="${label}"]`) ?? null;
    const state = (ghost: HTMLElement | undefined) =>
      ghost?.querySelector(".queued-state")?.textContent?.trim();
    await waitFor(() => expect(ghosts()).toHaveLength(2));
    expect(root().querySelector(".parts-inner")?.lastElementChild).toBe(ghosts()[1]);
    expect(root().querySelector(".foot")).toBeNull();
    expect(state(ghosts()[0])).toBe(`Queued · ${clockNow()}`);

    await userEvent.click(button(ghosts()[0], "Send now") as HTMLButtonElement);
    await waitFor(() => expect(state(ghosts()[0])).toBe(`Sending… · ${clockNow()}`));
    for (const label of ["Send now", "Send after this turn", "Don't send"]) {
      expect(button(ghosts()[0], label)?.disabled).toBe(true);
    }

    await userEvent.click(button(ghosts()[1], "Send after this turn") as HTMLButtonElement);
    await waitFor(() => expect(state(ghosts()[1])).toBe(`After this turn · ${clockNow()}`));
    expect(button(ghosts()[1], "Send after this turn")?.disabled).toBe(true);
    expect(button(ghosts()[1], "Send now")?.disabled).toBe(false);
    expect(button(ghosts()[1], "Don't send")?.disabled).toBe(false);
  },
};

/**
 * On Codex, which takes a prompt sent now as one for its next step and cannot
 * give back one it was given: a prompt sent during a turn goes next and offers
 * no buttons, and one still held offers to send it into the turn.
 */
export const ComposerRunningOnCodex: Story = {
  name: "Composer: running on Codex",
  render: (args, { globals }) =>
    frame(
      mount(
        { ...scenario("queued"), delivery: { now: "next", next: "next", recall: false } },
        args,
        globals.theme === "light" ? "light" : "dark",
      ),
    ),
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    const root = () => chat.shadowRoot as ShadowRoot;
    const ghosts = () => [...root().querySelectorAll<HTMLElement>(".queued-msg")];
    await waitFor(() => expect(ghosts()).toHaveLength(2));
    for (const ghost of ghosts()) {
      expect(ghost.querySelectorAll(".queued-btn")).toHaveLength(0);
      expect(ghost.querySelector(".queued-state")?.textContent?.trim()).toBe(
        `Queued · ${clockNow()}`,
      );
    }
  },
};

/** A small picture to attach, drawn rather than shipped. */
function swatch(): string {
  const canvas = document.createElement("canvas");
  canvas.width = 160;
  canvas.height = 100;
  const g = canvas.getContext("2d") as CanvasRenderingContext2D;
  g.fillStyle = "hsl(200 70% 50%)";
  g.fillRect(0, 0, 160, 100);
  return canvas.toDataURL("image/png").split(",")[1] as string;
}

/**
 * Narrow, a ghost keeps its text readable: its state and buttons take a row of
 * their own above it. A prompt of images alone shows them clear of the buttons.
 */
export const ComposerQueuedNarrow: Story = {
  name: "Composer: queued, narrow and images alone",
  render: (args, { globals }) => {
    const chat = mount(scenario("queued"), args, globals.theme === "light" ? "light" : "dark");
    const box = frame(chat);
    box.style.gridTemplateColumns = "320px";
    return box;
  },
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    const root = () => chat.shadowRoot as ShadowRoot;
    const ghosts = () => [...root().querySelectorAll<HTMLElement>(".queued-msg")];
    await waitFor(() => expect(ghosts()).toHaveLength(2));
    chat.send("", { images: [{ data: swatch(), mimeType: "image/png" }] });
    await waitFor(() => expect(ghosts()).toHaveLength(3));
    await waitFor(() => expect(ghosts()[2]?.querySelector(".attachments img")).toBeTruthy());

    const box = (el: Element | null | undefined) => (el as Element).getBoundingClientRect();
    for (const ghost of ghosts().slice(0, 2)) {
      const text = box(ghost.querySelector("adroit-markdown"));
      expect(text.width).toBeGreaterThan(200);
      expect(text.top).toBeGreaterThanOrEqual(box(ghost.querySelector(".who")).bottom - 1);
    }
    const images = box(ghosts()[2]?.querySelector(".attachments"));
    expect(images.top).toBeGreaterThanOrEqual(box(ghosts()[2]?.querySelector(".who")).bottom - 1);
  },
};

/**
 * An agent side that gives prompts back but delivers none per prompt offers
 * only ×; a prompt taken back is written in the composer again.
 */
export const ComposerTakesBack: Story = {
  name: "Composer: a queued prompt taken back",
  render: (args, { globals }) =>
    frame(
      mount(
        withoutDelivery(scenario("queued")),
        args,
        globals.theme === "light" ? "light" : "dark",
      ),
    ),
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    const root = () => chat.shadowRoot as ShadowRoot;
    const ghosts = () => [...root().querySelectorAll<HTMLElement>(".queued-msg")];
    await waitFor(() => expect(ghosts()).toHaveLength(2));
    const labels = [...(ghosts()[0]?.querySelectorAll(".queued-btn") ?? [])].map((b) =>
      b.getAttribute("aria-label"),
    );
    expect(labels).toEqual(["Don't send"]);

    await userEvent.click(ghosts()[0]?.querySelector(".queued-btn") as HTMLButtonElement);

    await waitFor(() => expect(ghosts()).toHaveLength(1));
    expect(chat.draft).toBe("Also update the README badges when you're done.");
  },
};
