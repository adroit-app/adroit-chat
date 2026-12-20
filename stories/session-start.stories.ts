import type { ContentBlock, SessionConfigOption } from "@adroit-app/chat-core";
import { neovimPrompt } from "@adroit-app/chat-ui/prompt-neovim";
import { KnownOptions } from "@adroit-app/session-start";
import type {
  AdroitSessionStart,
  SessionChoice,
  SessionList,
  StartAgent,
  StartChoice,
} from "@adroit-app/session-start";
import type { Meta, StoryObj } from "@storybook/web-components-vite";
import { expect, userEvent, waitFor } from "storybook/test";
import { FakeNeovim } from "./fake-neovim.ts";

const meta: Meta = { title: "Session start" };
export default meta;

type Story = StoryObj;

/** The screen, with what it sent and the sessions it asked to show, for the play functions. */
type Page = AdroitSessionStart & { started: StartChoice[]; shown: [string, string][] };

/** The agents a user set up in agents.toml, as the host offers them. */
const AGENTS: StartAgent[] = [
  { id: "claude-work", name: "Claude (work)", kind: "claude", label: "Claude (work)" },
  { id: "claude", kind: "claude", label: "Claude Code" },
  { id: "codex", kind: "codex", label: "Codex" },
  { id: "pi-gpt", name: "Pi with GPT", kind: "pi", label: "Pi with GPT" },
];

const HERE = "/Users/me/work/adroit-chat";
const SCRATCH = "/Users/me/.local/share/adroit-chat/scratch";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** A time `ago` milliseconds before the clock the story runs under, which a screenshot fixes. */
const past = (ago: number) => new Date(Date.now() - ago).toISOString();

/** What each agent has in the folder, as the host lists it. */
const listed = (): Record<string, SessionList> => ({
  "claude-work": {
    forks: true,
    sessions: [
      {
        id: "0b6f3c1e-8d2a-4c57-9a41-5e2f7d90c3ab",
        title: "Stack the completion work",
        updatedAt: past(2 * HOUR),
      },
      {
        id: "4e5f9a8b-7c6d-4c3d-8e2f-c2a1f0e91b3d",
        title: "Resolve bare file names in the Chat",
        updatedAt: past(3 * MINUTE),
        live: true,
      },
      {
        id: "7d90c3ab-5e2f-4a41-8d2a-0b6f3c1e4c57",
        title: "Mermaid flicker while streaming",
        updatedAt: past(26 * HOUR),
        open: true,
      },
      { id: "c2a1f0e9-1b3d-4e5f-9a8b-7c6d5e4f3a2b", title: null, updatedAt: past(5 * HOUR) },
    ],
  },
  codex: {
    forks: false,
    sessions: [
      {
        id: "9f8e7d6c-5b4a-4c3d-8e2f-1a0b9c8d7e6f",
        title: "Review the start form",
        updatedAt: past(72 * HOUR),
      },
    ],
  },
});

const select = (
  configId: string,
  category: string,
  currentValue: string,
  names: Record<string, string>,
): SessionConfigOption => ({
  configId,
  name: configId[0]?.toUpperCase() + configId.slice(1),
  category,
  type: "select",
  currentValue,
  options: Object.entries(names).map(([value, name]) => ({ value, name })),
});

/** The settings a session of each agent would start with, as the host reads them. */
const OPTIONS: Record<string, SessionConfigOption[]> = {
  "claude-work": [
    select("mode", "mode", "auto", { default: "Default", auto: "Auto", plan: "Plan" }),
    select("model", "model", "opus", { opus: "Opus", sonnet: "Sonnet", haiku: "Haiku" }),
    select("effort", "thought_level", "medium", { low: "Low", medium: "Medium", high: "High" }),
  ],
  codex: [select("model", "model", "gpt", { gpt: "GPT" })],
};

/** What the agent last offered in the folder, `options`, kept in memory. */
function remembered(options: SessionConfigOption[]): KnownOptions {
  const kept = new Map<string, string>();
  const known = new KnownOptions({
    getItem: (key) => kept.get(key) ?? null,
    setItem: (key, value) => void kept.set(key, value),
  });
  known.put("claude-work", HERE, options);
  return known;
}

/** The folders inside each folder, as the host completes a typed path. */
const TREE: Record<string, string[]> = {
  "~/": ["notes", "work"],
  "~/work/": ["acp-adapter", "adroit-chat", "archive"],
  "~/work/archive/": ["2025", "2026"],
};

const theme = (globals: Record<string, unknown>) => (globals.theme === "light" ? "light" : "dark");

/**
 * The screen as the app's window gives it: the agents, the folders used
 * lately, the scratch folder, and every agent's sessions in the folder.
 */
