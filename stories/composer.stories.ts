import { actionOf, SAFE_MARKDOWN } from "@adroit-app/chat-ui";
import type { AdroitChat } from "@adroit-app/chat-ui";
import type { InputState } from "@adroit-app/chat-core";
import { SCENARIOS, type Scenario } from "@adroit-app/fake-agent";
import type { Meta, StoryObj } from "@storybook/web-components-vite";
import { expect, userEvent, waitFor } from "storybook/test";
import { CHAT_ARG_TYPES, type ChatArgs, frame, mount } from "./play.ts";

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

/**
 * The input a host puts in the composer's place: here a contenteditable line,
 * as an embedded editor would be. It reads the Chat's keymap, so its keys
 * send and steer as the built-in composer's do.
 */
function hostInput(chat: AdroitChat): HTMLElement {
  const input = document.createElement("div");
  input.slot = "composer";
  input.contentEditable = "true";
  input.setAttribute("role", "textbox");
  input.setAttribute("aria-label", "Host input");
  input.style.cssText =
    "margin:8px 16px 14px;padding:10px 12px;border:1px dashed #7a8aa0;border-radius:6px;font:13px/1.5 monospace;min-height:20px;outline:none";
  const show = (state: InputState) => {
    input.dataset.working = String(state.working);
    input.dataset.canSteer = String(state.canSteer);
    input.title = state.canSteer ? "Working: the steer key sends now" : "The send key sends";
  };
  chat.addEventListener("input-state-change", (e) => show((e as CustomEvent<InputState>).detail));
  input.addEventListener("keydown", (e) => {
    const action = actionOf(e, chat.effectiveKeymap);
    if (action !== "send" && action !== "steer") return;
    e.preventDefault();
    chat.send(input.textContent ?? "", { delivery: action === "steer" ? "steer" : "after" });
    input.textContent = "";
  });
  return input;
}

function withHostInput(id: string, args: ChatArgs, theme: "light" | "dark"): AdroitChat {
  const chat = mount(scenario(id), args, theme);
  chat.append(hostInput(chat));
  return chat;
}

/** The Chat's own composer gives way to the host's input; the queue and asks stay. */
export const HostInput: Story = {
  name: "Host input",
  render: (args, { globals }) =>
    frame(withHostInput("queued", args, globals.theme === "light" ? "light" : "dark")),
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    const input = chat.querySelector<HTMLElement>('[slot="composer"]') as HTMLElement;
    await waitFor(() => expect(chat.shadowRoot?.querySelector(".queued")).not.toBeNull());
    // The Chat's own composer stays as the slot's fallback, drawn nowhere.
    expect(chat.shadowRoot?.querySelector("textarea")?.getClientRects().length ?? 0).toBe(0);
    const queue = chat.shadowRoot?.querySelector(".foot") as HTMLElement;
    expect(input.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      queue.getBoundingClientRect().bottom,
    );
  },
};

/** Focus moves between the host's input and the transcript; the input's keys stay its own. */
export const HostInputKeys: Story = {
  name: "Host input keys",
  render: (args, { globals }) =>
    frame(withHostInput("permission", args, globals.theme === "light" ? "light" : "dark")),
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    const input = chat.querySelector<HTMLElement>('[slot="composer"]') as HTMLElement;
    const open = () => chat.shadowRoot?.querySelector(".asking");
    await waitFor(() => expect(open()).not.toBeNull());
    // The ask takes the host's input's place, and its keys.
    expect(chat.asking).toBe(true);
    expect(input.getClientRects().length).toBe(0);

    chat.composeInstead();
    await chat.updateComplete;
    expect(chat.asking).toBe(false);
    chat.focusInput();
    expect(document.activeElement).toBe(input);
    await userEvent.keyboard("1");
    await userEvent.keyboard("{Escape}");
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
    expect(root.querySelector(".delivery")).toBeNull();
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

/** While a turn runs: Stop, and the choice of when the next prompt goes. */
export const ComposerRunning: Story = {
  name: "Composer: running",
  render: (args, { globals }) => {
    const chat = mount(scenario("queued"), args, globals.theme === "light" ? "light" : "dark");
    // An agent side that can stop its work for a prompt, as acp-adapter's.
    Object.assign(chat.connection as object, { abilities: { steer: true, withdraw: true } });
    return frame(chat);
  },
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    const root = () => chat.shadowRoot as ShadowRoot;
    await waitFor(() => expect(root().querySelector(".delivery")).not.toBeNull());
    expect(root().querySelector(".composer-button.stop")).not.toBeNull();
    const [after, steer] = [...root().querySelectorAll<HTMLButtonElement>(".delivery button")];
    expect(after?.getAttribute("aria-checked")).toBe("true");
    await userEvent.click(steer as HTMLButtonElement);
    await waitFor(() => expect(steer?.getAttribute("aria-checked")).toBe("true"));
  },
};
