import { type AdroitChat, SAFE_MARKDOWN } from "@adroit-app/chat-ui";
import { SCENARIOS, type Scenario } from "@adroit-app/fake-agent";
import type { Meta, StoryObj } from "@storybook/web-components-vite";
import { expect, userEvent, waitFor } from "storybook/test";
import { CHAT_ARG_TYPES, type ChatArgs, frame, mount, tokenColour } from "./play.ts";

const meta: Meta<ChatArgs> = {
  title: "Chat/Composer",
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

function story(id: string, prepare: (chat: AdroitChat) => void = () => {}): Story {
  return {
    render: (args, { globals }) => {
      const chat = mount(scenario(id), args, theme(globals));
      prepare(chat);
      return frame(chat);
    },
  };
}

const chatOf = (canvas: HTMLElement) => canvas.querySelector("adroit-chat") as AdroitChat;
const root = (canvas: HTMLElement) => chatOf(canvas).shadowRoot as ShadowRoot;

/** The picks in the composer's toolbar, each by the value it shows. */
function picks(canvas: HTMLElement): string[] {
  return [...root(canvas).querySelectorAll(".composer-pick .pick-value")].map(
    (e) => e.textContent ?? "",
  );
}

/** The button of the pick for `category`. */
function pick(canvas: HTMLElement, category: string): HTMLButtonElement {
  return root(canvas).querySelector(`.composer-pick.${category} button`) as HTMLButtonElement;
}

/** The choices of the pick open now, by name. */
function choices(canvas: HTMLElement): HTMLElement[] {
  return [...root(canvas).querySelectorAll<HTMLElement>(".pick-menu [role=option]")];
}

/** The mode, model and effort the agent offers, picked in the composer's toolbar. */
export const Picks: Story = {
  ...story("settings-change"),
  name: "Picks",
  play: async ({ canvasElement }) => {
    await waitFor(() => expect(picks(canvasElement)).toEqual(["Plan", "Opus 5.5", "High"]));
    await waitFor(() => expect(chatOf(canvasElement).working).toBe(false));
    const model = pick(canvasElement, "model");
    expect(model.getAttribute("aria-label")).toBe("Model: Opus 5.5");
    expect(model.getAttribute("aria-haspopup")).toBe("listbox");
    expect(model.getAttribute("aria-expanded")).toBe("false");
    // The picks follow the attach button, before the send button.
    const order = [
      ...root(canvasElement).querySelectorAll(".composer-foot button:not([role=radio])"),
    ].map((e) => e.getAttribute("aria-label"));
    expect(order).toEqual([
      "Attach images",
      "Permission mode: Plan",
      "Model: Opus 5.5",
      "Effort: High",
      "Send",
    ]);
  },
};

/** A pick opened: the agent's choices in place, the value it has now marked. */
export const PickOpen: Story = {
  ...story("settings-change"),
  name: "Pick open",
  play: async ({ canvasElement }) => {
    await waitFor(() => expect(picks(canvasElement)).toHaveLength(3));
    await userEvent.click(pick(canvasElement, "mode"));
    await waitFor(() => expect(choices(canvasElement)).toHaveLength(3));
    expect(pick(canvasElement, "mode").getAttribute("aria-expanded")).toBe("true");
    const chosen = choices(canvasElement).filter((c) => c.getAttribute("aria-selected") === "true");
    expect(chosen.map((c) => c.textContent?.trim())).toEqual(["Plan"]);
    expect(root(canvasElement).activeElement).toBe(chosen[0]);
  },
};

/** Picked by keyboard: Enter opens, the arrows move, Enter chooses, Escape leaves it as it was. */
export const PickByKeyboard: Story = {
  ...story("settings-change"),
  name: "Picking by keyboard",
  play: async ({ canvasElement }) => {
    await waitFor(() => expect(picks(canvasElement)).toHaveLength(3));
    const model = pick(canvasElement, "model");
    model.focus();

    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(choices(canvasElement)).toHaveLength(2));
    await userEvent.keyboard("{ArrowDown}{Escape}");
    await waitFor(() => expect(choices(canvasElement)).toHaveLength(0));
    expect(root(canvasElement).activeElement).toBe(model);
    expect(picks(canvasElement)).toEqual(["Plan", "Opus 5.5", "High"]);

    await userEvent.keyboard("{ArrowDown}");
    await waitFor(() => expect(choices(canvasElement)).toHaveLength(2));
    await userEvent.keyboard("{ArrowDown}{Enter}");
    await waitFor(() => expect(picks(canvasElement)).toEqual(["Plan", "Sonnet 5.5", "High"]));
    expect(choices(canvasElement)).toHaveLength(0);
    expect(root(canvasElement).activeElement).toBe(pick(canvasElement, "model"));
    expect(root(canvasElement).querySelector(".config-error")).toBeNull();
  },
};