function screen(
  t: "light" | "dark",
  sessions: (agent: string, cwd: string | null) => Promise<SessionChoice[] | SessionList> = async (
    agent,
    cwd,
  ) => (cwd === HERE ? (listed()[agent] ?? []) : []),
): Page {
  const page = document.createElement("adroit-session-start") as Page;
  page.theme = t;
  page.agents = AGENTS;
  page.defaultAgent = "claude";
  page.home = "/Users/me";
  page.scratch = SCRATCH;
  page.defaults = {};
  page.recentFolders = [
    { path: HERE, agent: "claude-work", usedAt: past(30 * MINUTE) },
    { path: "/Users/me/work/acp-adapter", agent: "codex", usedAt: past(26 * HOUR) },
    { path: SCRATCH, agent: "claude", usedAt: past(30 * HOUR) },
  ];
  page.completeFolder = async (typed) => {
    const cut = typed.lastIndexOf("/") + 1;
    const [parent, segment] = [typed.slice(0, cut), typed.slice(cut).toLowerCase()];
    return (TREE[parent] ?? [])
      .filter((name) => name.toLowerCase().startsWith(segment))
      .map((name) => `${parent}${name}/`);
  };
  page.pickFolder = async () => "/Users/me/work/acp-adapter";
  page.listSessions = sessions;
  page.started = [];
  page.shown = [];
  page.showSession = (agent, id) => page.shown.push([agent, id]);
  page.readOptions = async (agent) => OPTIONS[agent] ?? null;
  // Never resolves, as the window leaves the page once the session started.
  page.startSession = (choice) => {
    page.started.push(choice);
    return new Promise(() => {});
  };
  page.style.height = "100vh";
  return page;
}

/** The screen opened on a folder. */
function inFolder(t: "light" | "dark", defaults: Page["defaults"] = { cwd: HERE }): Page {
  const page = screen(t);
  page.defaults = defaults;
  return page;
}

async function drawn(canvasElement: HTMLElement): Promise<{ page: Page; root: ShadowRoot }> {
  const page = canvasElement.querySelector("adroit-session-start") as Page;
  await page.updateComplete;
  return { page, root: page.shadowRoot as ShadowRoot };
}

/**
 * Types `typed` in the folder field opened again. user-event types from
 * what it last saw the field hold, and misses the field emptied as it
 * opens inside a shadow root, so the text is set as typing would.
 */
async function retype(field: HTMLInputElement, typed: string): Promise<void> {
  await userEvent.click(field);
  field.value = typed;
  field.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
}

const text = (root: ParentNode, selector: string) =>
  [...root.querySelectorAll(selector)].map((e) => e.textContent?.trim().replace(/\s+/g, " "));

/** The picker the screen shows, once its sessions are listed. */
async function picker(root: ShadowRoot): Promise<ShadowRoot> {
  const shown = await waitFor(() => {
    const picker = root.querySelector("adroit-session-picker");
    expect(picker).not.toBeNull();
    return picker as HTMLElement;
  });
  const inner = shown.shadowRoot as ShadowRoot;
  await waitFor(() => expect(inner.querySelector(".body")?.textContent).not.toContain("Looking"));
  return inner;
}

/** The Chat the prompt is written in. */
const within = (page: Page) => page.chat.shadowRoot as ShadowRoot;

/** Writes `prompt` in the Chat's composer and sends it with its key. */
async function send(page: Page, prompt: string): Promise<void> {
  page.focusPrompt();
  await waitFor(() => expect(within(page).activeElement?.tagName).toBe("TEXTAREA"));
  await userEvent.keyboard(prompt);
  await userEvent.keyboard("{Control>}{Enter}{/Control}");
}

const written = (prompt: string): ContentBlock[] => [{ type: "text", text: prompt }];

const picks = (page: Page) => text(within(page), ".composer-pick .pick-value");

/** Picks `value` for `configId` from the composer. */
async function pick(page: Page, configId: string, value: string): Promise<void> {
  const at = `.composer-pick[data-config-id="${configId}"]`;
  await waitFor(() => expect(within(page).querySelector(at)).not.toBeNull());
  await userEvent.click(within(page).querySelector(`${at} button`) as HTMLElement);
  await waitFor(() => expect(within(page).querySelector(`${at} .pick-menu`)).not.toBeNull());
  await userEvent.click(within(page).querySelector(`[data-value="${value}"]`) as HTMLElement);
}

/**
 * As a window opens without a folder: the session starts in the scratch
 * folder, with the settings its agent offers under the prompt, and sending
 * the first prompt starts it.
 */
