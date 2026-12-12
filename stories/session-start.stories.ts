import "@adroit-app/session-start";
import type {
  AdroitSessionStart,
  FolderGroup,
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

/** The form, with what it sent and what it asked to show, for the play functions. */
type Page = AdroitSessionStart & { started: StartChoice[]; shown: StartChoice[] };

/** The agents a user set up in agents.toml, as the host offers them. */
const AGENTS: StartAgent[] = [
  { id: "claude-work", name: "Claude (work)", kind: "claude", label: "Claude (work)" },
  { id: "claude", kind: "claude", label: "Claude Code" },
  { id: "codex", kind: "codex", label: "Codex" },
  { id: "pi-gpt", name: "Pi with GPT", kind: "pi", label: "Pi with GPT" },
  {
    id: "acp",
    label: "Another ACP agent",
    description: "Any program that speaks ACP",
    command: true,
  },
];

const HERE = "/Users/me/work/adroit-chat";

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
        id: "4e5f9a8b-7c6d-4c3d-8e2f-c2a1f0e91b3d",
        title: "Resolve bare file names in the Chat",
        updatedAt: past(3 * MINUTE),
        live: true,
      },
      {
        id: "0b6f3c1e-8d2a-4c57-9a41-5e2f7d90c3ab",
        title: "Stack the completion work",
        updatedAt: past(2 * HOUR),
      },
    ],
  },
  claude: {
    forks: true,
    sessions: [
      {
        id: "7d90c3ab-5e2f-4a41-8d2a-0b6f3c1e4c57",
        title: "Mermaid flicker while streaming",
        updatedAt: past(26 * HOUR),
        open: true,
      },
    ],
  },
  codex: {
    forks: false,
    sessions: [
      { id: "c2a1f0e9-1b3d-4e5f-9a8b-7c6d5e4f3a2b", title: null, updatedAt: past(5 * HOUR) },
      {
        id: "9f8e7d6c-5b4a-4c3d-8e2f-1a0b9c8d7e6f",
        title: "Review the start form",
        updatedAt: past(72 * HOUR),
      },
    ],
  },
});

/** The folders the settings' sources offer, as the host lists them. */
const SOURCES: FolderGroup[] = [
  {
    source: { kind: "recent" },
    folders: [
      { path: HERE, name: "adroit-chat" },
      { path: "/Users/me/work/acp-adapter", name: "acp-adapter" },
    ],
  },
  { source: { kind: "pinned" }, folders: [{ path: "/Users/me/notebook", name: "notebook" }] },
  {
    source: { kind: "patterns" },
    folders: [
      { path: "/Users/me/ghq/github.com/adroit-app/adroit", name: "adroit" },
      { path: "/Users/me/ghq/github.com/lambdalisue/vital", name: "vital" },
    ],
  },
  {
    source: { kind: "command", name: "projects" },
    folders: [
      { path: "/Users/me/site", name: "Personal site", description: "Astro" },
      { path: "/Users/me/clients/acme", name: "Acme", description: "Client work" },
    ],
  },
  {
    source: { kind: "command", name: "work-repos" },
    folders: [],
    failure: "ssh: connect to host git.example.com port 22: Connection refused",
  },
];

/** The folders inside each folder, as the host completes a typed path. */
const TREE: Record<string, string[]> = {
  "~/": ["notes", "work"],
  "~/work/": ["acp-adapter", "adroit-chat", "archive"],
  "~/work/archive/": ["2025", "2026"],
};

const theme = (globals: Record<string, unknown>) => (globals.theme === "light" ? "light" : "dark");

/**
 * The form as the app's window gives it: the agents, the folders of the
 * sources, the recent folders, and every agent's sessions in the folder.
 */
function form(
  t: "light" | "dark",
  sessions: (agent: string, cwd: string) => Promise<SessionChoice[] | SessionList> = async (
    agent,
    cwd,
  ) => (cwd === HERE ? (listed()[agent] ?? []) : []),
): Page {
  const page = document.createElement("adroit-session-start") as Page;
  page.theme = t;
  page.agents = AGENTS;
  page.defaultAgent = "claude";
  page.home = "/Users/me";
  page.defaults = { cwd: HERE };
  page.recentFolders = [
    { path: HERE, agent: "claude-work", usedAt: past(30 * MINUTE) },
    { path: "/Users/me/work/acp-adapter", agent: "codex", usedAt: past(26 * HOUR) },
  ];
  page.folderSources = async () => SOURCES;
  page.listFolders = async (agent) =>
    agent === "claude-work" ? [{ path: "/Users/me/scratch", usedAt: past(72 * HOUR) }] : [];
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
  page.showSession = (choice) => page.shown.push(choice);
  page.style.height = "100vh";
  page.addEventListener("start", (e) => page.started.push((e as CustomEvent<StartChoice>).detail));
  return page;
}

