import "@adroit-app/session-start";
import type {
  AdroitSessionStart,
  FolderChoice,
  SessionChoice,
  StartAgent,
  StartChoice,
} from "@adroit-app/session-start";
import type { Meta, StoryObj } from "@storybook/web-components-vite";
import { expect, userEvent, waitFor } from "storybook/test";

const meta: Meta = { title: "Session start" };
export default meta;

type Story = StoryObj;

/** The agents the adroit-chat window starts. */
const AGENTS: StartAgent[] = [
  {
    id: "claude",
    label: "Claude Code",
    description: "Your own Claude Code, signed in as it is",
    resume: "Session to continue",
  },
  {
    id: "codex",
    label: "Codex",
    description: "Your own Codex, with your configuration",
    resume: "Thread to continue",
  },
  {
    id: "gemini",
    label: "Gemini CLI",
    description: "Your own Gemini CLI, signed in here if it is not",
    resume: "Session to continue",
  },
  {
    id: "opencode",
    label: "OpenCode",
    description: "Your own OpenCode, with your configuration",
    resume: "Session to continue",
  },
  {
    id: "goose",
    label: "Goose",
    description: "Your own Goose, with the provider it is set up with",
    resume: "Session to continue",
  },
  {
    id: "qwen",
    label: "Qwen Code",
    description: "Your own Qwen Code, signed in as it is",
    resume: "Session to continue",
  },
  {
    id: "pi",
    label: "Pi",
    description: "Your own Pi, signed in to its providers",
    resume: "Session to continue",
  },
  {
    id: "acp",
    label: "Another ACP agent",
    description: "Any program that speaks ACP",
    command: true,
  },
];

const theme = (globals: Record<string, unknown>) => (globals.theme === "light" ? "light" : "dark");

function form(t: "light" | "dark", started: StartChoice[]): AdroitSessionStart {
  const page = document.createElement("adroit-session-start");
  page.theme = t;
  page.agents = AGENTS;
  page.defaults = { agent: "claude", cwd: "/Users/me/work/adroit-chat" };
  page.pickFolder = async () => "/Users/me/work/acp-adapter";
  page.style.height = "100vh";
  page.addEventListener("start", (e) => started.push((e as CustomEvent<StartChoice>).detail));
  return page;
}

/** As a window opens without a session: the agent, the folder, a session to continue. */
export const Form: Story = {
  render: (_, { globals }) => form(theme(globals), []),
};

/** Choosing an agent that is a command asks for it; Start says what is missing, then starts. */
export const Choosing: Story = {
  render: (_, { globals }) => {
    const started: StartChoice[] = [];
    const page = form(theme(globals), started);
    Object.assign(page, { started });
    return page;
  },
  play: async ({ canvasElement }) => {
    const page = canvasElement.querySelector("adroit-session-start") as AdroitSessionStart & {
      started: StartChoice[];
    };
    await page.updateComplete;
    const root = page.shadowRoot as ShadowRoot;
    const agents = [...root.querySelectorAll<HTMLButtonElement>(".agent")];
    expect(agents.map((a) => a.getAttribute("aria-checked"))).toEqual([
      "true",
      ...agents.slice(1).map(() => "false"),
    ]);
    await userEvent.click(root.querySelector(".choose") as HTMLElement);
    await waitFor(() =>
      expect((root.querySelector("input[name=cwd]") as HTMLInputElement).value).toBe(
        "/Users/me/work/acp-adapter",
      ),
    );
    await userEvent.click(agents.at(-1) as HTMLElement);
    await userEvent.click(root.querySelector(".start") as HTMLElement);
    await waitFor(() =>
      expect(root.querySelector(".problem")?.textContent).toBe(
        "Write the command that starts the agent",
      ),
    );
    expect(page.started).toEqual([]);
    await userEvent.type(root.querySelector("input[name=command]") as HTMLElement, "gemini --acp");
    await userEvent.keyboard("{Enter}");
    expect(page.started).toEqual([
      {
        agent: "acp",
        cwd: "/Users/me/work/acp-adapter",
        resume: null,
        command: "gemini --acp",
        fork: false,
      },
    ]);
  },
};

/** The host could not start the session: the form says why and can be sent again. */
export const Failed: Story = {
  render: (_, { globals }) => {
    const page = form(theme(globals), []);
    page.problem = "/Users/me/work/gone is no folder";
    return page;
  },
};

