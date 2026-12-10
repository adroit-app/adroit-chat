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
import { CHAT_ARG_TYPES, type ChatArgs, frame, labelled, mount } from "./play.ts";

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
    await waitFor(() => expect(root()?.querySelector(".thinking .markdown-body li")).toBeTruthy());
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
export const Subagent = story("subagent");
export const Permission = story("permission");
/** An ask the agent stopped waiting on: closed, and kept in the transcript as no longer asked. */
export const WithdrawnAsk: Story = {
  ...story("withdrawn-ask"),
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    const root = () => chat.shadowRoot as ShadowRoot;
    await waitFor(() => expect(root().querySelector(".ask-record")).not.toBeNull());
    expect(root().querySelector(".ask-record .title")?.textContent).toBe(
      "No longer asked · rm -rf dist",
    );
    expect(chat.asking).toBe(false);
    expect(chat.openAsks).toBe(0);
  },
};
export const Elicitation = story("elicitation");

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
    expect(root()?.querySelector(".queued-list")).toBeNull();
  },
};
export const Queued = story("queued");
export const Steer = story("steer");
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
/** What came before the compaction folds to one line, and opens on a click. */
export const Usage: Story = {
  ...story("usage"),
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    const root = () => chat.shadowRoot as ShadowRoot;
    const fold = () => root().querySelector<HTMLElement>(".earlier");
    const prompts = () => [...root().querySelectorAll(".message.user")].map((p) => p.textContent);
    await waitFor(() => expect(prompts().join()).toContain("And how long does it take?"));
    expect(fold()?.textContent).toContain("Earlier conversation · 1 prompt");
    expect(fold()?.getAttribute("aria-expanded")).toBe("false");
    expect(prompts().join()).not.toContain("Explain the build pipeline.");
    expect(root().querySelector(".compaction")).not.toBeNull();

    await userEvent.click(fold() as HTMLElement);
    await waitFor(() => expect(prompts().join()).toContain("Explain the build pipeline."));
    expect(fold()?.getAttribute("aria-expanded")).toBe("true");

    await userEvent.click(fold() as HTMLElement);
    await waitFor(() => expect(prompts().join()).not.toContain("Explain the build pipeline."));
    fold()?.blur();
    await userEvent.unhover(fold() as HTMLElement);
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
    const folds = () => [...root().querySelectorAll<HTMLElement>(".earlier")];
    const prompts = () => [...root().querySelectorAll(".message.user")].map((p) => p.textContent);
    const replies = () => [...root().querySelectorAll(".message.agent")].map((p) => p.textContent);
    await waitFor(() => expect(replies().join()).toContain("The suite needs a token."));
    expect(folds().map((f) => f.textContent?.replace(/\s+/g, " ").trim())).toEqual([
      "Earlier conversation · 2 prompts",
      "Earlier conversation · 2 prompts",
    ]);
    expect(root().querySelectorAll(".compaction")).toHaveLength(2);
    expect(prompts()).toHaveLength(0);
    await waitFor(() => expect(root().querySelector(".turn.failed")).not.toBeNull());

    const second = folds()[1] as HTMLElement;
    await userEvent.click(second);
    await waitFor(() => expect(prompts().join()).toContain("What talks to the API?"));
    expect(prompts().join()).not.toContain("What does the parser do?");
    expect(root().querySelectorAll(".turn.failed")).toHaveLength(1);

    await userEvent.click(second);
    await waitFor(() => expect(prompts()).toHaveLength(0));
    second.blur();
    await userEvent.unhover(second);
  },
};