async function drawn(canvasElement: HTMLElement): Promise<{ page: Page; root: ShadowRoot }> {
  const page = canvasElement.querySelector("adroit-session-start") as Page;
  await page.updateComplete;
  return { page, root: page.shadowRoot as ShadowRoot };
}

const text = (root: ParentNode, selector: string) =>
  [...root.querySelectorAll(selector)].map((e) => e.textContent?.trim().replace(/\s+/g, " "));

/** The sessions shown, each as its title and its agent. */
const rows = (root: ShadowRoot) =>
  [...root.querySelectorAll(".session")].map((r) => [
    r.querySelector(".title")?.textContent,
    r.querySelector(".owner")?.textContent,
  ]);

/** Waits until every agent answered for the folder. */
const listedAll = (root: ShadowRoot) =>
  waitFor(() => expect(root.querySelector(".here")?.getAttribute("aria-busy")).toBe("false"));

/**
 * As a window opens without a session: the folders by source on the left,
 * and the chosen folder's sessions of every agent, newest first.
 */
export const Form: Story = {
  render: (_, { globals }) => form(theme(globals)),
  play: async ({ canvasElement }) => {
    const { root } = await drawn(canvasElement);
    await listedAll(root);
    expect(rows(root)).toEqual([
      ["Resolve bare file names in the Chat", "Claude (work)"],
      ["Stack the completion work", "Claude (work)"],
      ["Untitled", "Codex"],
      ["Mermaid flicker while streaming", "Claude Code"],
      ["Review the start form", "Codex"],
    ]);
    expect(root.querySelector("h1")?.textContent).toBe("adroit-chat");
    expect(root.querySelector("header .path")?.textContent).toBe(HERE);
    expect(text(root, ".folder.active .count")).toEqual(["5"]);
  },
};

/**
 * The folder list holds a group per source, a failed command saying why,
 * and last the folders the agent chosen for a new session has sessions in.
 */
export const FolderSources: Story = {
  render: (_, { globals }) => form(theme(globals)),
  play: async ({ canvasElement }) => {
    const { root } = await drawn(canvasElement);
    await waitFor(() =>
      expect(text(root, ".group .heading")).toEqual([
        "Recent",
        "Pinned",
        "Patterns",
        "projects",
        "work-repos",
        "Sessions of Claude (work)",
      ]),
    );
    expect(root.querySelector(".group.failed .line")?.textContent).toContain("Connection refused");
    expect(root.querySelector(".group.failed")?.getAttribute("aria-label")).toContain(
      "work-repos: failed",
    );
    expect(
      [...root.querySelectorAll(".group.recent .folder")].map((f) => [
        f.querySelector(".name")?.textContent,
        f.querySelector(".parent")?.textContent,
        f.querySelector(".by")?.textContent,
      ]),
    ).toEqual([
      ["adroit-chat", "~/work", "Claude (work)"],
      ["acp-adapter", "~/work", "Codex"],
    ]);
    expect(
      [...root.querySelectorAll(".group.command .folder")].map((f) => [
        f.querySelector(".name")?.textContent,
        f.querySelector(".parent")?.textContent,
      ]),
    ).toEqual([
      ["Personal site", "~/site"],
      ["Acme", "~/clients/acme"],
    ]);
    await listedAll(root);
  },
};

/**
 * The agents are chips that choose who a new session runs, each with how
 * many sessions it has here; choosing one leaves the sessions as they are.
 */