/** Picks a mode the agent refuses; returns the line that says why. */
async function refused(canvasElement: HTMLElement) {
  await waitFor(() => expect(picks(canvasElement)).toHaveLength(3));
  await userEvent.click(pick(canvasElement, "mode"));
  const bypass = () =>
    choices(canvasElement).find((c) => c.textContent?.trim() === "Bypass permissions");
  await waitFor(() => expect(bypass()).toBeTruthy());
  await userEvent.click(bypass() as HTMLElement);

  const error = () => root(canvasElement).querySelector(".config-error");
  await waitFor(() => expect(error()).toBeTruthy());
  expect(error()?.getAttribute("role")).toBe("alert");
  expect(error()?.textContent).toContain(
    "Could not change Permission mode: Bypass permissions is turned off by your organization",
  );
  expect(picks(canvasElement)).toEqual(["Plan", "Opus 5.5", "High"]);
  return error;
}

/** A change the agent refuses goes back, and a line over the text says why. */
export const PickRefused: Story = {
  ...story("settings-change"),
  name: "A pick the agent refuses",
  play: async ({ canvasElement }) => {
    await refused(canvasElement);
  },
};

/** The refusal's details open in the composer, and their buttons leave the draft unsent. */
export const PickRefusedDetails: Story = {
  ...story("settings-change"),
  name: "A pick refused, details open",
  play: async ({ canvasElement }) => {
    const error = await refused(canvasElement);
    await userEvent.click(error()?.querySelector(".error-switch") as HTMLElement);
    await waitFor(() =>
      expect(root(canvasElement).querySelector(".composer .error-box")?.textContent).toContain(
        "Bypass permissions is turned off by your organization",
      ),
    );
    // The details sit in the composer's form; their own buttons must not send the draft.
    const area = root(canvasElement).querySelector("textarea") as HTMLTextAreaElement;
    await userEvent.type(area, "Keep this draft.");
    const wrap = root(canvasElement).querySelector(".composer .error-box .wrap-toggle");
    expect(wrap).toBeTruthy();
    await userEvent.click(wrap as HTMLElement);
    expect(area.value).toBe("Keep this draft.");
    expect(chatOf(canvasElement).working).toBe(false);
    area.value = "";
    area.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    await waitFor(() => expect(area.value).toBe(""));
  },
};

/** The line stays until it is dismissed. */
export const PickRefusedDismissed: Story = {
  ...story("settings-change"),
  name: "A pick refused, dismissed",
  play: async ({ canvasElement }) => {
    const error = await refused(canvasElement);
    await userEvent.click(error()?.querySelector(".dismiss") as HTMLElement);
    await waitFor(() => expect(error()).toBeNull());
  },
};

/** A pick changes the setting while a turn runs, and the turn runs on. */
export const PickWhileWorking: Story = {
  ...story("settings-while-working"),
  name: "Picking while the agent works",
  play: async ({ canvasElement }) => {
    const chat = chatOf(canvasElement);
    await waitFor(() => expect(chat.working).toBe(true));
    await waitFor(() => expect(picks(canvasElement)).toHaveLength(3));
    await userEvent.click(pick(canvasElement, "mode"));
    const accept = () =>
      choices(canvasElement).find((c) => c.textContent?.trim() === "Accept edits");
    await waitFor(() => expect(accept()).toBeTruthy());
    await userEvent.click(accept() as HTMLElement);
    await waitFor(() => expect(picks(canvasElement)).toEqual(["Accept edits", "Opus 5.5", "High"]));
    expect(chat.working).toBe(true);
  },
};

/** A connection that cannot change settings: the picks show their values and do not open. */
export const PicksFixed: Story = {
  ...story("settings-change", (chat) => {
    Object.assign(chat.connection as object, { setConfigOption: undefined });
  }),
  name: "Picks that cannot change",
  play: async ({ canvasElement }) => {
    await waitFor(() => expect(picks(canvasElement)).toEqual(["Plan", "Opus 5.5", "High"]));
    expect(pick(canvasElement, "model").disabled).toBe(true);
  },
};

