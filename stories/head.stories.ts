import { type AdroitChat, SAFE_MARKDOWN } from "@adroit-app/chat-ui";
import { neovimPrompt } from "@adroit-app/chat-ui/prompt-neovim";
import type { SessionUpdate } from "@adroit-app/chat-core";
import { FakeAgent, SCENARIOS, type Scenario } from "@adroit-app/fake-agent";
import type { Meta, StoryObj } from "@storybook/web-components-vite";
import { expect, userEvent, waitFor } from "storybook/test";
import type { AdroitChatHead } from "../crates/adroit-chat-app/ui/head.ts";
import { FakeNeovim } from "./fake-neovim.ts";
import { CHAT_ARG_TYPES, type ChatArgs, frame, headed, mount } from "./play.ts";

const meta: Meta<ChatArgs> = {
  title: "App/Header",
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

const theme = (globals: Record<string, unknown>) => (globals.theme === "light" ? "light" : "dark");

function story(s: Scenario): Story {
  return {
    name: s.title,
    parameters: { docs: { description: { story: s.description } } },
    render: (args, { globals }) => frame(headed(mount(s, args, theme(globals)), s)),
  };
}

const titled = (title: string): Scenario => ({
  ...scenario("reply"),
  steps: [
    ...scenario("reply").steps,
    { type: "update", update: { sessionUpdate: "session_info_update", title } as SessionUpdate },
  ],
});

const headOf = (canvas: HTMLElement) => canvas.querySelector("adroit-chat-head") as AdroitChatHead;
const chatOf = (canvas: HTMLElement) => canvas.querySelector("adroit-chat") as AdroitChat;
const root = (canvas: HTMLElement) => headOf(canvas).shadowRoot as ShadowRoot;
const text = (canvas: HTMLElement) => root(canvas).querySelector(".head")?.textContent ?? "";

/** Opens the header's menu, where the agent, what the session used and Stop are kept. */
async function openMenu(canvas: HTMLElement): Promise<HTMLElement> {
  const button = root(canvas).querySelector(".head-menu") as HTMLButtonElement;
  if (button.getAttribute("aria-expanded") !== "true") await userEvent.click(button);
  await waitFor(() => expect(root(canvas).querySelector(".menu-panel")).not.toBeNull());
  return root(canvas).querySelector(".menu-panel") as HTMLElement;
}

/** The colour the header's token `name` resolves to, as computed styles give colours. */
function token(canvas: HTMLElement, name: string): string {
  const probe = document.createElement("span");
  probe.style.color = `var(${name})`;
  root(canvas).append(probe);
  const colour = getComputedStyle(probe).color;
  probe.remove();
  return colour;
}

/** The glyph at the header's left: its icon's path, and its colour. */
function glyph(canvas: HTMLElement): { path: string; colour: string } {
  const mark = root(canvas).querySelector(".state-glyph") as HTMLElement;
  return {
    path: mark.querySelector('path:not([stroke="none"])')?.getAttribute("d") ?? "",
    colour: getComputedStyle(mark).color,
  };
}

/** What the header says of the agent and its settings, as it reads: each setting by its value. */
function about(canvas: HTMLElement): string[] {
  return [...(root(canvas).querySelector(".about")?.children ?? [])].map(
    (e) => (e.querySelector(".value") ?? e).textContent ?? "",
  );
}

/** Before the agent names the session, the header names it by its first prompt's first line. */
export const FirstPromptTitle: Story = {
  ...story(scenario("reply")),
  name: "The first prompt as the title",
  play: async ({ canvasElement }) => {
    const chat = chatOf(canvasElement);
    await waitFor(() => expect(chat.sessionTitle).not.toBe("New session"));
    expect(root(canvasElement).querySelector(".title")?.textContent).toBe(chat.sessionTitle);
    expect(chat.sessionTitle).toBe(
      (chat.shadowRoot?.querySelector(".message.user")?.textContent ?? "").trim().split("\n")[0],
    );
  },
};

/** The agent's title, as it reports it; the Chat itself draws no title. */
export const Title: Story = {
  ...story(titled("Fix the login redirect loop")),
  name: "The agent's title",
  play: async ({ canvasElement }) => {
    await waitFor(() =>
      expect(root(canvasElement).querySelector(".title")?.textContent).toBe(
        "Fix the login redirect loop",
      ),
    );
    expect(chatOf(canvasElement).shadowRoot?.textContent).not.toContain(
      "Fix the login redirect loop",
    );
  },
};

/**
 * F2 renames it in place; Escape leaves it, Enter renames the Chat's session,
 * which asks the host by `rename-session` when the agent cannot take it, and
 * the header shows the new name, told by the Chat's `title-change`.
 */
export const Renaming: Story = {
  ...story(titled("Fix the login redirect loop")),
  name: "Renamed in the header",
  play: async ({ canvasElement }) => {
    const chat = chatOf(canvasElement);
    const asked: string[] = [];
    chat.addEventListener("rename-session", (e) => asked.push((e as CustomEvent).detail.title));
    const told: string[] = [];
    chat.addEventListener("title-change", (e) => told.push((e as CustomEvent).detail.title));
    const title = () => root(canvasElement).querySelector<HTMLElement>(".title") as HTMLElement;
    const field = () => root(canvasElement).querySelector<HTMLInputElement>(".title-field");
    await waitFor(() => expect(title().textContent).toBe("Fix the login redirect loop"));
    title().focus();
    await userEvent.keyboard("{F2}");
    await waitFor(() => expect(field()).toBeTruthy());
    expect(field()?.value).toBe("Fix the login redirect loop");
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(field()).toBeNull());
    expect(chat.sessionTitle).toBe("Fix the login redirect loop");

    await userEvent.click(title());
    await waitFor(() => expect(field()).toBeTruthy());
    await userEvent.keyboard("{Control>}a{/Control}Login loop{Enter}");
    await waitFor(() => expect(chat.sessionTitle).toBe("Login loop"));
    await waitFor(() => expect(title().textContent).toBe("Login loop"));
    expect(asked).toEqual(["Login loop"]);
    expect(told).toContain("Login loop");
  },
};

