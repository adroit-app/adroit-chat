import type { ContentBlock } from "@adroit-app/chat-core";
import type { AdroitChat } from "@adroit-app/chat-ui";
import { SAFE_MARKDOWN } from "@adroit-app/chat-ui";
import {
  type FakeAgent,
  fileProvider,
  heldProviders,
  SCENARIOS,
  type Scenario,
} from "@adroit-app/fake-agent";
import type { Meta, StoryObj } from "@storybook/web-components-vite";
import { expect, userEvent, waitFor } from "storybook/test";
import { CHAT_ARG_TYPES, type ChatArgs, frame, mount } from "./play.ts";

const meta: Meta<ChatArgs> = {
  title: "Chat/Completion",
  args: { pace: "end", openTools: false, ...SAFE_MARKDOWN },
  argTypes: CHAT_ARG_TYPES,
};
export default meta;

type Story = StoryObj<ChatArgs>;

const empty = SCENARIOS.find((s) => s.id === "empty") as Scenario;

/** The commands and skills a Claude Code session offers. */
const COMMANDS = [
  { name: "init", description: "Write a CLAUDE.md for this project" },
  { name: "review", description: "Review a pull request", input: { hint: "<pr>" } },
  { name: "release", description: "Cut a release" },
  { name: "compact", description: "Summarise the conversation so far" },
  { name: "pdf", description: "Read and fill PDF forms", input: { hint: "<file>" } },
];

function chatWith(
  args: ChatArgs,
  globals: Record<string, unknown>,
  setUp: (chat: AdroitChat) => void = () => {},
  commands: unknown[] = COMMANDS,
): HTMLElement {
  const chat = mount(empty, args, globals.theme === "light" ? "light" : "dark");
  setUp(chat);
  void chat.updateComplete.then(() =>
    (chat.connection as FakeAgent).play([
      {
        type: "update",
        update: {
          sessionUpdate: "available_commands_update",
          availableCommands: commands,
        } as never,
      },
    ]),
  );
  return frame(chat);
}

/**
 * Writes `text` at the caret as typing does. user-event keeps its own idea of
 * where the caret is, which accepting a completion moves behind its back.
 */
function type(area: HTMLTextAreaElement, text: string): void {
  area.focus();
  for (const char of text) {
    area.setRangeText(char, area.selectionStart, area.selectionEnd, "end");
    area.dispatchEvent(new InputEvent("input", { bubbles: true, data: char }));
  }
}

async function composer(canvasElement: HTMLElement) {
  const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
  await chat.updateComplete;
  const area = chat.shadowRoot?.querySelector("textarea") as HTMLTextAreaElement;
  area.focus();
  const labels = () =>
    [...(chat.shadowRoot?.querySelectorAll(".commands .command .name") ?? [])].map(
      (n) => n.textContent,
    );
  return { chat, area, labels };
}

/** `/` lists the agent's commands, filtered as the user types. */
export const Commands: Story = {
  name: "Commands",
  render: (args, { globals }) => chatWith(args, globals),
  play: async ({ canvasElement }) => {
    const { area, labels } = await composer(canvasElement);
    await waitFor(() => expect(area.disabled).toBe(false));
    type(area, "/re");
    await waitFor(() => expect(labels()).toEqual(["/review", "/release"]));
  },
};

/**
 * Enter or Tab takes the chosen command, its name alone: what it takes shows
 * faint after it until the argument is begun.
 */
export const CommandTaken: Story = {
  name: "A command taken, its argument hinted",
  render: (args, { globals }) => chatWith(args, globals),
  play: async ({ canvasElement }) => {
    const { chat, area, labels } = await composer(canvasElement);
    await waitFor(() => expect(area.disabled).toBe(false));
    type(area, "/re");
    await waitFor(() => expect(labels()).toEqual(["/review", "/release"]));
    await userEvent.keyboard("{ArrowDown}{Enter}");
    expect(area.value).toBe("/release ");
    await waitFor(() => expect(labels()).toEqual([]));
    area.value = "";
    area.dispatchEvent(new InputEvent("input", { bubbles: true }));
    type(area, "/rev");
    await waitFor(() => expect(labels()).toEqual(["/review"]));
    await userEvent.keyboard("{Tab}");
    expect(area.value).toBe("/review ");
    const ghost = () => chat.shadowRoot?.querySelector(".ghost .hint")?.textContent ?? null;
    await waitFor(() => expect(ghost()).toBe("<pr>"));
    type(area, "12");
    await waitFor(() => expect(ghost()).toBeNull());
    area.value = "/review ";
    area.dispatchEvent(new InputEvent("input", { bubbles: true }));
    await waitFor(() => expect(ghost()).toBe("<pr>"));
  },
};

