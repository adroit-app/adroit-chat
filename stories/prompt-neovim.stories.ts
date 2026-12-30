import type { AdroitChat, PromptInputClosed } from "@adroit-app/chat-ui";
import { SAFE_MARKDOWN } from "@adroit-app/chat-ui";
import { neovimPrompt } from "@adroit-app/chat-ui/prompt-neovim";
import { type FakeAgent, fileProvider, SCENARIOS, type Scenario } from "@adroit-app/fake-agent";
import type { Meta, StoryObj } from "@storybook/web-components-vite";
import { expect, userEvent, waitFor } from "storybook/test";
import { FakeNeovim } from "./fake-neovim.ts";
import { CHAT_ARG_TYPES, type ChatArgs, frame, mount } from "./play.ts";

const meta: Meta<ChatArgs> = {
  title: "Chat/Neovim input",
  args: { pace: "end", openTools: false, ...SAFE_MARKDOWN },
  argTypes: CHAT_ARG_TYPES,
};
export default meta;

type Story = StoryObj<ChatArgs>;

const empty = SCENARIOS.find((s) => s.id === "empty") as Scenario;

/** A Chat whose prompt is written in Neovim, run by a fake host, once it opens. */
function withNeovim(args: ChatArgs, theme: "light" | "dark", draft = ""): HTMLElement {
  const chat = mount(empty, args, theme);
  chat.completionProviders = [fileProvider()];
  void chat.updateComplete.then(async () => {
    (chat.connection as FakeAgent).play([
      {
        type: "update",
        update: {
          sessionUpdate: "available_commands_update",
          availableCommands: [
            { name: "review", description: "Review a pull request", input: { hint: "<pr>" } },
          ],
        } as never,
      },
    ]);
    chat.promptInput = await neovimPrompt(new FakeNeovim(), { background: theme });
    if (draft) chat.draft = draft;
  });
  return frame(chat);
}

async function neovim(canvasElement: HTMLElement) {
  const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
  const root = () => chat.shadowRoot as ShadowRoot;
  await waitFor(() => expect(root().querySelector(".composer .neovim")).not.toBeNull());
  const field = root().querySelector(".neovim-input") as HTMLTextAreaElement;
  const lines = () =>
    [...root().querySelectorAll<HTMLElement>(".neovim-line")].map((l) => l.textContent);
  return { chat, root, field, lines };
}

/** Text typed in Neovim is the draft; `@` completes from the Chat's list, and the mention is a token. */
export const NeovimCompletes: Story = {
  name: "Neovim input: completes",
  render: (args, { globals }) => withNeovim(args, globals.theme === "light" ? "light" : "dark"),
  play: async ({ canvasElement }) => {
    const { chat, root, field, lines } = await neovim(canvasElement);
    field.focus();
    await userEvent.keyboard("Look at @src/ma");
    await waitFor(() => expect(lines()).toEqual(["Look at @src/ma "]));
    const labels = () =>
      [...root().querySelectorAll(".commands .command .name")].map((n) => n.textContent);
    await waitFor(() => expect(labels()).toEqual(["main.ts"]));
    expect(field.getAttribute("aria-expanded")).toBe("true");

    await userEvent.keyboard("{Tab}");

    await waitFor(() => expect(chat.draft).toBe("Look at @src/main.ts "));
    await waitFor(() =>
      expect(
        [...root().querySelectorAll<HTMLElement>(".neovim-line span")].some(
          (s) => s.textContent === "@src/main.ts" && s.style.backgroundColor !== "",
        ),
      ).toBe(true),
    );
  },
};