/** A prompt folds to its first line from its header, and opens again from there. */
export const FoldedPrompt: Story = {
  ...story("reply"),
  name: "A prompt folded",
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    const root = () => chat.shadowRoot as ShadowRoot;
    const prompt = () => root().querySelector(".message.user") as HTMLElement;
    const head = () => prompt().querySelector(".fold-prompt") as HTMLElement;
    await waitFor(() => expect(prompt()?.querySelector(".markdown-body")).not.toBeNull());
    const written = prompt().querySelector(".markdown-body")?.textContent?.trim() ?? "";

    await userEvent.click(head());
    await waitFor(() => expect(prompt().querySelector(".first-line")).not.toBeNull());
    expect(head().getAttribute("aria-expanded")).toBe("false");
    expect(prompt().querySelector(".markdown-body")).toBeNull();
    expect(written.startsWith(prompt().querySelector(".first-line")?.textContent ?? "-")).toBe(
      true,
    );

    head().focus();
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(prompt().querySelector(".markdown-body")).not.toBeNull());
    expect(head().getAttribute("aria-expanded")).toBe("true");

    await userEvent.click(head());
    await waitFor(() => expect(prompt().querySelector(".first-line")).not.toBeNull());
    head().blur();
    await userEvent.unhover(head());
  },
};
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
export const ToolKinds = story("tool-kinds", { openTools: true });
export const MixedTurn = story("mixed-turn");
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
export const RetryAfterSignIn: Story = {
  name: "Retry after sign-in",
  render: (args, { globals }) =>
    frame(mount(scenario("signed-out"), args, globals.theme === "light" ? "light" : "dark")),
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    const root = () => chat.shadowRoot;
    await waitFor(() => expect(root()?.querySelector(".signin")).not.toBeNull());
    expect(root()?.querySelector(".head")?.textContent).toContain("Signed out");
    const agent = [
      ...(root()?.querySelectorAll<HTMLButtonElement>(".signin .ask-answer") ?? []),
    ].find((b) => b.textContent?.includes("API key"));
    agent?.click();
    await waitFor(() => expect(root()?.querySelector(".retry")).not.toBeNull());
    root()?.querySelector<HTMLButtonElement>(".retry .ask-answer.primary")?.click();
    await waitFor(() => expect(root()?.querySelector(".retry")).toBeNull());
    await waitFor(() =>
      expect(
        [...(root()?.querySelectorAll(".message.user") ?? [])].map((m) => m.textContent).join(),
      ).toContain("Now add a test for it."),
    );
  },
};

/**
 * A way to sign in that takes an API key asks for it in a password field;
 * the key reaches the agent with the sign-in and is left nowhere on the page.
 */
export const ApiKeySignIn: Story = {
  name: "API key sign-in",
  render: (args, { globals }) =>
    frame(mount(scenario("api-key-sign-in"), args, globals.theme === "light" ? "light" : "dark")),
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    const root = () => chat.shadowRoot;
    await waitFor(() => expect(root()?.querySelector(".signin")).not.toBeNull());
    const key = [
      ...(root()?.querySelectorAll<HTMLButtonElement>(".signin .ask-answer") ?? []),
    ].find((b) => b.textContent?.includes("Gemini API key"));
    await userEvent.click(key as HTMLElement);
    await waitFor(() => expect(root()?.querySelector(".signin-key input")).not.toBeNull());
    const field = root()?.querySelector(".signin-key input") as HTMLInputElement;
    expect(field.type).toBe("password");
    await userEvent.type(field, "AIza-story-key");
    await userEvent.click(root()?.querySelector(".signin-key button[type=submit]") as HTMLElement);
    await waitFor(() => expect(root()?.querySelector(".signin")).toBeNull());
    const agent = chat.connection as FakeAgent;
    expect(agent.signIns).toEqual([
      { methodId: "gemini-api-key", meta: { "api-key": "AIza-story-key" } },
    ]);
    expect(root()?.innerHTML).not.toContain("AIza-story-key");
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
      chat.send("Also look at @src/config.ts and [the docs](https://example.com/docs)."),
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
    const mention = root()?.querySelector<HTMLElement>(".message.user [data-md-link]");
    const docs = root()?.querySelector<HTMLElement>(".message.user a[href]");
    mention?.click();
    expect(opened.at(-1)).toMatchObject({
      source: "mention",
      absolutePath: "/work/app/src/config.ts",
    });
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

/** What the header says of the agent and its settings, as it reads: each setting by its value. */
function about(chat: AdroitChat): string[] {
  return [...(chat.shadowRoot?.querySelector(".head .about")?.children ?? [])].map(
    (e) => (e.querySelector(".value") ?? e).textContent ?? "",
  );
}

/** The select over the setting the header shows for `category`. */
function settingSelect(chat: AdroitChat, category: string): HTMLSelectElement | null {
  return chat.shadowRoot?.querySelector(`.head .about .setting.${category} select`) ?? null;
}

/** The header names the agent, then its model, effort and mode, kept current as the agent reports them. */
export const Settings: Story = {
  ...story("settings"),
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    await waitFor(() =>
      expect(about(chat)).toEqual(["Claude Code", "Opus 5.5", "High", "Accept edits"]),
    );
    expect(chat.shadowRoot?.querySelector(".head .about")?.getAttribute("title")).toBe(
      "Agent: Claude Code\nModel: Opus 5.5\nEffort: High\nPermission mode: Accept edits",
    );
  },
};