/**
 * The host's own commands come first, over the agent's of the same name; one
 * sent goes to the host as `host-command`, never to the agent.
 */
export const HostCommands: Story = {
  name: "The host's commands",
  render: (args, { globals }) =>
    chatWith(
      args,
      globals,
      (chat) => {
        chat.hostCommands = [
          { type: "command", name: "resume", description: "Continue another session here" },
        ];
      },
      [...COMMANDS, { name: "resume", description: "The agent's own" }],
    ),
  play: async ({ canvasElement }) => {
    const { chat, area, labels } = await composer(canvasElement);
    await waitFor(() => expect(area.disabled).toBe(false));
    type(area, "/re");
    await waitFor(() => expect(labels()).toEqual(["/resume", "/review", "/release"]));
    expect(chat.shadowRoot?.querySelector(".commands .command .description")?.textContent).toBe(
      "Continue another session here",
    );
    const sent: unknown[] = [];
    chat.addEventListener("host-command", (e) => sent.push((e as CustomEvent).detail));
    await userEvent.keyboard("{Enter}");
    type(area, "login");
    await userEvent.keyboard("{Control>}{Enter}{/Control}");
    await waitFor(() => expect(sent).toEqual([{ name: "resume", input: "login" }]));
    expect(area.value).toBe("");
    expect(chat.controller?.state.entries).toEqual([]);
  },
};

/** Skills are listed with the commands, as acp-adapter sends them: described, with what they take. */
export const Skills: Story = {
  name: "Skills",
  render: (args, { globals }) => chatWith(args, globals),
  play: async ({ canvasElement }) => {
    const { chat, area } = await composer(canvasElement);
    await waitFor(() => expect(area.disabled).toBe(false));
    type(area, "/p");
    await waitFor(() =>
      expect(chat.shadowRoot?.querySelector(".commands .command .description")?.textContent).toBe(
        "Read and fill PDF forms",
      ),
    );
    expect(chat.shadowRoot?.querySelector(".commands .command .hint")?.textContent).toBe("<file>");
  },
};

/** `@` completes paths from the host's provider; a folder opens on to what is in it. */
export const NestedPaths: Story = {
  name: "Nested paths",
  render: (args, { globals }) =>
    chatWith(args, globals, (chat) => {
      chat.completionProviders = [fileProvider()];
    }),
  play: async ({ canvasElement }) => {
    const { area, labels } = await composer(canvasElement);
    await waitFor(() => expect(area.disabled).toBe(false));
    type(area, "Look at @sr");
    await waitFor(() => expect(labels()).toEqual(["src/"]));
    await userEvent.keyboard("{Tab}");
    expect(area.value).toBe("Look at @src/");
    await waitFor(() => expect(labels()).toContain("server/"));
  },
};

/** Inside a folder, the list filters as the user types, and Enter takes the path. */
export const NestedPathTaken: Story = {
  name: "Nested paths, a file taken",
  render: (args, { globals }) =>
    chatWith(args, globals, (chat) => {
      chat.completionProviders = [fileProvider()];
    }),
  play: async ({ canvasElement }) => {
    const { chat, area, labels } = await composer(canvasElement);
    await waitFor(() => expect(area.disabled).toBe(false));
    type(area, "Look at @src/");
    await waitFor(() => expect(labels()).toContain("server/"));
    type(area, "ma");
    await waitFor(() => expect(labels()).toEqual(["main.ts"]));
    await userEvent.keyboard("{Enter}");
    expect(area.value).toBe("Look at @src/main.ts ");
    await waitFor(() => expect(labels()).toEqual([]));
    expect(await chat.complete("@", "src/server/")).toHaveLength(3);
  },
};