/** An agent that offers no settings has no picks. */
export const NoPicks: Story = {
  ...story("reply"),
  name: "No picks",
  play: async ({ canvasElement }) => {
    await chatOf(canvasElement).updateComplete;
    expect(root(canvasElement).querySelector(".composer-picks")).toBeNull();
  },
};

/** Asserts the composer shows `value` read only: no button, no chevron, and why in its title. */
async function readOnly(canvas: HTMLElement, value: string): Promise<void> {
  const fixed = () => root(canvas).querySelector<HTMLElement>(".composer-pick.fixed.model");
  await waitFor(() => expect(fixed()?.textContent).toBe(value));
  const shown = fixed() as HTMLElement;
  expect(shown.querySelector("button, svg")).toBeNull();
  expect(shown.title).toContain("as the agent was started");
  expect(getComputedStyle(shown).cursor).toBe("default");
}

/** Codex reports no settings: the model the host started it with is read where the picks are. */
export const StartedWithCodex: Story = {
  ...story("settings-started"),
  name: "Read-only pick: Codex started with gpt-5.5",
  play: async ({ canvasElement }) => readOnly(canvasElement, "gpt-5.5"),
};

/** Claude Code started with opus and reporting no settings, read the same way. */
export const StartedWithClaude: Story = {
  render: (args, { globals }) =>
    frame(
      mount(
        { ...scenario("settings-started"), agent: { name: "Claude Code", model: "opus" } },
        args,
        theme(globals),
      ),
    ),
  name: "Read-only pick: Claude Code started with opus",
  play: async ({ canvasElement }) => readOnly(canvasElement, "opus"),
};

/** How full the context window is: a ring and a percentage beside the send button, no cost. */
export const Context: Story = {
  ...story("usage"),
  name: "Context use",
  play: async ({ canvasElement }) => {
    const context = () => root(canvasElement).querySelector<HTMLElement>(".composer-context");
    await waitFor(() => expect(context()?.textContent?.trim()).toBe("31%"));
    expect(context()?.querySelector(".ring")).toBeTruthy();
    expect(context()?.getAttribute("title")).toBe("61,000 of 200,000 tokens of context used");
    expect(context()?.textContent).not.toContain("$");
    const fill = context()?.querySelector(".ring-fill") as Element;
    expect(getComputedStyle(fill).stroke).toBe(tokenColour(chatOf(canvasElement), "--text-3"));
    const send = root(canvasElement).querySelector(".composer-button") as HTMLElement;
    expect(context()?.nextElementSibling).toBe(send);
  },
};

const panel = (canvas: HTMLElement) => root(canvas).querySelector<HTMLElement>(".context-panel");

/** The panel's parts: each name, tokens and share as they read. */
const parts = (canvas: HTMLElement) =>
  [...root(canvas).querySelectorAll(".context-part")].map((row) =>
    [".part-name", ".part-tokens", ".part-share"]
      .map((c) => row.querySelector(c)?.textContent?.trim() ?? "")
      .filter(Boolean)
      .join(" "),
  );

/** Opens the panel from the ring. */
async function openContext(canvas: HTMLElement): Promise<HTMLElement> {
  const ring = () => root(canvas).querySelector<HTMLElement>("button.composer-context");
  await waitFor(() => expect(ring()?.textContent?.trim()).toBe("39%"));
  await userEvent.click(ring() as HTMLElement);
  return ring() as HTMLElement;
}

/** The ring opens what fills the window: a picture of it and its parts. */
export const ContextBreakdown: Story = {
  ...story("context-breakdown"),
  name: "What fills the context",
  play: async ({ canvasElement }) => {
    const ring = await openContext(canvasElement);
    await waitFor(() => expect(parts(canvasElement).length).toBeGreaterThan(0));
    expect(parts(canvasElement)).toEqual([
      "System prompt 3.2k 2%",
      "System tools 12.4k 6%",
      "MCP tools 8.6k 4%",
      "Memory files 6.3k 3%",
      "Skills 400 <1%",
      "Messages 48.0k 24%",
      "Free 88.1k 44%",
      "Autocompact buffer 33.0k 17%",
      "MCP tools (deferred) 21.7k",
    ]);
    expect(panel(canvasElement)?.querySelectorAll(".cell")).toHaveLength(100);
    expect(ring.getAttribute("aria-expanded")).toBe("true");
    expect(root(canvasElement).activeElement).toBe(panel(canvasElement));
  },
};