/** A name the host opens is a token too, and a click on its cells opens it. */
export const NeovimOpens: Story = {
  name: "Neovim input: opens a name",
  render: (args, { globals }) =>
    withNeovim(args, globals.theme === "light" ? "light" : "dark", "続きは #k2m4 へ"),
  play: async ({ canvasElement }) => {
    const { chat, root, lines } = await neovim(canvasElement);
    const opened: string[] = [];
    chat.references = {
      find: (text) => {
        const at = text.indexOf("#k2m4");
        return at < 0 ? [] : [{ from: at, to: at + 5, title: "Fix the login" }];
      },
      open: (reference) => opened.push(reference),
    };
    await waitFor(() => expect(lines()[0]).toContain("#k2m4"));
    const name = () =>
      [...root().querySelectorAll<HTMLElement>(".neovim-line span")].find(
        (s) => s.textContent === "#k2m4" && s.style.backgroundColor !== "",
      );
    await waitFor(() => expect(name()).toBeTruthy());
    const click = (x: number) => {
      const box = (name() as HTMLElement).getBoundingClientRect();
      const at = { clientX: box.left + x, clientY: box.top + 4, bubbles: true, detail: 1 };
      name()?.dispatchEvent(new MouseEvent("click", at));
    };
    click(-4);
    expect(opened).toEqual([]);
    click(4);
    expect(opened).toEqual(["#k2m4"]);

    // Text written right after the name leaves it one that opens.
    const written = chat.draft;
    chat.draft = "続きは #k2m4";
    await waitFor(() => expect(lines()[0]?.trimEnd()).toBe("続きは #k2m4"));
    const field = root().querySelector(".neovim-input") as HTMLTextAreaElement;
    field.focus();
    await userEvent.keyboard(",");
    await waitFor(() => expect(lines()[0]).toContain("#k2m4,"));
    await waitFor(() => expect(name()).toBeTruthy());
    click(4);
    expect(opened).toEqual(["#k2m4", "#k2m4"]);
    field.blur();
    chat.draft = written;
    await waitFor(() => expect(lines()[0]).toContain(written));
  },
};

/** The cursor shows where the keys go, so a prompt without the focus draws none. */
export const NeovimUnfocused: Story = {
  name: "Neovim input: unfocused",
  render: (args, { globals }) =>
    withNeovim(args, globals.theme === "light" ? "light" : "dark", "Look at this"),
  play: async ({ canvasElement }) => {
    const { root, field, lines } = await neovim(canvasElement);
    await waitFor(() => expect(lines()).toEqual(["Look at this "]));
    const drawn = () => {
      const { backgroundColor, boxShadow } = getComputedStyle(
        root().querySelector(".neovim-cursor") as HTMLElement,
      );
      return backgroundColor !== "rgba(0, 0, 0, 0)" || boxShadow !== "none";
    };
    field.focus();
    await waitFor(() => expect(drawn()).toBe(true));
    field.blur();
    await waitFor(() => expect(drawn()).toBe(false));

    // The focus moving between the transcript and the prompt, within the Chat.
    const transcript = root().querySelector(".parts") as HTMLElement;
    field.focus();
    await waitFor(() => expect(drawn()).toBe(true));
    transcript.focus();
    await waitFor(() => expect(drawn()).toBe(false));
    field.focus();
    await waitFor(() => expect(drawn()).toBe(true));
    transcript.focus();
    await waitFor(() => expect(drawn()).toBe(false));

    // The window going away takes the focus while the field stays the active element.
    field.focus();
    await waitFor(() => expect(drawn()).toBe(true));
    document.hasFocus = () => false;
    try {
      window.dispatchEvent(new FocusEvent("blur"));
      await waitFor(() => expect(drawn()).toBe(false));
    } finally {
      Reflect.deleteProperty(document, "hasFocus");
    }
    window.dispatchEvent(new FocusEvent("focus"));
    await waitFor(() => expect(drawn()).toBe(true));

    field.blur();
    await waitFor(() => expect(drawn()).toBe(false));
  },
};

/** A command's argument hint is drawn faintly after it, in Neovim's lines. */
export const NeovimHint: Story = {
  name: "Neovim input: hint",
  render: (args, { globals }) =>
    withNeovim(args, globals.theme === "light" ? "light" : "dark", "/review "),
  play: async ({ canvasElement }) => {
    const { lines } = await neovim(canvasElement);
    await waitFor(() => expect(lines()).toEqual(["/review <pr>"]));
  },
};