/** Being renamed: the title is a text field in the header, holding the name it had. */
export const RenameField: Story = {
  ...story(titled("Fix the login redirect loop")),
  name: "Renaming: the field open",
  play: async ({ canvasElement }) => {
    const title = () => root(canvasElement).querySelector<HTMLElement>(".title") as HTMLElement;
    await waitFor(() => expect(title().textContent).toBe("Fix the login redirect loop"));
    await userEvent.click(title());
    const field = () => root(canvasElement).querySelector<HTMLInputElement>(".title-field");
    await waitFor(() => expect(field()?.value).toBe("Fix the login redirect loop"));
  },
};

/**
 * The header names the agent; the model, effort and mode the agent offers
 * are left to the Chat's composer, which picks them, so the header neither
 * repeats them nor changes them.
 */
export const Settings: Story = {
  ...story(scenario("settings")),
  play: async ({ canvasElement }) => {
    const chat = chatOf(canvasElement);
    await waitFor(() =>
      expect(chat.shadowRoot?.querySelector(".composer-pick.mode .pick-value")?.textContent).toBe(
        "Accept edits",
      ),
    );
    await openMenu(canvasElement);
    expect(about(canvasElement)).toEqual(["Claude Code"]);
    expect(root(canvasElement).querySelector("select")).toBeNull();
  },
};

/**
 * An agent that reports no settings: the header names it alone, and the
 * model the host started it with is read in the Chat's composer.
 */