export const ChoosingAnAgent: Story = {
  render: (_, { globals }) => form(theme(globals)),
  play: async ({ canvasElement }) => {
    const { page, root } = await drawn(canvasElement);
    await listedAll(root);
    const chips = () =>
      [...root.querySelectorAll(".agent")].map((a) => [
        a.querySelector(".name")?.textContent,
        a.querySelector(".count")?.textContent ?? null,
        a.getAttribute("aria-checked"),
      ]);
    // The agent the last session here started with is chosen.
    expect(chips()).toEqual([
      ["Claude (work)", "2", "true"],
      ["Claude Code", "1", "false"],
      ["Codex", "2", "false"],
      ["Pi with GPT", null, "false"],
      ["Another ACP agent", null, "false"],
    ]);
    expect(root.querySelector(".defaults")?.textContent).toBe("Claude Code");
    (root.querySelector(".agent.chosen") as HTMLElement).focus();
    await userEvent.keyboard("{ArrowRight}{ArrowRight}");
    expect(chips().map(([name, , checked]) => [name, checked])).toContainEqual(["Codex", "true"]);
    expect(rows(root)).toHaveLength(5);
    await userEvent.click(root.querySelector(".start") as HTMLElement);
    expect(page.started).toEqual([
      { agent: "codex", cwd: HERE, resume: null, command: null, fork: false },
    ]);
  },
};

/** An agent that is a command asks for it; New session without one says what is missing. */
export const ACommandAgent: Story = {
  render: (_, { globals }) => form(theme(globals)),
  play: async ({ canvasElement }) => {
    const { page, root } = await drawn(canvasElement);
    await userEvent.click(root.querySelector("#agent-4") as HTMLElement);
    await userEvent.click(root.querySelector(".start") as HTMLElement);
    await waitFor(() =>
      expect(root.querySelector(".problem")?.textContent).toBe(
        "Write the command that starts the agent",
      ),
    );
    expect(page.started).toEqual([]);
    await listedAll(root);
  },
};

/** The command written, the session starts with it. */
export const ACommandAgentStarted: Story = {
  name: "A command agent, started",
  render: (_, { globals }) => form(theme(globals)),
  play: async ({ canvasElement }) => {
    const { page, root } = await drawn(canvasElement);
    await userEvent.click(root.querySelector("#agent-4") as HTMLElement);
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
      { agent: "acp", cwd: HERE, resume: null, command: "gemini --acp", fork: false },
    ]);
    await listedAll(root);
    expect(rows(root)).toHaveLength(5);
  },
};

/**
 * A session that changed moments ago may still run in a terminal: its row
 * warns, and offers a copy of it before the session itself. A session
 * another window holds brings that window forward.
 */
export const ContinuingASession: Story = {
  render: (_, { globals }) => form(theme(globals)),
  play: async ({ canvasElement }) => {
    const { page, root } = await drawn(canvasElement);
    await listedAll(root);
    const [live, , untitled, open] = [...root.querySelectorAll<HTMLElement>(".session")];
    expect(live?.querySelector(".warning")?.textContent).toContain("3 minutes ago");
    expect(text(live as HTMLElement, ".act")).toEqual(["Fork and continue", "Continue"]);
    expect(text(untitled as HTMLElement, ".act")).toEqual(["Continue"]);
    expect(text(open as HTMLElement, ".act")).toEqual(["Show window"]);
    await userEvent.click(live?.querySelector(".act.fork") as HTMLElement);
    await userEvent.click(untitled?.querySelector(".act.continue") as HTMLElement);
    await userEvent.click(open?.querySelector(".act.show") as HTMLElement);
    expect(page.started).toEqual([
      {
        agent: "claude-work",
        cwd: HERE,
        resume: "4e5f9a8b-7c6d-4c3d-8e2f-c2a1f0e91b3d",
        command: null,
        fork: true,
      },
      {
        agent: "codex",
        cwd: HERE,
        resume: "c2a1f0e9-1b3d-4e5f-9a8b-7c6d5e4f3a2b",
        command: null,
        fork: false,
      },
    ]);
    expect(page.shown).toEqual([
      {
        agent: "claude",
        cwd: HERE,
        resume: "7d90c3ab-5e2f-4a41-8d2a-0b6f3c1e4c57",
        command: null,
        fork: false,
      },
    ]);
  },
};