/** The placeholder stays in the box on one line, cut with an ellipsis where the pane is too narrow for it. */
export const NeovimPlaceholder: Story = {
  name: "Neovim input: placeholder, narrow",
  render: (args, { globals }) => withNeovim(args, globals.theme === "light" ? "light" : "dark"),
  play: async ({ canvasElement }) => {
    const { chat, root } = await neovim(canvasElement);
    const pane = chat.parentElement as HTMLElement;
    const part = (selector: string) => root().querySelector(selector) as HTMLElement;
    const rect = (selector: string) => part(selector).getBoundingClientRect();
    await waitFor(() => expect(part(".neovim-placeholder").textContent).toMatch(/^Ask anything/));

    for (const { width, scale, cut } of [
      { width: 900, scale: 1, cut: false },
      { width: 600, scale: 2, cut: true },
      { width: 400, scale: 1, cut: true },
      { width: 240, scale: 0.8, cut: true },
      { width: 240, scale: 1, cut: true },
    ]) {
      pane.style.gridTemplateColumns = `${width}px`;
      chat.fontScale = scale;
      await waitFor(() => {
        const placeholder = part(".neovim-placeholder");
        const drawn = rect(".neovim-placeholder");
        const cursor = rect(".neovim-line .neovim-cursor");
        expect(rect(".chat").width).toBeCloseTo(width, 0);
        expect(drawn.right).toBeLessThanOrEqual(rect(".neovim-lines").right + 0.5);
        expect(drawn.left).toBeCloseTo(cursor.right, 0);
        expect(drawn.top).toBeCloseTo(cursor.top, 0);
        expect(drawn.height).toBeCloseTo(rect(".neovim-line").height, 0);
        expect(placeholder.scrollWidth > placeholder.clientWidth).toBe(cut);
        const { overflowX, textOverflow } = getComputedStyle(placeholder);
        expect([overflowX, textOverflow]).toEqual(["hidden", "ellipsis"]);
      });
    }
  },
};

/** `:q` in Neovim gives the prompt back to the built-in input, with what was written. */
export const NeovimCloses: Story = {
  name: "Neovim input: closes",
  render: (args, { globals }) => withNeovim(args, globals.theme === "light" ? "light" : "dark"),
  play: async ({ canvasElement }) => {
    const { chat, root, field, lines } = await neovim(canvasElement);
    const closed: unknown[] = [];
    chat.addEventListener("prompt-input-closed", (e) =>
      closed.push((e as CustomEvent<PromptInputClosed>).detail.input),
    );
    field.focus();
    await userEvent.keyboard("kept");
    await waitFor(() => expect(lines()).toEqual(["kept "]));

    await userEvent.keyboard("{Escape}:q{Enter}");

    await waitFor(() => expect(closed).toHaveLength(1));
    await waitFor(() =>
      expect(root().querySelector<HTMLTextAreaElement>(".composer textarea")?.value).toBe("kept"),
    );
  },
};

/** Sends `field` what an input method tells while it composes `text`. */
function compose(field: HTMLTextAreaElement, text: string): void {
  field.value = text;
  field.dispatchEvent(
    new InputEvent("input", { inputType: "insertCompositionText", data: text, isComposing: true }),
  );
}

/** What an input method composes is drawn at the cursor on the cells Neovim gives it once committed. */
export const NeovimComposes: Story = {
  name: "Neovim input: composes",
  render: (args, { globals }) => withNeovim(args, globals.theme === "light" ? "light" : "dark"),
  play: async ({ canvasElement }) => {
    const { root, field, lines } = await neovim(canvasElement);
    field.focus();
    await userEvent.keyboard("Hi ");
    field.dispatchEvent(new CompositionEvent("compositionstart"));
    compose(field, "日本");
    field.dispatchEvent(new CompositionEvent("compositionend", { data: "日本" }));
    await waitFor(() => expect(lines()).toEqual(["Hi 日本 "]));

    field.dispatchEvent(new CompositionEvent("compositionstart"));
    compose(field, "ごです");

    const composing = root().querySelector<HTMLElement>(".neovim-composing") as HTMLElement;
    await waitFor(() => expect(composing.hidden).toBe(false));
    const drawn = [...root().querySelectorAll<HTMLElement>(".neovim-line .neovim-wide")];
    const preedit = [...composing.querySelectorAll<HTMLElement>("span")];
    expect(preedit.map((s) => s.textContent)).toEqual(["ご", "で", "す"]);
    const look = (s: HTMLElement) => {
      const style = getComputedStyle(s);
      return {
        width: s.getBoundingClientRect().width,
        fontSize: style.fontSize,
        fontFamily: style.fontFamily,
      };
    };
    for (const span of preedit) expect(look(span)).toEqual(look(drawn[0] as HTMLElement));
    const cursor = root().querySelector<HTMLElement>(".neovim-cursor") as HTMLElement;
    expect(composing.getBoundingClientRect().left).toBe(cursor.getBoundingClientRect().left);
    expect(composing.getBoundingClientRect().top).toBe(cursor.getBoundingClientRect().top);
  },
};