/** A part the agent itemizes opens to what it is made of. */
export const ContextItems: Story = {
  ...story("context-breakdown"),
  name: "What fills the context, a part opened",
  play: async ({ canvasElement }) => {
    await openContext(canvasElement);
    const memory = () =>
      [...root(canvasElement).querySelectorAll<HTMLElement>("summary.context-part")].find((s) =>
        s.textContent?.includes("Memory files"),
      );
    await waitFor(() => expect(memory()).toBeTruthy());
    await userEvent.click(memory() as HTMLElement);
    const items = [...(memory()?.parentElement?.querySelectorAll(".context-item") ?? [])];
    expect(items.map((i) => i.textContent?.replace(/\s+/g, " ").trim())).toEqual([
      "/work/app/AGENTS.md Project 4.1k",
      "~/.claude/CLAUDE.md User 2.2k",
    ]);
    expect(panel(canvasElement)).toBeTruthy();
  },
};

/** Escape closes it, focus back on the ring; so does the ring, and focus moving on. */
export const ContextClosed: Story = {
  ...story("context-breakdown"),
  name: "What fills the context, closed",
  play: async ({ canvasElement }) => {
    const ring = await openContext(canvasElement);
    const opened = () => waitFor(() => expect(panel(canvasElement)).toBeTruthy());
    const closed = () => waitFor(() => expect(panel(canvasElement)).toBeNull());
    await waitFor(() => expect(root(canvasElement).activeElement).toBe(panel(canvasElement)));
    await userEvent.keyboard("{Escape}");
    await closed();
    expect(root(canvasElement).activeElement).toBe(ring);

    await userEvent.click(ring);
    await opened();
    await userEvent.click(ring);
    await closed();

    await userEvent.click(ring);
    await waitFor(() => expect(root(canvasElement).activeElement).toBe(panel(canvasElement)));
    await userEvent.click(root(canvasElement).querySelector("textarea") as HTMLElement);
    await closed();
  },
};

/** `/context` opens it and is not sent; Escape goes back to the input. */
export const ContextCommand: Story = {
  ...story("context-breakdown"),
  name: "What fills the context, by command",
  play: async ({ canvasElement }) => {
    const chat = chatOf(canvasElement);
    const area = root(canvasElement).querySelector("textarea") as HTMLTextAreaElement;
    await waitFor(() => expect(area.disabled).toBe(false));
    await waitFor(() =>
      expect(root(canvasElement).querySelector(".composer-context")).toBeTruthy(),
    );
    expect((await chat.complete("/", "con")).map((i) => i.label)).toEqual(["/context"]);
    const said = chat.controller?.state.entries.length;
    await userEvent.type(area, "/context");
    await userEvent.click(
      root(canvasElement).querySelector(".composer-button.send") as HTMLElement,
    );
    await waitFor(() => expect(parts(canvasElement).length).toBeGreaterThan(0));
    expect(area.value).toBe("");
    expect(chat.controller?.state.entries.length).toBe(said);
    expect(chat.controller?.state.pending).toEqual([]);
    await waitFor(() => expect(root(canvasElement).activeElement).toBe(panel(canvasElement)));
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(panel(canvasElement)).toBeNull());
    expect(root(canvasElement).activeElement).toBe(area);
  },
};

/** An agent that could not tell: why, and another try. */
export const ContextUnread: Story = {
  render: (args, { globals }) =>
    frame(
      mount(
        {
          ...scenario("context-breakdown"),
          breakdown: { refused: "Claude Code 2.0 does not tell what fills its context" },
        },
        args,
        theme(globals),
      ),
    ),
  name: "What fills the context, not read",
  play: async ({ canvasElement }) => {
    await openContext(canvasElement);
    const error = () => panel(canvasElement)?.querySelector("[role=alert]");
    await waitFor(() =>
      expect(error()?.textContent).toContain(
        "Could not read what fills the context window: Claude Code 2.0 does not tell",
      ),
    );
    await userEvent.click(error()?.querySelector("button") as HTMLElement);
    await waitFor(() => expect(error()).toBeTruthy());
  },
};