export const Scratch: Story = {
  render: (_, { globals }) => screen(theme(globals)),
  play: async ({ canvasElement }) => {
    const { page, root } = await drawn(canvasElement);
    expect(root.querySelector("h1")?.textContent).toBe("New session");
    expect(root.querySelector(".path")?.textContent).toBe("Scratch");
    expect((root.querySelector("#folder") as HTMLInputElement).placeholder).toBe("Scratch");
    expect((root.querySelector("#agent") as HTMLSelectElement).value).toBe("claude-work");
    expect(text(root, ".card > label")).toEqual(["Starts in", "Agent setup", "Continues"]);
    await waitFor(() => expect(picks(page)).toEqual(["Auto", "Opus", "Medium"]));
    await waitFor(() => expect(within(page).activeElement?.tagName).toBe("TEXTAREA"));
  },
};

/** The prompt sent starts the session once, and stays in sight while it starts. */
export const Starting: Story = {
  render: (_, { globals }) => inFolder(theme(globals)),
  play: async ({ canvasElement }) => {
    const { page, root } = await drawn(canvasElement);
    await waitFor(() => expect(picks(page)).toHaveLength(3));
    await send(page, "Sketch a parser for TOML");
    const choice: StartChoice = {
      agent: "claude-work",
      cwd: HERE,
      prompt: written("Sketch a parser for TOML"),
      resume: null,
      fork: false,
      options: { mode: "auto", model: "opus", effort: "medium" },
    };
    await waitFor(() => expect(page.started).toEqual([choice]));
    await waitFor(() =>
      expect((root.querySelector("#agent") as HTMLSelectElement).disabled).toBe(true),
    );
    await waitFor(() =>
      expect(within(page).querySelector(".prompt.sending")?.textContent).toContain(
        "Sketch a parser for TOML",
      ),
    );
    // Nothing more can be written, which would be lost as the window leaves the page.
    await userEvent.keyboard("and more");
    await userEvent.keyboard("{Control>}{Enter}{/Control}");
    expect(page.chat.inert).toBe(true);
    expect(page.chat.draft).toBe("");
    expect(page.started).toEqual([choice]);
  },
};

/**
 * The mode, model and effort are picked under the prompt as in a session;
 * what is picked goes with the start, and goes back when the agent changes.
 */
export const PickingSettings: Story = {
  render: (_, { globals }) => inFolder(theme(globals)),
  play: async ({ canvasElement }) => {
    const { page, root } = await drawn(canvasElement);
    await pick(page, "model", "sonnet");
    await waitFor(() => expect(picks(page)).toEqual(["Auto", "Sonnet", "Medium"]));
    await userEvent.selectOptions(root.querySelector("#agent") as HTMLSelectElement, "codex");
    await waitFor(() => expect(picks(page)).toEqual(["GPT"]));
    await userEvent.selectOptions(root.querySelector("#agent") as HTMLSelectElement, "claude-work");
    await waitFor(() => expect(picks(page)).toEqual(["Auto", "Opus", "Medium"]));
    await pick(page, "effort", "high");
    await waitFor(() => expect(picks(page)).toEqual(["Auto", "Opus", "High"]));
    const { startSession } = page;
    page.startSession = async (choice) => {
      page.started.push(choice);
      throw new Error("not yet");
    };
    await send(page, "Plan it");
    await waitFor(() =>
      expect(page.started.at(-1)?.options).toEqual({ mode: "auto", model: "opus", effort: "high" }),
    );
    page.startSession = startSession;
  },
};

/** The efforts offered are those of the model picked, which are read once it is. */
export const PickingAModel: Story = {
  render: (_, { globals }) => {
    const page = inFolder(theme(globals));
    const [mode, model, effort] = OPTIONS["claude-work"] ?? [];
    page.readOptions = async (_agent, _cwd, _resume, picked) => {
      // Read by the host, it comes after the answer to the pick itself.
      await new Promise((resolve) => setTimeout(resolve));
      return [
        mode,
        model,
        picked.model === "sonnet"
          ? select("effort", "thought_level", "high", { high: "High", max: "Max" })
          : effort,
      ].filter((one) => one !== undefined);
    };
    return page;
  },
  play: async ({ canvasElement }) => {
    const { page } = await drawn(canvasElement);
    await pick(page, "model", "sonnet");
    await waitFor(() => expect(picks(page)).toEqual(["Auto", "Sonnet", "High"]));
    await pick(page, "effort", "max");
    await waitFor(() => expect(picks(page)).toEqual(["Auto", "Sonnet", "Max"]));
    page.startSession = async (choice) => {
      page.started.push(choice);
      throw new Error("not yet");
    };
    await send(page, "Think hard");
    await waitFor(() =>
      expect(page.started.map((s) => s.options)).toEqual([
        { mode: "auto", model: "sonnet", effort: "max" },
      ]),
    );
  },
};