/** A provider slow to answer: the list says it is looking until the answer comes. */
export const SlowProvider: Story = {
  name: "Slow provider",
  render: (args, { globals }) =>
    chatWith(args, globals, (chat) => {
      chat.completionProviders = [fileProvider(undefined, { delay: 5_000 })];
    }),
  play: async ({ canvasElement }) => {
    const { chat, area } = await composer(canvasElement);
    await waitFor(() => expect(area.disabled).toBe(false));
    type(area, "@src/");
    await waitFor(() =>
      expect(chat.shadowRoot?.querySelector(".completion-empty")?.textContent).toBe("Looking…"),
    );
  },
};

/** Nothing matches: the list says so. */
export const EmptyResults: Story = {
  name: "Empty results",
  render: (args, { globals }) =>
    chatWith(args, globals, (chat) => {
      chat.completionProviders = [fileProvider()];
    }),
  play: async ({ canvasElement }) => {
    const { chat, area } = await composer(canvasElement);
    await waitFor(() => expect(area.disabled).toBe(false));
    type(area, "@zzz");
    await waitFor(() =>
      expect(chat.shadowRoot?.querySelector(".completion-empty")?.textContent).toBe("No matches"),
    );
  },
};

/** Escape closes the list and leaves what was typed. */
export const ListClosed: Story = {
  name: "A list closed with Escape",
  render: (args, { globals }) =>
    chatWith(args, globals, (chat) => {
      chat.completionProviders = [fileProvider()];
    }),
  play: async ({ canvasElement }) => {
    const { chat, area } = await composer(canvasElement);
    await waitFor(() => expect(area.disabled).toBe(false));
    type(area, "@zzz");
    await waitFor(() =>
      expect(chat.shadowRoot?.querySelector(".completion-empty")?.textContent).toBe("No matches"),
    );
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(chat.shadowRoot?.querySelector(".commands")).toBeNull());
    expect(area.value).toBe("@zzz");
  },
};

/** More commands than the list shows at once: the chosen one stays in view as it moves. */
export const ManyCommands: Story = {
  name: "Many commands",
  render: (args, { globals }) =>
    chatWith(
      args,
      globals,
      () => {},
      Array.from({ length: 40 }, (_, n) => ({
        name: `command-${String(n + 1).padStart(2, "0")}`,
        description: `The command numbered ${n + 1}`,
      })),
    ),
  play: async ({ canvasElement }) => {
    const { chat, area } = await composer(canvasElement);
    await waitFor(() => expect(area.disabled).toBe(false));
    type(area, "/command");
    const root = chat.shadowRoot as ShadowRoot;
    await waitFor(() => expect(root.querySelectorAll(".commands .command").length).toBe(40));
    const list = root.querySelector(".commands") as HTMLElement;
    const inView = () => {
      const selected = root.querySelector(".commands .command.selected") as HTMLElement;
      const box = list.getBoundingClientRect();
      const item = selected.getBoundingClientRect();
      return item.top >= box.top - 1 && item.bottom <= box.bottom + 1;
    };
    for (let n = 0; n < 25; n++) {
      await userEvent.keyboard("{Control>}n{/Control}");
      await waitFor(() => expect(inView()).toBe(true));
    }
    expect(area.getAttribute("aria-activedescendant")).toBe("completion-25");
    await userEvent.keyboard("{End}");
    await waitFor(() => expect(inView()).toBe(true));
    // From the last, the next is the first, scrolled back into view.
    await userEvent.keyboard("{Control>}n{/Control}");
    await waitFor(() => expect(area.getAttribute("aria-activedescendant")).toBe("completion-0"));
    await waitFor(() => expect(inView()).toBe(true));
    // The item under the pointer is not drawn as the chosen one.
    const items = root.querySelectorAll<HTMLElement>(".commands .command");
    await userEvent.hover(items[2] as HTMLElement);
    const background = (el: Element | undefined) =>
      el ? getComputedStyle(el).backgroundColor : "";
    expect(background(items[2])).not.toBe(background(items[0]));
    expect(area.getAttribute("aria-activedescendant")).toBe("completion-0");
  },
};