const mcpPanel = (canvas: HTMLElement) => root(canvas).querySelector<HTMLElement>(".mcp-panel");
const mcpServer = (canvas: HTMLElement, name: string) =>
  mcpPanel(canvas)?.querySelector<HTMLElement>(`[data-server="${name}"]`) as HTMLElement;
const mcpStands = (canvas: HTMLElement, name: string) =>
  mcpServer(canvas, name).querySelector(".mcp-status")?.textContent;
const mcpButton = (canvas: HTMLElement, name: string, label: string) =>
  [...mcpServer(canvas, name).querySelectorAll("button")].find(
    (b) => b.textContent?.trim() === label,
  ) as HTMLElement;

/** Opens the MCP servers as the user does, by command. */
async function openMcp(canvas: HTMLElement): Promise<HTMLTextAreaElement> {
  const area = root(canvas).querySelector("textarea") as HTMLTextAreaElement;
  await waitFor(() => expect(area.disabled).toBe(false));
  await userEvent.type(area, "/mcp");
  await userEvent.click(root(canvas).querySelector(".composer-button.send") as HTMLElement);
  await waitFor(() => expect(mcpServer(canvas, "docs")).toBeTruthy());
  return area;
}

/** `/mcp` opens the agent's MCP servers and is not sent. */
export const McpServers: Story = {
  ...story("mcp-servers"),
  name: "MCP servers",
  play: async ({ canvasElement }) => {
    const chat = chatOf(canvasElement);
    const said = chat.controller?.state.entries.length;
    const area = await openMcp(canvasElement);
    expect(area.value).toBe("");
    expect(chat.controller?.state.entries.length).toBe(said);
    expect(chat.controller?.state.pending).toEqual([]);
    expect(mcpStands(canvasElement, "docs")).toBe("Connected");
    expect(mcpServer(canvasElement, "browser").textContent).toContain("ENOENT: no such file");
    await waitFor(() => expect(root(canvasElement).activeElement).toBe(mcpPanel(canvasElement)));
  },
};

/** Escape closes the servers, back on the input. */
export const McpServersClosed: Story = {
  ...story("mcp-servers"),
  name: "MCP servers, closed",
  play: async ({ canvasElement }) => {
    const area = await openMcp(canvasElement);
    await waitFor(() => expect(root(canvasElement).activeElement).toBe(mcpPanel(canvasElement)));
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(mcpPanel(canvasElement)).toBeNull());
    expect(root(canvasElement).activeElement).toBe(area);
  },
};

/** A server is turned off in place; one that cannot be changed says why. */
export const McpServerChanged: Story = {
  ...story("mcp-servers"),
  name: "MCP servers, changed",
  play: async ({ canvasElement }) => {
    await openMcp(canvasElement);
    await userEvent.click(mcpButton(canvasElement, "docs", "Turn off"));
    await waitFor(() => expect(mcpStands(canvasElement, "docs")).toBe("Off"));
    expect(mcpButton(canvasElement, "docs", "Turn on")).toBeTruthy();
    await userEvent.click(mcpButton(canvasElement, "browser", "Reconnect"));
    await waitFor(() =>
      expect(mcpServer(canvasElement, "browser").querySelector("[role=alert]")?.textContent).toBe(
        "ENOENT: still no such file or directory",
      ),
    );
  },
};

/** A sign-in opens its page through the host, and can be ended by the address it led to. */
export const McpSignIn: Story = {
  ...story("mcp-servers"),
  name: "MCP servers, signing in",
  play: async ({ canvasElement }) => {
    const opened: string[] = [];
    chatOf(canvasElement).openLink = (url) => {
      opened.push(url);
      return true;
    };
    await openMcp(canvasElement);
    await userEvent.click(mcpButton(canvasElement, "tracker", "Sign in"));
    const page = () => mcpServer(canvasElement, "tracker").querySelector<HTMLElement>(".mcp-page");
    await waitFor(() => expect(page()).toBeTruthy());
    expect(opened).toEqual([]);
    await userEvent.click(page() as HTMLElement);
    expect(opened).toEqual(["https://example.com/authorize?server=tracker"]);
    const summary = mcpServer(canvasElement, "tracker").querySelector(".mcp-sign-in summary");
    await userEvent.click(summary as HTMLElement);
    const input = mcpServer(canvasElement, "tracker").querySelector("input") as HTMLInputElement;
    await userEvent.type(input, "http://localhost:1/callback?code=c{Enter}");
    await waitFor(() => expect(mcpStands(canvasElement, "tracker")).toBe("Connected"));
    expect(page()).toBeNull();
  },
};