/** Opened for a session, as `--resume` with one that may still run: its row is marked. */
export const OpenedForASession: Story = {
  render: (_, { globals }) => {
    const page = form(theme(globals));
    page.defaults = {
      agent: "claude-work",
      cwd: HERE,
      resume: "4e5f9a8b-7c6d-4c3d-8e2f-c2a1f0e91b3d",
    };
    return page;
  },
  play: async ({ canvasElement }) => {
    const { root } = await drawn(canvasElement);
    await listedAll(root);
    expect(text(root, ".session.named .title")).toEqual(["Resolve bare file names in the Chat"]);
    // Its bar is a shape of its own, kept clear of the rounded corners of the list that clips it.
    const row = root.querySelector(".session.named") as HTMLElement;
    expect(getComputedStyle(row).boxShadow).toBe("none");
    const bar = getComputedStyle(row, "::before");
    const radius = parseFloat(
      getComputedStyle(row.closest(".rows") as Element).borderTopLeftRadius,
    );
    expect(bar.position).toBe("absolute");
    expect(parseFloat(bar.top)).toBeGreaterThanOrEqual(radius);
    expect(parseFloat(bar.bottom)).toBeGreaterThanOrEqual(radius);
  },
};

/** No agent has a session in the folder yet. */
export const NoSessions: Story = {
  render: (_, { globals }) => form(theme(globals), async () => []),
  play: async ({ canvasElement }) => {
    const { root } = await drawn(canvasElement);
    await listedAll(root);
    expect(text(root, ".here .empty")).toEqual(["No sessions in this folder yet."]);
    expect(root.querySelectorAll(".agent .count")).toHaveLength(0);
  },
};

/** An agent that cannot list its sessions says why once, and the others' are listed. */
export const ListingRefused: Story = {
  render: (_, { globals }) =>
    form(theme(globals), async (agent, cwd) => {
      if (agent === "pi-gpt") {
        throw {
          code: -32000,
          message: "Authentication required",
          data: "pi: no provider is signed in",
        };
      }
      return cwd === HERE ? (listed()[agent] ?? []) : [];
    }),
  play: async ({ canvasElement }) => {
    const { root } = await drawn(canvasElement);
    await listedAll(root);
    expect(text(root, ".here .failure .line")).toEqual([
      "Pi with GPT: pi: no provider is signed in",
    ]);
    expect(root.querySelector(".here .error-details pre")?.textContent).toContain('"code": -32000');
    // Leave the existing plain failure for the visual comparison.
    const { page } = await drawn(canvasElement);
    page.listSessions = async (agent, cwd) => {
      if (agent === "pi-gpt") throw "pi: no provider is signed in";
      return cwd === HERE ? (listed()[agent] ?? []) : [];
    };
    await page.updateComplete;
    await listedAll(root);
    expect(root.querySelector(".here .error-details")).toBeNull();
    expect(rows(root)).toHaveLength(5);
  },
};

/** The host could not start the session: the form says why and can be sent again. */
export const Failed: Story = {
  render: (_, { globals }) => {
    const page = form(theme(globals));
    page.problem = "/Users/me/work/gone is no folder";
    return page;
  },
  play: async ({ canvasElement }) => {
    const { page, root } = await drawn(canvasElement);
    await listedAll(root);
    expect(root.querySelector(".problem")?.textContent).toBe("/Users/me/work/gone is no folder");
    const problem = {
      code: -32602,
      message: "Invalid params",
      data: { reason: "The session cannot be resumed", threadId: "thread-1" },
    };
    page.problem = problem;
    await page.updateComplete;
    expect(root.querySelector(".problem")?.textContent).toContain(problem.data.reason);
    const details = root.querySelector(".error-details") as HTMLDetailsElement;
    expect(details.open).toBe(false);
    await userEvent.click(details.querySelector("summary") as HTMLElement);
    expect(details.open).toBe(true);
    expect(JSON.parse(details.querySelector("pre")?.textContent ?? "")).toEqual(problem);
    page.problem = {
      code: -32602,
      message: "Invalid params",
      data: "Codex has no thread t1: thread t1 already has an active writer",
    };
    await page.updateComplete;
    expect(root.querySelector(".problem")?.textContent).toContain("choose Fork and continue");
    expect(root.querySelector(".error-details pre")?.textContent).toContain(
      "already has an active writer",
    );
    page.problem = "/Users/me/work/gone is no folder";
    await page.updateComplete;
    (root.querySelector("#filter") as HTMLInputElement).focus();
  },
};

/**
 * Typing filters every group by path and name and chooses the first folder
 * left; the arrow keys move the choice, and Enter starts there.
 */