/** A prompt sent while the settings are still read waits for them, and is refused when a pick is gone. */
export const OptionsStillRead: Story = {
  render: (_, { globals }) => {
    const page = inFolder(theme(globals));
    page.knownOptions = remembered(OPTIONS["claude-work"] ?? []);
    return page;
  },
  play: async ({ canvasElement }) => {
    const { page, root } = await drawn(canvasElement);
    let answer: (options: SessionConfigOption[]) => void = () => {};
    page.readOptions = () =>
      new Promise((resolve) => {
        answer = resolve;
      });
    await page.updateComplete;
    await pick(page, "model", "haiku");
    await waitFor(() => expect(picks(page)).toEqual(["Auto", "Haiku", "Medium"]));
    await send(page, "Quick question");
    await waitFor(() => expect(page.chat.inert).toBe(true));
    const { pickFolder } = page;
    page.pickFolder = async () => "/srv/other";
    await userEvent.keyboard("{Control>}o{/Control}");
    await page.updateComplete;
    page.pickFolder = pickFolder;
    expect(root.querySelector(".path")?.textContent).toBe("~/work/adroit-chat");
    expect(page.started).toEqual([]);
    answer([select("model", "model", "opus", { opus: "Opus" })]);
    await waitFor(() =>
      expect(within(page).querySelector(".queued-msg.failed")?.textContent).toContain(
        "What was picked for Model is no longer offered",
      ),
    );
    expect(page.started).toEqual([]);
    await waitFor(() => expect(within(page).activeElement?.tagName).toBe("TEXTAREA"));
  },
};

/**
 * A setting picked is gone once the settings are read: the form says so, and
 * refuses the prompt once, which goes without it when sent again.
 */
export const PickLost: Story = {
  render: (_, { globals }) => {
    const page = inFolder(theme(globals));
    page.knownOptions = remembered(OPTIONS["claude-work"] ?? []);
    return page;
  },
  play: async ({ canvasElement }) => {
    const { page, root } = await drawn(canvasElement);
    let answer: (options: SessionConfigOption[]) => void = () => {};
    page.readOptions = () =>
      new Promise((resolve) => {
        answer = resolve;
      });
    await page.updateComplete;
    await pick(page, "effort", "high");
    await waitFor(() => expect(picks(page)).toEqual(["Auto", "Opus", "High"]));
    answer([select("model", "model", "opus", { opus: "Opus", sonnet: "Sonnet" })]);
    await waitFor(() =>
      expect(root.querySelector(".options")?.textContent).toContain(
        "What was picked for Effort is no longer offered",
      ),
    );
    await send(page, "Quick question");
    const failed = () => within(page).querySelector(".queued-msg.failed");
    await waitFor(() => expect(failed()?.textContent).toContain("send again to start without it"));
    expect(page.started).toEqual([]);
    const { startSession } = page;
    page.startSession = async (choice) => {
      page.started.push(choice);
      throw new Error("not yet");
    };
    expect(page.chat.draft).toBe("");
    expect(within(page).querySelector("textarea")?.value).toBe("");
    await userEvent.click(within(page).querySelector(`[data-action="retry"]`) as HTMLElement);
    await waitFor(() =>
      expect(page.started.map((s) => [s.prompt, s.options])).toEqual([
        [written("Quick question"), { model: "opus" }],
      ]),
    );
    page.startSession = startSession;
  },
};

/** The agent's settings could not be read: the form says why, and reads them again when asked. */
export const OptionsUnread: Story = {
  render: (_, { globals }) => {
    const page = inFolder(theme(globals));
    page.readOptions = async () => {
      throw { code: -32603, message: "Internal error", data: "claude: command not found" };
    };
    return page;
  },
  play: async ({ canvasElement }) => {
    const { page, root } = await drawn(canvasElement);
    await waitFor(() =>
      expect(root.querySelector(".reason")?.textContent).toBe("claude: command not found"),
    );
    const { readOptions } = page;
    let asked = 0;
    page.readOptions = async (...args) => {
      asked += 1;
      return (await readOptions?.(...args)) ?? null;
    };
    await waitFor(() => expect(asked).toBe(1));
    await waitFor(() => expect(root.querySelector(".retry")).not.toBeNull());
    await userEvent.click(root.querySelector(".retry") as HTMLElement);
    await waitFor(() => expect(asked).toBe(2));
    await waitFor(() => expect(root.querySelector(".retry")).not.toBeNull());
  },
};

/**
 * Continues offers the agent's sessions in the folder: one that may still
 * run elsewhere is continued as a copy, and one open in another window is
 * shown there.
 */