export const SettingsStarted: Story = {
  ...story(scenario("settings-started")),
  play: async ({ canvasElement }) => {
    const chat = chatOf(canvasElement);
    await waitFor(() =>
      expect(chat.shadowRoot?.querySelector(".composer-pick.fixed")?.textContent).toBe("gpt-5.5"),
    );
    await openMenu(canvasElement);
    expect(about(canvasElement)).toEqual(["Codex"]);
    expect(text(canvasElement)).not.toContain("gpt-5.5");
    expect(root(canvasElement).querySelector("select")).toBeNull();
  },
};

/** A change the agent refuses is said in the Chat's composer, not again under the header. */
export const SettingsRefused: Story = {
  ...story(scenario("settings-change")),
  name: "Changing a setting the agent refuses",
  play: async ({ canvasElement }) => {
    const chat = chatOf(canvasElement);
    await waitFor(() => expect(chat.controller?.state.configOptions.length).toBe(3));
    chat.controller?.setConfigOption("mode", "bypassPermissions");
    await waitFor(() =>
      expect(chat.shadowRoot?.querySelector(".composer .config-error")).toBeTruthy(),
    );
    expect(root(canvasElement).querySelector(".config-error")).toBeNull();
  },
};

/** What the last turn used and what the session has cost; how full the context is, the composer shows. */
export const Usage: Story = {
  ...story(scenario("usage")),
  play: async ({ canvasElement }) => {
    await waitFor(() => expect(chatOf(canvasElement).controller?.state.context?.cost).toBeTruthy());
    // The row keeps to the name and the state; what was used is in the menu.
    expect(text(canvasElement)).not.toContain("$0.42");
    const menu = await openMenu(canvasElement);
    expect(menu.textContent).toContain("$0.42");
    expect(menu.textContent).toContain("14.9k in · 420 out");
    expect(menu.textContent).not.toContain("of context");
    // Nothing runs, so there is nothing to stop.
    expect(menu.querySelector(".menu-stop")).toBeNull();
  },
};

/**
 * The open menu holds the focus; Escape closes it and gives the focus back to
 * where it was, its button when nothing held the focus.
 */
export const MenuClosed: Story = {
  ...story(scenario("usage")),
  name: "The menu, closed with Escape",
  play: async ({ canvasElement }) => {
    await waitFor(() => expect(chatOf(canvasElement).controller?.state.context?.cost).toBeTruthy());
    const menu = await openMenu(canvasElement);
    await waitFor(() => expect(root(canvasElement).activeElement).toBe(menu));
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(root(canvasElement).querySelector(".menu-panel")).toBeNull());
    expect(root(canvasElement).activeElement?.classList.contains("head-menu")).toBe(true);
    expect(root(canvasElement).querySelector(".head-menu")?.getAttribute("aria-expanded")).toBe(
      "false",
    );
  },
};

/** The element that holds the focus, looked for inside the shadow roots it is in. */
function deepFocus(): Element | null {
  let focused = document.activeElement;
  while (focused?.shadowRoot?.activeElement) focused = focused.shadowRoot.activeElement;
  return focused;
}

/**
 * Opens the menu with the events WebKit on macOS, the window's engine, gives
 * a click on its button: the button does not take the focus, and the press
 * takes it from where it was to nothing before the click is told.
 */
async function openMenuAsWebKit(canvas: HTMLElement): Promise<HTMLElement> {
  const button = root(canvas).querySelector(".head-menu") as HTMLButtonElement;
  const at = { bubbles: true, composed: true, cancelable: true, button: 0 };
  button.dispatchEvent(new PointerEvent("pointerdown", { ...at, pointerType: "mouse" }));
  button.dispatchEvent(new MouseEvent("mousedown", at));
  (deepFocus() as HTMLElement | null)?.blur();
  button.dispatchEvent(new PointerEvent("pointerup", { ...at, pointerType: "mouse" }));
  button.dispatchEvent(new MouseEvent("mouseup", at));
  button.dispatchEvent(new MouseEvent("click", { ...at, detail: 1 }));
  await waitFor(() => expect(root(canvas).querySelector(".menu-panel")).not.toBeNull());
  return root(canvas).querySelector(".menu-panel") as HTMLElement;
}