export const FilteringFolders: Story = {
  render: (_, { globals }) => form(theme(globals)),
  play: async ({ canvasElement }) => {
    const { page, root } = await drawn(canvasElement);
    const filter = root.querySelector("#filter") as HTMLInputElement;
    await waitFor(() => expect(root.querySelectorAll(".group")).not.toHaveLength(0));
    await userEvent.click(filter);
    await userEvent.keyboard("ac");
    await waitFor(() => expect(text(root, ".group .heading")).toEqual(["Recent", "projects"]));
    expect(text(root, ".folder .name")).toEqual(["acp-adapter", "Acme"]);
    expect(root.querySelector("h1")?.textContent).toBe("acp-adapter");
    await userEvent.keyboard("{ArrowDown}");
    expect(filter.getAttribute("aria-activedescendant")).toBe("folder-1");
    expect(root.querySelector("h1")?.textContent).toBe("Acme");
    await userEvent.keyboard("{Enter}");
    expect(page.started).toEqual([
      {
        agent: "claude-work",
        cwd: "/Users/me/clients/acme",
        resume: null,
        command: null,
        fork: false,
      },
    ]);
    await listedAll(root);
  },
};

/** A typed path is the folder itself, and Enter on a folder that completes it goes on into it. */
export const CompletingAFolder: Story = {
  render: (_, { globals }) => form(theme(globals)),
  play: async ({ canvasElement }) => {
    const { page, root } = await drawn(canvasElement);
    const filter = root.querySelector("#filter") as HTMLInputElement;
    await userEvent.click(filter);
    await userEvent.keyboard("~/work/ar");
    await waitFor(() => expect(text(root, ".group.completion .folder .name")).toEqual(["archive"]));
    expect(root.querySelector("header .path")?.textContent).toBe("/Users/me/work/ar");
    await userEvent.keyboard("{ArrowDown}");
    expect(root.querySelector("h1")?.textContent).toBe("archive");
    await userEvent.keyboard("{Enter}");
    expect(filter.value).toBe("~/work/archive/");
    await waitFor(() => expect(text(root, ".folder .name")).toEqual(["2025", "2026"]));
    expect(page.started).toEqual([]);
    await userEvent.keyboard("{ArrowUp}{Enter}{Enter}");
    expect(page.started).toEqual([
      {
        agent: "claude-work",
        cwd: "~/work/archive/2026/",
        resume: null,
        command: null,
        fork: false,
      },
    ]);
    await listedAll(root);
  },
};

/** Nothing set up and no agent found: the form says where to set one up. */
export const NoAgent: Story = {
  render: (_, { globals }) => {
    const page = form(theme(globals));
    page.agents = [];
    return page;
  },
  play: async ({ canvasElement }) => {
    const { page, root } = await drawn(canvasElement);
    expect(root.querySelector(".none")?.textContent).toContain("set one up in Settings");
    expect(root.querySelector(".here")).toBeNull();
    await userEvent.click(root.querySelector(".start") as HTMLElement);
    await waitFor(() =>
      expect(root.querySelector(".problem")?.textContent).toBe("Choose an agent"),
    );
    expect(page.started).toEqual([]);
  },
};

/** The system could not open its folder chooser: the form says so. */
export const ChooserUnopened: Story = {
  render: (_, { globals }) => {
    const page = form(theme(globals));
    page.pickFolder = () => Promise.reject("macOS could not open the file dialog");
    return page;
  },
  play: async ({ canvasElement }) => {
    const { root } = await drawn(canvasElement);
    await listedAll(root);
    await userEvent.click(root.querySelector(".choose") as HTMLElement);
    await waitFor(() =>
      expect(root.querySelector(".problem")?.textContent).toBe(
        "macOS could not open the file dialog",
      ),
    );
  },
};

/** In a narrow window the folders sit above the agent and the sessions. */
export const NarrowWindow: Story = {
  render: (_, { globals }) => {
    const page = form(theme(globals));
    page.style.width = "520px";
    return page;
  },
  play: async ({ canvasElement }) => {
    const { root } = await drawn(canvasElement);
    await listedAll(root);
    const [folders, chosen] = [root.querySelector(".folders"), root.querySelector(".detail")];
    expect(folders?.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      chosen?.getBoundingClientRect().top ?? 0,
    );
  },
};
