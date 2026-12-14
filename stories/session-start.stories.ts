import "@adroit-app/session-start";
import type {
  AdroitSessionStart,
  SessionChoice,
  SessionList,
  StartAgent,
  StartChoice,
} from "@adroit-app/session-start";
import type { Meta, StoryObj } from "@storybook/web-components-vite";
import { expect, userEvent, waitFor } from "storybook/test";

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
  page.style.height = "100vh";
  page.addEventListener("start", (e) => page.started.push((e as CustomEvent<StartChoice>).detail));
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

/**
 * As a window opens without a folder: the session starts in the scratch
 * folder, and sending the first prompt starts it.
 */
export const Scratch: Story = {
  render: (_, { globals }) => screen(theme(globals)),
  play: async ({ canvasElement }) => {
    const { page, root } = await drawn(canvasElement);
    expect(root.querySelector("h1")?.textContent).toBe("New session");
    expect(root.querySelector(".path")?.textContent).toBe("~/.local/share/adroit-chat/scratch");
    expect((root.querySelector("#folder") as HTMLInputElement).value).toBe("Scratch");
    expect((root.querySelector("#agent") as HTMLSelectElement).value).toBe("claude-work");
    expect(root.activeElement?.id).toBe("prompt");
    await userEvent.keyboard("Sketch a parser for TOML");
    expect(root.querySelector(".target")?.textContent).toContain("Claude (work) · Scratch");
    await userEvent.keyboard("{Control>}{Enter}{/Control}");
    expect(page.started).toEqual([
      {
        agent: "claude-work",
        cwd: null,
        prompt: "Sketch a parser for TOML",
        resume: null,
        fork: false,
        images: [],
      },
    ]);
    page.started = [];
    (root.querySelector("#prompt") as HTMLTextAreaElement).value = "";
    (root.querySelector("#prompt") as HTMLTextAreaElement).dispatchEvent(new Event("input"));
    await page.updateComplete;
    (root.querySelector("#prompt") as HTMLTextAreaElement).focus();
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
    await userEvent.click(root.querySelector("#prompt") as HTMLElement);
    await userEvent.keyboard("Tidy the archive");
    await userEvent.click(root.querySelector(".send") as HTMLElement);
    expect(page.started).toEqual([
      {
        agent: "claude-work",
        cwd: "~/work/archive/2026/",
        prompt: "Tidy the archive",
        resume: null,
        fork: false,
        images: [],
      },
    ]);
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
    expect(root.querySelector(".target")?.textContent).toContain("Codex · adroit-chat");
    await userEvent.click(root.querySelector(".send") as HTMLElement);
    expect(page.started).toEqual([
      { agent: "codex", cwd: HERE, prompt: null, resume: null, fork: false, images: [] },
    ]);
    // A path typed and not chosen is taken as the field is left, or as the prompt is sent from it.
    const field = root.querySelector("#folder") as HTMLInputElement;
    await userEvent.click(field);
    await userEvent.keyboard("/srv/site");
    await userEvent.click(root.querySelector("#prompt") as HTMLElement);
    expect(root.querySelector(".path")?.textContent).toBe("/srv/site");
    await retype(field, "/srv/docs");
    await userEvent.keyboard("{Control>}{Enter}{/Control}");
    expect(page.started.at(-1)?.cwd).toBe("/srv/docs");
    expect(root.querySelector(".path")?.textContent).toBe("/srv/docs");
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
 * Images pasted in the prompt, dropped on the screen or chosen with the
 * attach button go with the first prompt; one can be taken off again, and a
 * file that is no image is refused.
 */
export const AttachingImages: Story = {
  render: (_, { globals }) => inFolder(theme(globals)),
  play: async ({ canvasElement }) => {
    const { page, root } = await drawn(canvasElement);
    const chosen = await pngFile("chosen.png", "#3a7");
    page.pickImages = async () => [chosen];
    const prompt = root.querySelector("#prompt") as HTMLTextAreaElement;
    prompt.dispatchEvent(
      new ClipboardEvent("paste", {
        clipboardData: transfer([await pngFile("pasted.png", "#c53")]),
        bubbles: true,
        composed: true,
        cancelable: true,
      }),
    );
    await waitFor(() => expect(text(root, ".image .name")).toEqual(["pasted.png"]));
    root.querySelector(".screen")?.dispatchEvent(
      new DragEvent("drop", {
        dataTransfer: transfer([
          new File(["notes"], "notes.txt", { type: "text/plain" }),
          await pngFile("dropped.png", "#36c"),
        ]),
        bubbles: true,
        composed: true,
        cancelable: true,
      }),
    );
    await waitFor(() => expect(text(root, ".image .name")).toEqual(["pasted.png", "dropped.png"]));
    expect(text(root, ".refused")).toEqual([
      "notes.txt is not an image the agent can take: PNG, JPEG, GIF or WebP",
    ]);
    await userEvent.click(root.querySelector(".attach") as HTMLElement);
    await waitFor(() =>
      expect(text(root, ".image .name")).toEqual(["pasted.png", "dropped.png", "chosen.png"]),
    );
    await userEvent.click(root.querySelector('[aria-label="Remove dropped.png"]') as HTMLElement);
    expect(text(root, ".image .name")).toEqual(["pasted.png", "chosen.png"]);
    await userEvent.click(prompt);
    await userEvent.keyboard("What is wrong in these?");
    await userEvent.keyboard("{Control>}{Enter}{/Control}");
    const started = page.started.at(-1);
    expect(started?.prompt).toBe("What is wrong in these?");
    expect(started?.images.map((image) => image.mimeType)).toEqual(["image/png", "image/png"]);
    expect(started?.images[1]?.data).toBe(
      btoa(String.fromCharCode(...new Uint8Array(await chosen.arrayBuffer()))),
    );
    // Sent while an image is still being read, the prompt waits for it.
    page.started = [];
    void page.attach([await pngFile("late.png", "#999")]);
    page.submit();
    await waitFor(() => expect(page.started).toHaveLength(1));
    expect(page.started[0]?.images).toHaveLength(3);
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
    const blur = () => (root.activeElement as HTMLElement | null)?.blur();
    blur();
    await userEvent.keyboard("{Control>}o{/Control}");
    await waitFor(() => expect(chosen).toEqual([HERE]));
    blur();
    await userEvent.keyboard("{Control>}r{/Control}");
    await picker(root);
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(root.querySelector("adroit-session-picker")).toBeNull());
    blur();
    await userEvent.keyboard("{Control>}{Enter}{/Control}");
    expect(page.started).toEqual([
      { agent: "claude-work", cwd: HERE, prompt: null, resume: null, fork: false, images: [] },
    ]);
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
    await userEvent.keyboard("{Control>}r{/Control}");
    let list = await picker(root);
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
        images: [],
      },
    ]);
    expect(root.querySelector("adroit-session-picker")).toBeNull();
    agent.value = "claude-work";
    agent.dispatchEvent(new Event("change"));
    page.started = [];
    await userEvent.click(root.querySelector(".link") as HTMLElement);
    list = await picker(root);
    await userEvent.keyboard("{Control>}{Enter}{/Control}");
    expect(page.started.map((s) => [s.resume, s.fork])).toEqual([
      ["4e5f9a8b-7c6d-4c3d-8e2f-c2a1f0e91b3d", true],
    ]);
    await userEvent.click(root.querySelector(".link") as HTMLElement);
    list = await picker(root);
    await userEvent.keyboard("mermaid{Enter}");
    expect(page.shown).toEqual([["claude-work", "7d90c3ab-5e2f-4a41-8d2a-0b6f3c1e4c57"]]);
    await userEvent.keyboard("{Escape}");
    expect(root.querySelector("adroit-session-picker")).toBeNull();
    await userEvent.keyboard("{Control>}r{/Control}");
    await picker(root);
    // `/resume` sent as the first prompt lists the sessions too, and starts nothing.
    await userEvent.keyboard("{Escape}");
    page.started = [];
    const prompt = root.querySelector("#prompt") as HTMLTextAreaElement;
    await userEvent.click(prompt);
    await userEvent.keyboard("/resume");
    await userEvent.keyboard("{Control>}{Enter}{/Control}");
    await picker(root);
    expect(page.started).toEqual([]);
    expect(prompt.value).toBe("");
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

/** The host could not start the session: the screen says why and can be sent again. */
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
    await userEvent.click(root.querySelector(".send") as HTMLElement);
    await waitFor(() =>
      expect(root.querySelector(".problem")?.textContent).toBe("Choose an agent"),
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
    const { root } = await drawn(canvasElement);
    const card = root.querySelector(".card")?.getBoundingClientRect();
    const composer = root.querySelector(".composer")?.getBoundingClientRect();
    expect(card?.right).toBeLessThanOrEqual(420);
    expect(composer?.right).toBeLessThanOrEqual(420);
  },
};