/**
 * Opened from the prompt in WebKit, the menu takes the focus all the same,
 * so Escape reaches it, and gives the focus back to the prompt.
 */
export const MenuClosedFromPrompt: Story = {
  ...story(scenario("usage")),
  name: "The menu, closed with Escape from the prompt",
  play: async ({ canvasElement }) => {
    const chat = chatOf(canvasElement);
    await waitFor(() => expect(chat.controller?.state.context?.cost).toBeTruthy());
    const area = chat.shadowRoot?.querySelector("textarea") as HTMLTextAreaElement;
    await waitFor(() => expect(area.disabled).toBe(false));
    area.focus();
    const menu = await openMenuAsWebKit(canvasElement);
    await waitFor(() => expect(root(canvasElement).activeElement).toBe(menu));
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(root(canvasElement).querySelector(".menu-panel")).toBeNull());
    expect(chat.shadowRoot?.activeElement).toBe(area);
  },
};

/**
 * Opened from the prompt in Chromium, whose click focuses the button, the
 * menu gives the focus back to the prompt all the same, not to its button.
 */
export const MenuClosedFromPromptInChromium: Story = {
  ...story(scenario("usage")),
  name: "The menu, closed with Escape from the prompt, in Chromium",
  play: async ({ canvasElement }) => {
    const chat = chatOf(canvasElement);
    await waitFor(() => expect(chat.controller?.state.context?.cost).toBeTruthy());
    const area = chat.shadowRoot?.querySelector("textarea") as HTMLTextAreaElement;
    await waitFor(() => expect(area.disabled).toBe(false));
    area.focus();
    const menu = await openMenu(canvasElement);
    await waitFor(() => expect(root(canvasElement).activeElement).toBe(menu));
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(root(canvasElement).querySelector(".menu-panel")).toBeNull());
    expect(chat.shadowRoot?.activeElement).toBe(area);
  },
};

/**
 * Opened from the keys, the menu gives the focus back to its button, even
 * after a press on it from the prompt that never became a click.
 */
export const MenuClosedFromKeys: Story = {
  ...story(scenario("usage")),
  name: "The menu, opened and closed from the keys",
  play: async ({ canvasElement }) => {
    const chat = chatOf(canvasElement);
    await waitFor(() => expect(chat.controller?.state.context?.cost).toBeTruthy());
    const area = chat.shadowRoot?.querySelector("textarea") as HTMLTextAreaElement;
    await waitFor(() => expect(area.disabled).toBe(false));
    area.focus();
    const button = root(canvasElement).querySelector(".head-menu") as HTMLButtonElement;
    button.dispatchEvent(
      new PointerEvent("pointerdown", { bubbles: true, composed: true, pointerType: "mouse" }),
    );
    button.focus();
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(root(canvasElement).querySelector(".menu-panel")).not.toBeNull());
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(root(canvasElement).querySelector(".menu-panel")).toBeNull());
    expect(root(canvasElement).activeElement).toBe(button);
  },
};

/**
 * Opened while the title was being edited, which the press ends: what held
 * the focus is gone, so Escape gives it to the menu's button.
 */
export const MenuClosedFromRename: Story = {
  ...story(titled("Fix the login redirect loop")),
  name: "The menu, closed with Escape from the title being edited",
  play: async ({ canvasElement }) => {
    const title = () => root(canvasElement).querySelector<HTMLElement>(".title") as HTMLElement;
    await waitFor(() => expect(title().textContent).toBe("Fix the login redirect loop"));
    title().focus();
    await userEvent.keyboard("{F2}");
    await waitFor(() => expect(root(canvasElement).querySelector(".title-field")).toBeTruthy());
    const menu = await openMenuAsWebKit(canvasElement);
    await waitFor(() => expect(root(canvasElement).activeElement).toBe(menu));
    expect(root(canvasElement).querySelector(".title-field")).toBeNull();
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(root(canvasElement).querySelector(".menu-panel")).toBeNull());
    expect(root(canvasElement).activeElement?.classList.contains("head-menu")).toBe(true);
  },
};