export const Continuing: Story = {
  render: (_, { globals }) => inFolder(theme(globals)),
  play: async ({ canvasElement }) => {
    const { page, root } = await drawn(canvasElement);
    const asked: (string | null)[] = [];
    page.readOptions = async (agent, _cwd, resume) => {
      asked.push(resume);
      return OPTIONS[agent] ?? null;
    };
    const continues = root.querySelector("#continues") as HTMLSelectElement;
    await waitFor(() =>
      expect(text(continues, "option")).toEqual([
        "A new conversation",
        "Stack the completion work · 2 hours ago",
        "Resolve bare file names in the Chat · 3 minutes ago",
        "Mermaid flicker while streaming · open in another window",
        "Untitled (c2a1f0e9) · 5 hours ago",
      ]),
    );
    await userEvent.selectOptions(continues, "7d90c3ab-5e2f-4a41-8d2a-0b6f3c1e4c57");
    await waitFor(() => expect(root.querySelector(".show")).not.toBeNull());
    await userEvent.click(root.querySelector(".show") as HTMLElement);
    expect(page.shown).toEqual([["claude-work", "7d90c3ab-5e2f-4a41-8d2a-0b6f3c1e4c57"]]);
    await userEvent.selectOptions(continues, "0b6f3c1e-8d2a-4c57-9a41-5e2f7d90c3ab");
    const copy = () => root.querySelector(".copy input") as HTMLInputElement;
    await waitFor(() => expect(copy()?.checked).toBe(false));
    await waitFor(() => expect(asked.at(-1)).toBe("0b6f3c1e-8d2a-4c57-9a41-5e2f7d90c3ab"));
    await userEvent.selectOptions(continues, "4e5f9a8b-7c6d-4c3d-8e2f-c2a1f0e91b3d");
    await waitFor(() => expect(copy()?.checked).toBe(true));
    expect(root.querySelector(".warning")?.textContent).toContain("may still be running elsewhere");
    await waitFor(() => expect(picks(page)).toEqual(["Auto", "Opus", "Medium"]));
    page.startSession = async (choice) => {
      page.started.push(choice);
      throw new Error("not yet");
    };
    await send(page, "Go on");
    await waitFor(() =>
      expect(page.started).toEqual([
        {
          agent: "claude-work",
          cwd: HERE,
          prompt: written("Go on"),
          resume: "4e5f9a8b-7c6d-4c3d-8e2f-c2a1f0e91b3d",
          fork: true,
          options: { mode: "auto", model: "opus", effort: "medium" },
        },
      ]),
    );
  },
};

/** The prompt is written in Neovim where the settings say so, whose keys the screen leaves to it. */
export const InNeovim: Story = {
  render: (_, { globals }) => {
    const page = inFolder(theme(globals));
    void page.updateComplete.then(async () => {
      page.chat.promptInput = await neovimPrompt(new FakeNeovim(), { background: theme(globals) });
    });
    return page;
  },
  play: async ({ canvasElement }) => {
    const { page, root } = await drawn(canvasElement);
    await waitFor(() => expect(within(page).querySelector(".neovim-input")).not.toBeNull());
    (within(page).querySelector(".neovim-input") as HTMLElement).focus();
    await userEvent.keyboard("Tidy up");
    await waitFor(() => expect(page.chat.draft).toBe("Tidy up"));
    await userEvent.keyboard("{Control>}r{/Control}");
    await page.updateComplete;
    expect(root.querySelector("adroit-session-picker")).toBeNull();
    await userEvent.keyboard("{Control>}{Enter}{/Control}");
    await waitFor(() => expect(page.started[0]?.prompt).toEqual(written("Tidy up")));
  },
};

/**
 * The folder field lists the scratch folder and the folders used lately,
 * the scratch folder once; typing narrows them, and Enter chooses one.
 */
export const ChoosingAFolder: Story = {
  render: (_, { globals }) => screen(theme(globals)),
  play: async ({ canvasElement }) => {
    const { page, root } = await drawn(canvasElement);
    const field = root.querySelector("#folder") as HTMLInputElement;
    await userEvent.click(field);
    expect(text(root, ".folder .name")).toEqual(["Scratch", "adroit-chat", "acp-adapter"]);
    expect(text(root, ".group")).toEqual(["Recent"]);
    await userEvent.keyboard("ad");
    expect(text(root, ".folder .name")).toEqual(["adroit-chat", "acp-adapter"]);
    await userEvent.keyboard("{ArrowDown}{ArrowDown}");
    expect(field.getAttribute("aria-activedescendant")).toBe("folder-1");
    await userEvent.keyboard("{Enter}");
    expect(root.querySelector(".folders")).toBeNull();
    expect(root.querySelector(".path")?.textContent).toBe("~/work/acp-adapter");
    expect(page.started).toEqual([]);
    await userEvent.click(field);
    expect(text(root, ".folder .name")).toEqual(["Scratch", "adroit-chat", "acp-adapter"]);
  },
};