const HOUR = 3_600_000;

/** What Claude Code has in the folder, as the host lists it. */
function past(hoursAgo: number): string {
  return new Date(Date.now() - hoursAgo * HOUR).toISOString();
}

const SESSIONS: SessionChoice[] = [
  { id: "0b6f3c1e-8d2a-4c57-9a41-5e2f7d90c3ab", title: "Release prep", updatedAt: past(0.2) },
  { id: "7d90c3ab-5e2f-4a41-8d2a-0b6f3c1e4c57", title: null, updatedAt: past(5) },
  {
    id: "c2a1f0e9-1b3d-4e5f-9a8b-7c6d5e4f3a2b",
    title: "Fix the flaky reconnect test in chat-core",
    updatedAt: past(30),
  },
  {
    id: "9f8e7d6c-5b4a-4c3d-8e2f-1a0b9c8d7e6f",
    title: "Review the parser",
    updatedAt: past(24 * 9),
  },
];

function continuing(t: "light" | "dark", started: StartChoice[]): AdroitSessionStart {
  const page = form(t, started);
  page.listSessions = async (agent, cwd) =>
    agent === "claude" && cwd === "/Users/me/work/adroit-chat" ? SESSIONS : [];
  return page;
}

/** The sessions the agent has in the folder are offered under the session to continue. */
export const Suggestions: Story = {
  render: (_, { globals }) => continuing(theme(globals), []),
  play: async ({ canvasElement }) => {
    const page = canvasElement.querySelector("adroit-session-start") as AdroitSessionStart;
    await page.updateComplete;
    const root = page.shadowRoot as ShadowRoot;
    // The listing is asked for once the folder rests, before the field is touched.
    await new Promise((settled) => setTimeout(settled, 400));
    await userEvent.click(root.querySelector("input[name=resume]") as HTMLElement);
    await waitFor(() => expect(root.querySelectorAll(".session")).toHaveLength(4));
  },
};

/** Typing narrows the sessions; the keyboard picks one, whose id is then sent. */
export const ContinuingASession: Story = {
  render: (_, { globals }) => {
    const started: StartChoice[] = [];
    const page = continuing(theme(globals), started);
    Object.assign(page, { started });
    return page;
  },
  play: async ({ canvasElement }) => {
    const page = canvasElement.querySelector("adroit-session-start") as AdroitSessionStart & {
      started: StartChoice[];
    };
    await page.updateComplete;
    const root = page.shadowRoot as ShadowRoot;
    const field = root.querySelector("input[name=resume]") as HTMLInputElement;
    const titles = () => [...root.querySelectorAll(".session .title")].map((t) => t.textContent);
    await new Promise((settled) => setTimeout(settled, 400));
    await userEvent.click(field);
    await waitFor(() =>
      expect(titles()).toEqual([
        "Release prep",
        "Untitled",
        "Fix the flaky reconnect test in chat-core",
        "Review the parser",
      ]),
    );
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(root.querySelector("#sessions")).toBeNull());
    await userEvent.type(field, "the");
    await waitFor(() =>
      expect(titles()).toEqual(["Fix the flaky reconnect test in chat-core", "Review the parser"]),
    );
    await userEvent.keyboard("{ArrowDown}{ArrowDown}{Enter}");
    expect(field.value).toBe("9f8e7d6c-5b4a-4c3d-8e2f-1a0b9c8d7e6f");
    await waitFor(() => expect(root.querySelector("#sessions")).toBeNull());
    expect(page.started).toEqual([]);
    await userEvent.keyboard("{Enter}");
    expect(page.started).toEqual([
      {
        agent: "claude",
        cwd: "/Users/me/work/adroit-chat",
        resume: "9f8e7d6c-5b4a-4c3d-8e2f-1a0b9c8d7e6f",
        command: null,
        fork: false,
      },
    ]);
  },
};

const RECENT: FolderChoice[] = [
  { path: "/Users/me/work/adroit-chat", agent: "claude", usedAt: past(0.5) },
  { path: "/Users/me/work/acp-adapter", agent: "codex", usedAt: past(26) },
];