/**
 * The menu opened over the commands listed from the prompt: Escape closes
 * the menu, which holds the focus, and leaves the list as it was; back in
 * the prompt, the next Escape closes the list.
 */
export const MenuOverCompletion: Story = {
  ...story({
    ...scenario("usage"),
    steps: [
      ...scenario("usage").steps,
      {
        type: "update",
        update: {
          sessionUpdate: "available_commands_update",
          availableCommands: [{ name: "review", description: "Review a pull request" }],
        } as SessionUpdate,
      },
    ],
  }),
  name: "The menu, and the commands listed from the prompt",
  play: async ({ canvasElement }) => {
    const chat = chatOf(canvasElement);
    await waitFor(() => expect(chat.controller?.state.commands.length).toBe(1));
    const area = chat.shadowRoot?.querySelector("textarea") as HTMLTextAreaElement;
    await waitFor(() => expect(area.disabled).toBe(false));
    area.focus();
    area.setRangeText("/", area.selectionStart, area.selectionEnd, "end");
    area.dispatchEvent(new InputEvent("input", { bubbles: true, data: "/" }));
    const listed = () => chat.shadowRoot?.querySelectorAll(".commands .command").length ?? 0;
    await waitFor(() => expect(listed()).toBe(1));
    await openMenuAsWebKit(canvasElement);

    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(root(canvasElement).querySelector(".menu-panel")).toBeNull());
    expect(chat.shadowRoot?.activeElement).toBe(area);
    expect(listed()).toBe(1);

    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(listed()).toBe(0));
  },
};

/**
 * The menu opened from an ask's reason field: Escape closes the menu alone,
 * and gives the focus back to the field, the ask still waiting.
 */
export const MenuOverAskReason: Story = {
  ...story(scenario("permission")),
  name: "The menu, and an ask's reason field",
  play: async ({ canvasElement }) => {
    const chat = chatOf(canvasElement);
    const field = () => chat.shadowRoot?.querySelector<HTMLInputElement>(".asking .ask-reason");
    await waitFor(() => expect(field()).toBeTruthy());
    field()?.focus();
    await openMenuAsWebKit(canvasElement);

    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(root(canvasElement).querySelector(".menu-panel")).toBeNull());
    expect(chat.shadowRoot?.activeElement).toBe(field());
    expect(field()).toBeTruthy();
  },
};

/** The prompt written in Neovim, which takes every key it is given: the menu opened from it still closes with Escape. */
export const MenuOverNeovim: Story = {
  ...story(scenario("usage")),
  render: (args, { globals }) => {
    const chat = mount(scenario("usage"), args, theme(globals));
    void chat.updateComplete.then(async () => {
      chat.promptInput = await neovimPrompt(new FakeNeovim(), { background: theme(globals) });
    });
    return frame(headed(chat, scenario("usage")));
  },
  name: "The menu, and the prompt in Neovim",
  play: async ({ canvasElement }) => {
    const chat = chatOf(canvasElement);
    await waitFor(() => expect(chat.shadowRoot?.querySelector(".neovim-input")).not.toBeNull());
    const field = chat.shadowRoot?.querySelector(".neovim-input") as HTMLTextAreaElement;
    field.focus();
    await openMenuAsWebKit(canvasElement);

    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(root(canvasElement).querySelector(".menu-panel")).toBeNull());
    expect(chat.shadowRoot?.activeElement).toBe(field);
  },
};

/** The agent reports the user signed out: the header says so. */
export const SignedOut: Story = {
  ...story(scenario("signed-out")),
  play: async ({ canvasElement }) => {
    await waitFor(() => expect(text(canvasElement)).toContain("Signed out"));
  },
};