/** A typed path is the folder itself, and Enter on a folder that completes it goes on into it. */
export const CompletingAFolder: Story = {
  render: (_, { globals }) => screen(theme(globals)),
  play: async ({ canvasElement }) => {
    const { page, root } = await drawn(canvasElement);
    const field = root.querySelector("#folder") as HTMLInputElement;
    await userEvent.click(field);
    await userEvent.keyboard("~/work/ar");
    await waitFor(() => expect(text(root, ".folder.completion .name")).toEqual(["archive"]));
    await userEvent.keyboard("{ArrowDown}{Enter}");
    expect(field.value).toBe("~/work/archive/");
    await waitFor(() => expect(text(root, ".folder .name")).toEqual(["2025", "2026"]));
    await userEvent.keyboard("{ArrowUp}{Enter}");
    expect(field.value).toBe("~/work/archive/2026/");
    await userEvent.keyboard("{Enter}");
    expect(root.querySelector(".path")?.textContent).toBe("~/work/archive/2026");
    expect(page.folder).toBe("/Users/me/work/archive/2026/");
    page.startSession = async (choice) => {
      page.started.push(choice);
      throw new Error("not yet");
    };
    await send(page, "Tidy the archive");
    await waitFor(() => expect(page.started.at(-1)?.cwd).toBe("~/work/archive/2026/"));
    await waitFor(() => expect(field.disabled).toBe(false));
    await retype(field, "~/work/ar");
    await waitFor(() => expect(text(root, ".folder.completion .name")).toEqual(["archive"]));
  },
};

/** Opened on a folder, the screen names it, and the agent can be changed. */
export const InAFolder: Story = {
  render: (_, { globals }) => inFolder(theme(globals)),
  play: async ({ canvasElement }) => {
    const { page, root } = await drawn(canvasElement);
    expect(root.querySelector(".path")?.textContent).toBe("~/work/adroit-chat");
    expect((root.querySelector("#folder") as HTMLInputElement).value).toBe("~/work/adroit-chat");
    await userEvent.selectOptions(root.querySelector("#agent") as HTMLSelectElement, "codex");
    // A path typed and not chosen is taken as the field is left.
    const field = root.querySelector("#folder") as HTMLInputElement;
    await userEvent.click(field);
    await userEvent.keyboard("/srv/site");
    page.focusPrompt();
    await waitFor(() => expect(root.querySelector(".path")?.textContent).toBe("/srv/site"));
    await retype(field, "/srv/blog");
    await userEvent.keyboard("{Control>}r{/Control}");
    const list = await picker(root);
    expect(list.querySelector(".where")?.textContent).toContain("/srv/blog");
    await userEvent.keyboard("{Escape}");
  },
};

/** A PNG of `color`, named `name`, as a file pasted, dropped or chosen. */
async function pngFile(name: string, color: string): Promise<File> {
  const canvas = document.createElement("canvas");
  canvas.width = 48;
  canvas.height = 32;
  const context = canvas.getContext("2d") as CanvasRenderingContext2D;
  context.fillStyle = color;
  context.fillRect(0, 0, 48, 32);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  return new File([blob as Blob], name, { type: "image/png" });
}

/** `files` as a paste or a drop carries them. */
function transfer(files: File[]): DataTransfer {
  const carried = new DataTransfer();
  for (const file of files) carried.items.add(file);
  return carried;
}

/**
 * Images are attached at the composer, as in a session: pasted in the
 * prompt, dropped on the screen or chosen with the attach button, they go
 * with the first prompt.
 */
export const AttachingImages: Story = {
  render: (_, { globals }) => inFolder(theme(globals)),
  play: async ({ canvasElement }) => {
    const { page, root } = await drawn(canvasElement);
    await waitFor(() => expect(picks(page)).toHaveLength(3));
    const chosen = await pngFile("chosen.png", "#3a7");
    page.chat.pickImages = async () => [chosen];
    const names = () => text(within(page), ".thumb-name");
    within(page)
      .querySelector("textarea")
      ?.dispatchEvent(
        new ClipboardEvent("paste", {
          clipboardData: transfer([await pngFile("pasted.png", "#c53")]),
          bubbles: true,
          composed: true,
          cancelable: true,
        }),
      );
    await waitFor(() => expect(names()).toEqual(["pasted.png"]));
    root.querySelector(".card")?.dispatchEvent(
      new DragEvent("drop", {
        dataTransfer: transfer([await pngFile("dropped.png", "#36c")]),
        bubbles: true,
        composed: true,
        cancelable: true,
      }),
    );
    await waitFor(() => expect(names()).toEqual(["pasted.png", "dropped.png"]));
    await userEvent.click(within(page).querySelector(".attach") as HTMLElement);
    await waitFor(() => expect(names()).toEqual(["pasted.png", "dropped.png", "chosen.png"]));
    page.focusPrompt();
    await waitFor(() => expect(within(page).activeElement?.tagName).toBe("TEXTAREA"));
    await userEvent.keyboard("What is wrong in these?");
  },
};