/** The folders inside each folder, as the host completes a typed path. */
const TREE: Record<string, string[]> = {
  "~/": ["notes", "work"],
  "~/work/": ["acp-adapter", "adroit-chat", "archive"],
  "~/work/archive/": ["2025", "2026"],
};

function folders(t: "light" | "dark", started: StartChoice[]): AdroitSessionStart {
  const page = form(t, started);
  page.home = "/Users/me";
  page.recentFolders = RECENT;
  page.listFolders = async (agent) =>
    agent === "claude" ? [{ path: "/Users/me/notes", usedAt: past(24 * 12) }] : [];
  page.completeFolder = async (typed) => {
    const cut = typed.lastIndexOf("/") + 1;
    const [parent, segment] = [typed.slice(0, cut), typed.slice(cut).toLowerCase()];
    return (TREE[parent] ?? [])
      .filter((name) => name.toLowerCase().startsWith(segment))
      .map((name) => `${parent}${name}/`);
  };
  return page;
}

/** The folder field offers the recent folders and those the agent has sessions in. */
export const RecentFolders: Story = {
  render: (_, { globals }) => folders(theme(globals), []),
  play: async ({ canvasElement }) => {
    const page = canvasElement.querySelector("adroit-session-start") as AdroitSessionStart;
    await page.updateComplete;
    const root = page.shadowRoot as ShadowRoot;
    await new Promise((settled) => setTimeout(settled, 400));
    await userEvent.click(root.querySelector("input[name=cwd]") as HTMLElement);
    await waitFor(() =>
      expect([...root.querySelectorAll(".folder .path")].map((p) => p.textContent)).toEqual([
        "~/work/adroit-chat",
        "~/work/acp-adapter",
        "~/notes",
      ]),
    );
  },
};

/** Typing narrows the folders and completes the path one folder at a time from the keyboard. */
export const CompletingAFolder: Story = {
  render: (_, { globals }) => {
    const started: StartChoice[] = [];
    const page = folders(theme(globals), started);
    Object.assign(page, { started });
    return page;
  },
  play: async ({ canvasElement }) => {
    const page = canvasElement.querySelector("adroit-session-start") as AdroitSessionStart & {
      started: StartChoice[];
    };
    await page.updateComplete;
    const root = page.shadowRoot as ShadowRoot;
    const field = root.querySelector("input[name=cwd]") as HTMLInputElement;
    const paths = () => [...root.querySelectorAll(".folder .path")].map((p) => p.textContent);
    await userEvent.tripleClick(field);
    await userEvent.keyboard("~/work/a");
    await waitFor(() =>
      expect(paths()).toEqual(["~/work/adroit-chat", "~/work/acp-adapter", "~/work/archive/"]),
    );
    await userEvent.keyboard("{ArrowUp}{Enter}");
    expect(field.value).toBe("~/work/archive/");
    await waitFor(() => expect(paths()).toEqual(["~/work/archive/2025/", "~/work/archive/2026/"]));
    await userEvent.keyboard("{ArrowDown}{ArrowDown}{Enter}");
    expect(field.value).toBe("~/work/archive/2026/");
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(root.querySelector(".suggestions")).toBeNull());
    await userEvent.keyboard("{Enter}");
    expect(page.started).toEqual([
      { agent: "claude", cwd: "~/work/archive/2026/", resume: null, command: null, fork: false },
    ]);
  },
};

/** A session another window holds is marked; picking it brings that window forward. */
export const OpenInAnotherWindow: Story = {
  render: (_, { globals }) => {
    const shown: StartChoice[] = [];
    const page = form(theme(globals), []);
    page.listSessions = async () => SESSIONS.map((s, i) => (i === 1 ? { ...s, open: true } : s));
    page.showSession = (choice) => shown.push(choice);
    Object.assign(page, { shown });
    return page;
  },
  play: async ({ canvasElement }) => {
    const page = canvasElement.querySelector("adroit-session-start") as AdroitSessionStart & {
      shown: StartChoice[];
    };
    await page.updateComplete;
    const root = page.shadowRoot as ShadowRoot;
    const field = root.querySelector("input[name=resume]") as HTMLInputElement;
    await new Promise((settled) => setTimeout(settled, 400));
    await userEvent.click(field);
    await waitFor(() =>
      expect([...root.querySelectorAll(".session .open")].map((o) => o.textContent)).toEqual([
        "Open in another window",
      ]),
    );
    await userEvent.keyboard("{ArrowDown}{ArrowDown}{Enter}");
    expect(page.shown).toEqual([
      {
        agent: "claude",
        cwd: "/Users/me/work/adroit-chat",
        resume: "7d90c3ab-5e2f-4a41-8d2a-0b6f3c1e4c57",
        command: null,
        fork: false,
      },
    ]);
    expect(field.value).toBe("");
    await waitFor(() => expect(root.querySelector("#sessions")).toBeNull());
  },
};