/** Before the agent reports its context window, nothing stands for it. */
export const NoContext: Story = {
  ...story("reply"),
  name: "Context use unknown",
  play: async ({ canvasElement }) => {
    await chatOf(canvasElement).updateComplete;
    expect(root(canvasElement).querySelector(".composer-context")).toBeNull();
  },
};

/** While a reply runs with nothing to send, Stop stands alone. */
export const StopButton: Story = {
  ...story("queued"),
  name: "Stop button",
  play: async ({ canvasElement }) => {
    const chat = chatOf(canvasElement);
    await waitFor(() => expect(chat.working).toBe(true));
    const buttons = () => [...root(canvasElement).querySelectorAll(".composer-button")];
    await waitFor(() =>
      expect(buttons().map((b) => b.getAttribute("aria-label"))).toEqual(["Stop"]),
    );
  },
};

/** Stopping brings Send back. */
export const StoppedByButton: Story = {
  ...story("queued"),
  name: "Stopped with the Stop button",
  play: async ({ canvasElement }) => {
    const chat = chatOf(canvasElement);
    await waitFor(() => expect(chat.working).toBe(true));
    const buttons = () => [...root(canvasElement).querySelectorAll(".composer-button")];
    await waitFor(() =>
      expect(buttons().map((b) => b.getAttribute("aria-label"))).toEqual(["Stop"]),
    );
    await userEvent.click(buttons()[0] as HTMLElement);
    await waitFor(() => expect(chat.working).toBe(false));
    await waitFor(() =>
      expect(buttons().map((b) => b.getAttribute("aria-label"))).toEqual(["Send"]),
    );
  },
};

/** A draft written while a reply runs: Send stands beside Stop. */
export const SendingWhileWorking: Story = {
  ...story("queued"),
  name: "Sending while the agent works",
  play: async ({ canvasElement }) => {
    const chat = chatOf(canvasElement);
    await waitFor(() => expect(chat.working).toBe(true));
    const labels = () =>
      [...root(canvasElement).querySelectorAll(".composer-button")].map((b) =>
        b.getAttribute("aria-label"),
      );
    await waitFor(() => expect(labels()).toEqual(["Stop"]));
    const area = root(canvasElement).querySelector("textarea") as HTMLTextAreaElement;
    await userEvent.type(area, "Also check the retry.");
    await waitFor(() => expect(labels()).toEqual(["Stop", "Send"]));
    const look = (name: string) =>
      getComputedStyle(root(canvasElement).querySelector(`.composer-button.${name}`) as Element)
        .backgroundColor;
    expect(look("send")).toBe(tokenColour(chat, "--text"));
    expect(look("stop")).toBe(tokenColour(chat, "--select"));
  },
};

/** A draft sent while a reply runs waits for the agent to take it in, and Stop stands alone again. */
export const SentWhileWorking: Story = {
  ...story("queued"),
  name: "Sent while the agent works",
  play: async ({ canvasElement }) => {
    const chat = chatOf(canvasElement);
    await waitFor(() => expect(chat.working).toBe(true));
    const labels = () =>
      [...root(canvasElement).querySelectorAll(".composer-button")].map((b) =>
        b.getAttribute("aria-label"),
      );
    await waitFor(() => expect(labels()).toEqual(["Stop"]));
    const queued = root(canvasElement).querySelectorAll(".queued-msg").length;

    const area = root(canvasElement).querySelector("textarea") as HTMLTextAreaElement;
    await userEvent.type(area, "Also check the retry.");
    await waitFor(() => expect(labels()).toEqual(["Stop", "Send"]));
    const look = (name: string) =>
      getComputedStyle(root(canvasElement).querySelector(`.composer-button.${name}`) as Element)
        .backgroundColor;
    expect(look("send")).toBe(tokenColour(chat, "--text"));
    expect(look("stop")).toBe(tokenColour(chat, "--select"));

    await userEvent.click(
      root(canvasElement).querySelector(".composer-button.send") as HTMLElement,
    );
    await waitFor(() => expect(area.value).toBe(""));
    await waitFor(() =>
      expect(root(canvasElement).querySelectorAll(".queued-msg").length).toBeGreaterThan(queued),
    );
    expect(labels()).toEqual(["Stop"]);
    expect(chat.working).toBe(true);
  },
};