/** The images attached start the session with the prompt, each as ACP's image content. */
export const SendingImages: Story = {
  render: (_, { globals }) => inFolder(theme(globals)),
  play: async ({ canvasElement }) => {
    const { page } = await drawn(canvasElement);
    const image = await pngFile("chosen.png", "#3a7");
    await page.chat.attach([image]);
    await send(page, "What is this?");
    const data = btoa(String.fromCharCode(...new Uint8Array(await image.arrayBuffer())));
    await waitFor(() =>
      expect(page.started[0]?.prompt).toEqual([
        { type: "text", text: "What is this?" },
        { type: "image", data, mimeType: "image/png" },
      ]),
    );
  },
};

/** The screen's keys work with nothing on it focused, as after a click on its background. */
export const KeysWithNothingFocused: Story = {
  render: (_, { globals }) => inFolder(theme(globals)),
  play: async ({ canvasElement }) => {
    const { page, root } = await drawn(canvasElement);
    const chosen: string[] = [];
    page.pickFolder = async (from) => {
      chosen.push(from);
      return null;
    };
    const blur = () => (within(page).activeElement as HTMLElement | null)?.blur();
    await waitFor(() => expect(within(page).activeElement).not.toBeNull());
    blur();
    await userEvent.keyboard("{Control>}o{/Control}");
    await waitFor(() => expect(chosen).toEqual([HERE]));
    blur();
    await userEvent.keyboard("{Control>}r{/Control}");
    await picker(root);
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(root.querySelector("adroit-session-picker")).toBeNull());
  },
};

/**
 * Mod+R lists the agent's sessions in the folder, newest first; typing
 * narrows them, Enter continues one, Mod+Enter a copy of it, and one open
 * in another window is shown there.
 */
export const ResumingASession: Story = {
  render: (_, { globals }) => inFolder(theme(globals)),
  play: async ({ canvasElement }) => {
    const { page, root } = await drawn(canvasElement);
    page.startSession = async (choice) => {
      page.started.push(choice);
    };
    await userEvent.keyboard("{Control>}r{/Control}");
    const list = await picker(root);
    expect(text(list, ".row .title")).toEqual([
      "Resolve bare file names in the Chat",
      "Stack the completion work",
      "Untitled",
      "Mermaid flicker while streaming",
    ]);
    expect(list.querySelector(".where")?.textContent).toContain("Claude (work)");
    expect(list.activeElement?.id).toBe("query");
    await userEvent.tab();
    await userEvent.tab({ shift: true });
    expect(list.activeElement?.id).toBe("query");
    // A pick continues with the agent the sessions were listed for, whatever is chosen behind.
    const agent = root.querySelector("#agent") as HTMLSelectElement;
    agent.value = "codex";
    agent.dispatchEvent(new Event("change"));
    (list.querySelector("#query") as HTMLInputElement).focus();
    await userEvent.keyboard("stack{Enter}");
    expect(page.started).toEqual([
      {
        agent: "claude-work",
        cwd: HERE,
        prompt: null,
        resume: "0b6f3c1e-8d2a-4c57-9a41-5e2f7d90c3ab",
        fork: false,
        options: {},
      },
    ]);
    await waitFor(() => expect(root.querySelector("adroit-session-picker")).toBeNull());
  },
};

/** Mod+Enter in the picker continues a copy, and a start refused is said on the form, to pick again. */
export const ResumingRefused: Story = {
  render: (_, { globals }) => inFolder(theme(globals)),
  play: async ({ canvasElement }) => {
    const { page, root } = await drawn(canvasElement);
    page.startSession = async (choice) => {
      page.started.push(choice);
      throw {
        code: -32602,
        message: "Invalid params",
        data: "Codex has no thread t1: thread t1 already has an active writer",
      };
    };
    page.openPicker();
    await picker(root);
    await userEvent.keyboard("{Control>}{Enter}{/Control}");
    await waitFor(() =>
      expect(root.querySelector(".problem")?.textContent).toContain("continue a copy of it"),
    );
    expect(page.started.map((s) => [s.resume, s.fork])).toEqual([
      ["4e5f9a8b-7c6d-4c3d-8e2f-c2a1f0e91b3d", true],
    ]);
    await waitFor(() => expect(within(page).activeElement?.tagName).toBe("TEXTAREA"));
  },
};

/** `/resume` sent as the first prompt lists the sessions too, and starts nothing. */
export const ResumingByCommand: Story = {
  render: (_, { globals }) => inFolder(theme(globals)),
  play: async ({ canvasElement }) => {
    const { page, root } = await drawn(canvasElement);
    await send(page, "/resume ");
    await picker(root);
    expect(page.started).toEqual([]);
    expect(page.chat.draft).toBe("");
    await userEvent.keyboard("mermaid{Enter}");
    expect(page.shown).toEqual([["claude-work", "7d90c3ab-5e2f-4a41-8d2a-0b6f3c1e4c57"]]);
  },
};