const MINUTE = 60_000;

/**
 * The sessions as the host lists them, the first changed moments ago in a
 * terminal: by the clock the story runs under, which a screenshot fixes.
 */
const stillRunningSessions = (): SessionChoice[] => [
  {
    id: "4e5f9a8b-7c6d-4c3d-8e2f-c2a1f0e91b3d",
    title: "Port the parser to the new grammar",
    updatedAt: new Date(Date.now() - 2 * MINUTE).toISOString(),
    live: true,
  },
  ...SESSIONS,
];

function stillRunning(
  t: "light" | "dark",
  started: StartChoice[],
  forks: boolean,
): AdroitSessionStart {
  const page = form(t, started);
  page.defaults = {
    agent: "claude",
    cwd: "/Users/me/work/adroit-chat",
    resume: "4e5f9a8b-7c6d-4c3d-8e2f-c2a1f0e91b3d",
  };
  const sessions = stillRunningSessions();
  page.listSessions = async () => ({ sessions, forks });
  Object.assign(page, { started });
  return page;
}

/**
 * A session that changed moments ago may still run in a terminal: the form
 * warns, and continues a copy of it unless the user says it has stopped.
 */
export const StillRunningElsewhere: Story = {
  render: (_, { globals }) => stillRunning(theme(globals), [], true),
  play: async ({ canvasElement }) => {
    const page = canvasElement.querySelector("adroit-session-start") as AdroitSessionStart & {
      started: StartChoice[];
    };
    await page.updateComplete;
    const root = page.shadowRoot as ShadowRoot;
    await waitFor(() => expect(root.querySelector(".takeover")).not.toBeNull());
    expect(root.querySelector(".takeover .note")?.textContent).toContain("2 minutes ago");
    const ways = [...root.querySelectorAll<HTMLInputElement>("input[name=takeover]")];
    expect(ways.map((w) => [w.value, w.checked])).toEqual([
      ["fork", true],
      ["resume", false],
    ]);
    const choice = {
      agent: "claude",
      cwd: "/Users/me/work/adroit-chat",
      resume: "4e5f9a8b-7c6d-4c3d-8e2f-c2a1f0e91b3d",
      command: null,
    };
    await userEvent.click(root.querySelector(".start") as HTMLElement);
    expect(page.started).toEqual([{ ...choice, fork: true }]);
    // Native radios, so the keyboard moves between them as in any form.
    await userEvent.click(ways[1] as HTMLElement);
    await waitFor(() => expect((ways[1] as HTMLInputElement).checked).toBe(true));
    await userEvent.click(root.querySelector(".start") as HTMLElement);
    expect(page.started).toEqual([
      { ...choice, fork: true },
      { ...choice, fork: false },
    ]);
  },
};

/** An agent that cannot fork: the form only warns, and Start continues the session itself. */
export const StillRunningWithoutFork: Story = {
  render: (_, { globals }) => stillRunning(theme(globals), [], false),
  play: async ({ canvasElement }) => {
    const page = canvasElement.querySelector("adroit-session-start") as AdroitSessionStart & {
      started: StartChoice[];
    };
    await page.updateComplete;
    const root = page.shadowRoot as ShadowRoot;
    await waitFor(() => expect(root.querySelector(".takeover")).not.toBeNull());
    expect(root.querySelectorAll("input[name=takeover]")).toHaveLength(0);
    await userEvent.click(root.querySelector(".start") as HTMLElement);
    expect(page.started).toEqual([
      {
        agent: "claude",
        cwd: "/Users/me/work/adroit-chat",
        resume: "4e5f9a8b-7c6d-4c3d-8e2f-c2a1f0e91b3d",
        command: null,
        fork: false,
      },
    ]);
  },
};