const status = (canvas: HTMLElement) =>
  root(canvas).querySelector(".status")?.textContent?.trim() ?? "";

/** Work the agent says began 1m 12s before the stories' frozen clock, still running. */
const working: Scenario = {
  ...scenario("reply"),
  steps: [
    { type: "user", text: "Upgrade every dependency and fix what breaks." },
    {
      type: "update",
      update: {
        sessionUpdate: "state_update",
        state: "running",
        _meta: { acpAdapter: { at: Date.UTC(2026, 11, 1, 8, 58, 48) } },
      } as SessionUpdate,
    },
    { type: "say", text: "Upgrading the dependencies one by one." },
  ],
};

/** While the agent works, the header says so and counts on from when it began. */
export const WorkingFor: Story = {
  ...story(working),
  name: "Working, counted",
  play: async ({ canvasElement }) => {
    await waitFor(() => expect(status(canvasElement)).toBe("Working · 1m 12s"));
    expect(root(canvasElement).querySelector(".status.running")).not.toBeNull();
    // Blue, and turning, only while the agent works.
    expect(glyph(canvasElement).colour).toBe(token(canvasElement, "--run"));
    expect(glyph(canvasElement).path).toBe("M12 3a9 9 0 1 0 9 9");
    const mark = root(canvasElement).querySelector(".state-glyph .icon") as Element;
    expect(getComputedStyle(mark).animationName).toBe("spin");
  },
};

/** While the agent works, the header's menu offers Stop beside the agent and the folder. */
export const MenuWorking: Story = {
  ...story({ ...working, agent: { name: "Claude Code" } }),
  name: "The menu, while working",
  play: async ({ canvasElement }) => {
    await waitFor(() => expect(status(canvasElement)).toBe("Working · 1m 12s"));
    const menu = await openMenu(canvasElement);
    expect(about(canvasElement)).toEqual(["Claude Code"]);
    expect(menu.querySelector(".menu-stop")?.textContent?.trim()).toBe("Stop");
  },
};

/** Stop in the header's menu stops the turn, which then reads as interrupted. */
export const StoppedFromMenu: Story = {
  ...story({
    ...scenario("reply"),
    steps: [
      { type: "user", text: "Upgrade every dependency and fix what breaks." },
      { type: "start" },
      { type: "say", text: "Upgrading the dependencies one by one." },
    ],
  }),
  name: "Stopped from the menu",
  play: async ({ canvasElement }) => {
    await waitFor(() => expect(status(canvasElement)).toMatch(/^Working/));
    const menu = await openMenu(canvasElement);
    await userEvent.click(menu.querySelector(".menu-stop") as HTMLElement);
    await waitFor(() => expect(status(canvasElement)).toBe("interrupted"));
    expect(root(canvasElement).querySelector(".menu-panel")).toBeNull();
  },
};

/** An ask waits on the user: the header says so, counting from when it came. */
export const NeedsYou: Story = {
  ...story(scenario("permission")),
  name: "Needs you",
  play: async ({ canvasElement }) => {
    await waitFor(() => expect(status(canvasElement)).toBe("Needs you · 0s"));
    expect(root(canvasElement).querySelector(".status.blocked")).not.toBeNull();
    expect(glyph(canvasElement).colour).toBe(token(canvasElement, "--wait"));
  },
};

/** Once the agent is done, it is the user's turn, and nothing is counted. */
export const YourTurn: Story = {
  ...story(scenario("reply")),
  name: "Your turn",
  play: async ({ canvasElement }) => {
    // The session reads so before its first prompt too: wait for the reply.
    await waitFor(() =>
      expect(chatOf(canvasElement).shadowRoot?.querySelector(".message.agent")).toBeTruthy(),
    );
    await waitFor(() => expect(status(canvasElement)).toBe("Your turn"));
    // A quiet ring: nothing runs, nothing is asked.
    expect(glyph(canvasElement).colour).toBe(token(canvasElement, "--text-3"));
    expect(glyph(canvasElement).path).toContain("M3 12a9 9 0 1 0 18 0");
  },
};