/**
 * Several providers behind `#`, one per kind, as Adroit has for its sessions
 * and terminals: a bare `#` lists every kind, each item showing its kind;
 * a kind's prefix narrows the list to it.
 */
export const KindsBehindOneTrigger: Story = {
  name: "Kinds behind one trigger",
  render: (args, { globals }) =>
    chatWith(args, globals, (chat) => {
      chat.completionProviders = [fileProvider(), ...heldProviders()];
    }),
  play: async ({ canvasElement }) => {
    const { chat, area, labels } = await composer(canvasElement);
    await waitFor(() => expect(area.disabled).toBe(false));
    const kinds = () =>
      [...(chat.shadowRoot?.querySelectorAll(".commands .command .kind-label") ?? [])].map(
        (n) => n.textContent,
      );
    type(area, "Compare #");
    await waitFor(() =>
      expect(labels()).toEqual(["fix-login", "review-session-store", "dev-server", "tests"]),
    );
    expect(kinds()).toEqual(["session", "session", "terminal", "terminal"]);
    type(area, "t:");
    await waitFor(() => expect(labels()).toEqual(["dev-server", "tests"]));
    expect(kinds()).toEqual([]);
  },
};

/** An item of one kind, taken from behind the shared trigger, keeps its kind's prefix. */
export const KindItemTaken: Story = {
  name: "Kinds behind one trigger, an item taken",
  render: (args, { globals }) =>
    chatWith(args, globals, (chat) => {
      chat.completionProviders = [fileProvider(), ...heldProviders()];
    }),
  play: async ({ canvasElement }) => {
    const { chat, area, labels } = await composer(canvasElement);
    await waitFor(() => expect(area.disabled).toBe(false));
    type(area, "Compare #t:");
    await waitFor(() => expect(labels()).toEqual(["dev-server", "tests"]));
    await userEvent.keyboard("{Enter}");
    expect(area.value).toBe("Compare #t:dev-server ");
    await waitFor(() => expect(labels()).toEqual([]));
    expect((await chat.complete("#", "s:fix")).map((i) => i.label)).toEqual(["fix-login"]);
  },
};

/** What the fake agent was sent, prompt by prompt. */
function recordPrompts(chat: AdroitChat): ContentBlock[][] {
  const sent: ContentBlock[][] = [];
  const agent = chat.connection as FakeAgent;
  const prompt = agent.prompt.bind(agent);
  agent.prompt = (request) => {
    sent.push(request.prompt);
    return prompt(request);
  };
  return sent;
}

async function mentionBoth(chat: AdroitChat, area: HTMLTextAreaElement, labels: () => unknown[]) {
  await waitFor(() => expect(area.disabled).toBe(false));
  type(area, "Compare #s:fix");
  await waitFor(() => expect(labels()).toEqual(["fix-login"]));
  await userEvent.keyboard("{Enter}");
  type(area, "with @src/ma");
  await waitFor(() => expect(labels()).toEqual(["main.ts"]));
  await userEvent.keyboard("{Enter}");
  expect(area.value).toBe("Compare #s:fix-login with @src/main.ts ");
  (
    (chat.shadowRoot as ShadowRoot).querySelector(".composer-button.send") as HTMLButtonElement
  ).click();
}

/**
 * A mention whose provider reads it is sent with what it holds, read as the
 * prompt goes: a session's transcript as an embedded resource. A path with
 * nothing to read still goes as a link. Each shows under the sent message as
 * it was written.
 */
export const EmbedsWhatIsMentioned: Story = {
  name: "Embeds what is mentioned",
  render: (args, { globals }) =>
    chatWith(args, globals, (chat) => {
      chat.completionProviders = [fileProvider(), ...heldProviders()];
    }),
  play: async ({ canvasElement }) => {
    const { chat, area, labels } = await composer(canvasElement);
    const sent = recordPrompts(chat);
    await mentionBoth(chat, area, labels);
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]?.map((b) => b.type)).toEqual(["text", "resource", "resource_link"]);
    expect(JSON.stringify(sent[0]?.[1])).toContain("The login form rejects valid passwords.");
    const shown = () =>
      [...(chat.shadowRoot?.querySelectorAll(".message.user .attachments .link") ?? [])].map(
        (n) => n.textContent,
      );
    await waitFor(() => expect(shown()).toEqual(["#s:fix-login", "@src/main.ts"]));
    expect(area.value).toBe("");
  },
};