/** An agent that reports no settings, named with the model the host started it with. */
export const SettingsStarted: Story = {
  ...story("settings-started"),
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    await waitFor(() => expect(about(chat)).toEqual(["Codex", "gpt-5.5"]));
    // What the host started the agent with is not the agent's to change here.
    expect(chat.shadowRoot?.querySelector(".head .about select")).toBeNull();
  },
};

/** A setting the agent reports is changed from the header, by keyboard as by pointer. */
export const SettingsChange: Story = {
  ...story("settings-change"),
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    await waitFor(() => expect(about(chat)).toEqual(["Claude Code", "Opus 5.5", "High", "Plan"]));
    const model = settingSelect(chat, "model") as HTMLSelectElement;
    expect(model.getAttribute("aria-label")).toBe("Model");
    // In the tab order after the title, one stop per setting, as native selects the keys change.
    const stops = [...(chat.shadowRoot?.querySelectorAll(".head button, .head select") ?? [])]
      .filter((e) => (e as HTMLElement).tabIndex >= 0)
      .map((e) => e.getAttribute("aria-label") ?? e.className);
    expect(stops).toEqual(["title", "Model", "Effort", "Permission mode"]);
    model.focus();
    expect(chat.shadowRoot?.activeElement).toBe(model);

    await userEvent.selectOptions(model, "sonnet");

    await waitFor(() => expect(about(chat)).toEqual(["Claude Code", "Sonnet 5.5", "High", "Plan"]));
    expect(model.value).toBe("sonnet");
    expect(chat.shadowRoot?.querySelector(".config-error")).toBeNull();
  },
};

/** A change the agent refuses goes back to the value before, and says why until dismissed. */
export const SettingsRefused: Story = {
  ...story("settings-change"),
  name: "Changing a setting the agent refuses",
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    const mode = () => settingSelect(chat, "mode") as HTMLSelectElement;
    await waitFor(() => expect(mode()).toBeTruthy());

    await userEvent.selectOptions(mode(), "bypassPermissions");

    const error = () => chat.shadowRoot?.querySelector(".config-error");
    await waitFor(() => expect(error()).toBeTruthy());
    expect(error()?.getAttribute("role")).toBe("alert");
    expect(error()?.textContent).toContain(
      "Could not change Permission mode: Bypass permissions is turned off by your organization",
    );
    expect(about(chat)).toEqual(["Claude Code", "Opus 5.5", "High", "Plan"]);
    expect(mode().value).toBe("plan");
  },
};

/** A setting changed while a turn runs goes at once; the turn runs on. */
export const SettingsWhileWorking: Story = {
  ...story("settings-while-working"),
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    const working = () => chat.shadowRoot?.querySelector(".head .ended.running");
    await waitFor(() => expect(working()).toBeTruthy());

    await userEvent.selectOptions(settingSelect(chat, "mode") as HTMLSelectElement, "acceptEdits");

    await waitFor(() =>
      expect(about(chat)).toEqual(["Claude Code", "Opus 5.5", "High", "Accept edits"]),
    );
    expect(working()).toBeTruthy();
  },
};