/** A turn that failed says why in the header. */
export const Failed: Story = {
  ...story(scenario("failed")),
  play: async ({ canvasElement }) => {
    await waitFor(() =>
      expect(root(canvasElement).querySelector(".status.failed")?.textContent).toContain(
        "the GitHub token has expired",
      ),
    );
    expect(glyph(canvasElement).colour).toBe(token(canvasElement, "--fail"));
  },
};

/** A turn the user stopped reads as interrupted. */
export const Interrupted: Story = {
  ...story(scenario("interrupted")),
  play: async ({ canvasElement }) => {
    await waitFor(() =>
      expect(root(canvasElement).querySelector(".status.cancelled")?.textContent).toBe(
        "interrupted",
      ),
    );
    // Stopped by the user: neither working nor asking, so neither blue nor yellow.
    expect(glyph(canvasElement).colour).toBe(token(canvasElement, "--text-3"));
    expect(getComputedStyle(root(canvasElement).querySelector(".status") as Element).color).toBe(
      token(canvasElement, "--text-3"),
    );
  },
};

/** A Chat given a new connection, as signing in reopens the session, is followed by the header. */
export const NewConnection: Story = {
  ...story({ ...scenario("settings"), agent: { name: "Claude Code", model: "opus" } }),
  name: "A new connection",
  play: async ({ canvasElement }) => {
    const chat = chatOf(canvasElement);
    // The header names the agent alone, whatever the agent offers.
    await waitFor(() => expect(chat.controller?.state.configOptions.length).toBe(3));
    await openMenu(canvasElement);
    expect(about(canvasElement)).toEqual(["Claude Code"]);
    chat.connection = new FakeAgent({ pace: "instant" });
    // The next offers none: the composer shows the model the host started it with.
    await waitFor(() =>
      expect(chat.shadowRoot?.querySelector(".composer-pick.fixed")?.textContent).toBe("opus"),
    );
    expect(about(canvasElement)).toEqual(["Claude Code"]);
  },
};

/**
 * The turn has ended with work going on behind it: the header still says it
 * is the user's turn, and beside it a small blue count of what runs, which
 * brings the Chat's list of it into view.
 */
export const BackgroundRunning: Story = {
  ...story(scenario("background")),
  name: "Background work",
  play: async ({ canvasElement }) => {
    const mark = () => root(canvasElement).querySelector<HTMLButtonElement>(".state-bg");
    await waitFor(() => expect(mark()?.textContent?.trim()).toBe("3 running"));
    expect(status(canvasElement)).toBe("Your turn");
    expect(glyph(canvasElement).colour).toBe(token(canvasElement, "--text-3"));
    const blue = token(canvasElement, "--run");
    expect(getComputedStyle(mark() as Element).color).toBe(blue);
    expect(getComputedStyle(mark()?.querySelector(".icon") as Element).animationName).toBe("spin");
    // Before the words that say how the session stands.
    const word = root(canvasElement).querySelector(".head > .status") as Node;
    expect(mark()?.compareDocumentPosition(word)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    await userEvent.click(mark() as HTMLElement);
    const chat = chatOf(canvasElement);
    await waitFor(() =>
      expect(chat.shadowRoot?.activeElement?.classList.contains("bg-item")).toBe(true),
    );
  },
};

/** With nothing in the background, the header shows no count of it. */
export const NoBackground: Story = {
  ...story(scenario("reply")),
  name: "Nothing in the background",
  play: async ({ canvasElement }) => {
    await waitFor(() =>
      expect(chatOf(canvasElement).shadowRoot?.querySelector(".message.agent")).toBeTruthy(),
    );
    await waitFor(() => expect(status(canvasElement)).toBe("Your turn"));
    expect(root(canvasElement).querySelector(".state-bg")).toBeNull();
  },
};