/** A mention that cannot be read keeps the prompt unsent, the text as written, and says why. */
export const MentionNotRead: Story = {
  name: "Mention not read",
  render: (args, { globals }) =>
    chatWith(args, globals, (chat) => {
      chat.completionProviders = [fileProvider(), ...heldProviders({ gone: ["fix-login"] })];
    }),
  play: async ({ canvasElement }) => {
    const { chat, area, labels } = await composer(canvasElement);
    const sent = recordPrompts(chat);
    await mentionBoth(chat, area, labels);
    await waitFor(() =>
      expect(chat.shadowRoot?.querySelector(".unsent[role=alert]")?.textContent).toContain(
        "#s:fix-login could not be read: the session fix-login is gone",
      ),
    );
    expect(area.value).toBe("Compare #s:fix-login with @src/main.ts ");
    expect(sent).toHaveLength(0);
    expect(chat.shadowRoot?.querySelector(".message.user")).toBeNull();
  },
};

/** Reading a mention that takes its time can be stopped: the prompt stays unsent, the text kept. */
export const StopReadingMentions: Story = {
  name: "Stop reading mentions",
  render: (args, { globals }) =>
    chatWith(args, globals, (chat) => {
      chat.completionProviders = [fileProvider(), ...heldProviders({ readDelay: 60_000 })];
    }),
  play: async ({ canvasElement }) => {
    const { chat, area, labels } = await composer(canvasElement);
    const sent = recordPrompts(chat);
    await mentionBoth(chat, area, labels);
    const root = chat.shadowRoot as ShadowRoot;
    await waitFor(() => expect(root.querySelector(".unsent.resolving")).not.toBeNull());
    expect(area.readOnly).toBe(true);
    (root.querySelector(".composer-button.stop") as HTMLButtonElement).click();
    await waitFor(() => expect(root.querySelector(".unsent")).toBeNull());
    expect(area.readOnly).toBe(false);
    expect(area.value).toBe("Compare #s:fix-login with @src/main.ts ");
    expect(sent).toHaveLength(0);
  },
};

/**
 * Accepted mentions are drawn as tokens in the composer, so what goes with
 * the prompt shows; Backspace at a token's end takes the whole token out,
 * and text that only looks like one is no token.
 */
export const MentionTokens: Story = {
  name: "Mention tokens",
  render: (args, { globals }) =>
    chatWith(args, globals, (chat) => {
      chat.completionProviders = [fileProvider(), ...heldProviders()];
    }),
  play: async ({ canvasElement }) => {
    const { chat, area, labels } = await composer(canvasElement);
    await waitFor(() => expect(area.disabled).toBe(false));
    type(area, "Compare #s:fix");
    await waitFor(() => expect(labels()).toEqual(["fix-login"]));
    await userEvent.keyboard("{Enter}");
    type(area, "with @src/ma");
    await waitFor(() => expect(labels()).toEqual(["main.ts"]));
    await userEvent.keyboard("{Enter}");
    type(area, "and #t:tests");
    const root = chat.shadowRoot as ShadowRoot;
    const tokens = () => [...root.querySelectorAll(".tokens .token")].map((t) => t.textContent);
    await waitFor(() => expect(tokens()).toEqual(["#s:fix-login", "@src/main.ts"]));
    // The token's mark sits under the text it marks.
    const mark = root.querySelector(".tokens .token") as HTMLElement;
    const box = area.getBoundingClientRect();
    const markBox = mark.getBoundingClientRect();
    expect(markBox.top).toBeGreaterThanOrEqual(box.top);
    expect(markBox.bottom).toBeLessThanOrEqual(box.bottom);

    const end = "Compare #s:fix-login".length;
    area.setSelectionRange(end, end);
    area.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Backspace",
        bubbles: true,
        composed: true,
        cancelable: true,
      }),
    );
    await waitFor(() => expect(area.value).toBe("Compare  with @src/main.ts and #t:tests"));
    expect(area.selectionStart).toBe("Compare ".length);
    await waitFor(() => expect(tokens()).toEqual(["@src/main.ts"]));
  },
};