/** Opened for a session the command line named, the picker offers it first. */
export const OpenedForASession: Story = {
  render: (_, { globals }) =>
    inFolder(theme(globals), { cwd: HERE, resume: "c2a1f0e9-1b3d-4e5f-9a8b-7c6d5e4f3a2b" }),
  play: async ({ canvasElement }) => {
    const { root } = await drawn(canvasElement);
    const list = await picker(root);
    expect(text(list, ".row .title")[0]).toBe("Untitled");
  },
};

/** The agent has no sessions in the folder, or could not list them: the picker says so. */
export const NoSessionsToResume: Story = {
  render: (_, { globals }) =>
    screen(theme(globals), async (agent) => {
      if (agent === "pi-gpt") {
        throw { code: -32000, message: "Authentication required", data: "no provider signed in" };
      }
      return [];
    }),
  play: async ({ canvasElement }) => {
    const { page, root } = await drawn(canvasElement);
    await userEvent.keyboard("{Control>}r{/Control}");
    let list = await picker(root);
    expect(list.querySelector(".empty")?.textContent?.trim()).toBe(
      "No sessions in this folder yet",
    );
    await userEvent.keyboard("{Escape}");
    await userEvent.selectOptions(root.querySelector("#agent") as HTMLSelectElement, "pi-gpt");
    page.openPicker();
    list = await picker(root);
    await waitFor(() =>
      expect(list.querySelector(".failed")?.textContent).toContain("no provider signed in"),
    );
  },
};

/** A prompt the host refused stays under the form, with why and a way forward, to be sent again. */
export const Refused: Story = {
  render: (_, { globals }) => inFolder(theme(globals)),
  play: async ({ canvasElement }) => {
    const { page } = await drawn(canvasElement);
    const { startSession } = page;
    page.startSession = async () => {
      throw {
        code: -32602,
        message: "Invalid params",
        data: "Codex has no thread t1: thread t1 already has an active writer",
      };
    };
    await send(page, "Go on");
    const failed = () => within(page).querySelector(".queued-msg.failed");
    await waitFor(() => expect(failed()?.textContent).toContain("continue a copy of it"));
    page.startSession = startSession;
    expect(page.started).toEqual([]);
  },
};

/** What the window was opened for did not start: the screen says why. */
export const Failed: Story = {
  render: (_, { globals }) => {
    const page = inFolder(theme(globals));
    page.problem = "/Users/me/work/gone is no folder";
    return page;
  },
  play: async ({ canvasElement }) => {
    const { page, root } = await drawn(canvasElement);
    expect(root.querySelector(".problem")?.textContent).toBe("/Users/me/work/gone is no folder");
    const problem = {
      code: -32602,
      message: "Invalid params",
      data: "Codex has no thread t1: thread t1 already has an active writer",
    };
    page.problem = problem;
    await page.updateComplete;
    expect(root.querySelector(".problem")?.textContent).toContain("continue a copy of it");
    const details = root.querySelector(".error-details") as HTMLDetailsElement;
    await userEvent.click(details.querySelector("summary") as HTMLElement);
    expect(JSON.parse(details.querySelector("pre")?.textContent ?? "")).toEqual(problem);
    page.problem = "/Users/me/work/gone is no folder";
    await page.updateComplete;
  },
};

/** Nothing set up and no agent found: the screen says where to set one up. */
export const NoAgent: Story = {
  render: (_, { globals }) => {
    const page = screen(theme(globals));
    page.agents = [];
    return page;
  },
  play: async ({ canvasElement }) => {
    const { page, root } = await drawn(canvasElement);
    expect(root.querySelector(".no-agent")?.textContent).toContain("set one up in Settings");
    await send(page, "Hello");
    await waitFor(() =>
      expect(within(page).querySelector(".queued-msg.failed")?.textContent).toContain(
        "Choose an agent",
      ),
    );
    expect(page.started).toEqual([]);
  },
};

/** In a narrow window the card and the composer still fit. */
export const NarrowWindow: Story = {
  render: (_, { globals }) => {
    const page = inFolder(theme(globals));
    page.style.width = "420px";
    return page;
  },
  play: async ({ canvasElement }) => {
    const { page, root } = await drawn(canvasElement);
    const card = root.querySelector(".card")?.getBoundingClientRect();
    const composer = within(page).querySelector(".composer")?.getBoundingClientRect();
    expect(card?.right).toBeLessThanOrEqual(420);
    expect(composer?.right).toBeLessThanOrEqual(420);
  },
};
