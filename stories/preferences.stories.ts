import { START_SETTINGS } from "@adroit-app/preferences";
import type {
  AdroitPreferences,
  AgentsLoaded,
  FoundProgram,
  Problem,
  Runs,
  Settings,
  SignInState,
  StartChange,
  StartFile,
} from "@adroit-app/preferences";
import type { Meta, StoryObj } from "@storybook/web-components-vite";
import { expect, userEvent, waitFor } from "storybook/test";

const meta: Meta = { title: "Preferences" };
export default meta;

type Story = StoryObj;

/** Settings as a user who has changed a few might have them. */
const SETTINGS: Settings = {
  theme: "dark",
  fontScale: 1.2,
  keymap: { send: ["Enter"], newline: ["Shift+Enter"] },
  foldThinking: true,
  markdown: { math: true },
};

function preferences(
  theme: "light" | "dark",
  settings: Settings,
  problems: Problem[] = [],
  section = "appearance",
): AdroitPreferences {
  const page = document.createElement("adroit-preferences");
  page.theme = theme;
  page.settings = settings;
  page.problems = problems;
  page.path = "~/Library/Application Support/app.adroit.chat/settings.toml";
  page.show(section);
  page.style.height = "100vh";
  // As the window does: what changed is saved and given back.
  page.addEventListener("settings-change", (e) => {
    page.settings = (e as CustomEvent<{ settings: Settings }>).detail.settings;
  });
  return page;
}

const theme = (globals: Record<string, unknown>) => (globals.theme === "light" ? "light" : "dark");

export const Appearance: Story = {
  render: (_, { globals }) => preferences(theme(globals), SETTINGS, [], "appearance"),
};

/** Key fields show each chord in words; a chord is recorded from the keys pressed. */
export const Keys: Story = {
  render: (_, { globals }) => preferences(theme(globals), SETTINGS, [], "keys"),
  play: async ({ canvasElement }) => {
    const page = canvasElement.querySelector("adroit-preferences") as AdroitPreferences;
    await page.updateComplete;
    const root = page.shadowRoot as ShadowRoot;
    expect(root.textContent).toContain("Shift+Enter");
    const record = root.querySelectorAll<HTMLButtonElement>(".record")[0] as HTMLButtonElement;
    await userEvent.click(record);
    await userEvent.keyboard("{Control>}{Enter}{/Control}");
    await waitFor(() =>
      expect(page.settings.keymap).toEqual({
        send: ["Enter", "Ctrl+Enter"],
        newline: ["Shift+Enter"],
      }),
    );
  },
};

export const Chat: Story = {
  render: (_, { globals }) => preferences(theme(globals), SETTINGS, [], "chat"),
};

export const Markdown: Story = {
  render: (_, { globals }) => preferences(theme(globals), SETTINGS, [], "markdown"),
};

/** A hand-edited file with values that do not hold: each shown where it is, and what no field shows on top. */
export const Problems: Story = {
  render: (_, { globals }) =>
    preferences(
      theme(globals),
      { ...SETTINGS, theme: "blue", fontScale: 9 },
      [
        { path: "/theme", message: '"blue" is not one of "system", "light" or "dark"' },
        { path: "/fontScale", message: "9 is greater than the maximum of 2" },
        { path: "/sidebar", message: '"big" is not of type "object"' },
      ],
      "appearance",
    ),
  play: async ({ canvasElement }) => {
    const page = canvasElement.querySelector("adroit-preferences") as AdroitPreferences;
    await page.updateComplete;
    const root = page.shadowRoot as ShadowRoot;
    expect(root.querySelectorAll(".field.invalid").length).toBe(2);
    expect(root.querySelector(".banner")?.textContent).toContain("/sidebar");
  },
};

/** About, as the menu bar's About Adroit Chat opens it: the app, the agent it runs, where its settings are. */
export const About: Story = {
  render: (_, { globals }) => {
    const page = preferences(theme(globals), SETTINGS, [], "about");
    page.about = {
      name: "Adroit Chat",
      version: "0.1.0",
      tagline: "A chat window for any coding agent that speaks the Agent Client Protocol.",
      agent: "Claude, over ACP v2, revision 2026-11-30, SDK 5.6.1",
      folder: "~/Library/Application Support/app.adroit.chat",
      links: [
        { label: "View on GitHub", url: "https://github.com/adroit-app/adroit-chat" },
        { label: "Report an issue", url: "https://github.com/adroit-app/adroit-chat/issues" },
      ],
      copyright: "Copyright © 2026 Adroit",
    };
    return page;
  },
  play: async ({ canvasElement }) => {
    const page = canvasElement.querySelector("adroit-preferences") as AdroitPreferences;
    await page.updateComplete;
    const root = page.shadowRoot as ShadowRoot;
    expect(root.querySelector("nav button.active")?.textContent?.trim()).toBe("About");
    expect(root.querySelector(".about h1")?.textContent).toBe("Adroit Chat");
    expect(root.querySelector(".about .agent")?.textContent).toContain("over ACP v2");
    const opened: string[] = [];
    page.addEventListener("open-link", (e) => opened.push((e as CustomEvent).detail.url));
    const revealed: string[] = [];
    page.addEventListener("reveal-folder", (e) => revealed.push((e as CustomEvent).detail.path));
    await userEvent.click(root.querySelector(".about .links button") as HTMLElement);
    await userEvent.click(root.querySelector(".about .folder button") as HTMLElement);
    expect(opened).toEqual(["https://github.com/adroit-app/adroit-chat"]);
    expect(revealed).toEqual(["~/Library/Application Support/app.adroit.chat"]);
  },
};

/** The agents and the start form's settings as a user who set up a few agents and folder sources might have them. */
const START: StartFile = {
  agents: [
    {
      id: "claude-work",
      name: "Claude (work)",
      kind: "claude",
      configDir: "~/.claude-work",
      defaults: { model: "opus", mode: "plan" },
    },
    { id: "codex", kind: "codex" },
    { id: "pi-gpt", name: "Pi with GPT", kind: "pi", model: "openai/gpt-5.5" },
  ],
  defaultAgent: "claude-work",
  folders: {
    pinned: ["~/notebook", "~/work/site"],
    patterns: ["~/ghq/*/*/*"],
    commands: [{ name: "ghq", run: ["ghq", "list", "--full-path"] }],
  },
};

type WithChanges = AdroitPreferences & { changes: StartChange[] };

/**
 * The Preferences page over `file`: its agents kept in agents.toml, its
 * folder sources and default agent in the settings, each change applied as
 * the host would and recorded.
 */
function startPreferences(
  theme: "light" | "dark",
  section: string,
  file: StartFile = START,
  loaded: Partial<AgentsLoaded> = {},
  problems: Problem[] = [],
): WithChanges {
  const { agents, ...settings } = file;
  const page = preferences(theme, { ...SETTINGS, ...settings }, problems, section) as WithChanges;
  const path = "~/.config/adroit/agents.toml";
  page.changes = [];
  const agentsFile = agents === undefined ? {} : { agents };
  page.agents = { path, file: agentsFile, problems: [], readable: true, ...loaded };
  page.updateAgents = async (agents) => {
    page.changes.push({ agents });
    return { path, file: { agents }, problems: [], readable: true };
  };
  let before = page.settings;
  page.addEventListener("settings-change", (e) => {
    const after = (e as CustomEvent<{ settings: Settings }>).detail.settings;
    for (const key of START_SETTINGS) {
      if (JSON.stringify(before[key]) !== JSON.stringify(after[key])) {
        page.changes.push({ [key]: after[key] ?? null });
      }
    }
    before = after;
  });
  return page;
}

const shadow = async (canvasElement: HTMLElement) => {
  const page = canvasElement.querySelector("adroit-preferences") as WithChanges;
  await page.updateComplete;
  return { page, root: page.shadowRoot as ShadowRoot };
};

const button = (root: ShadowRoot, label: string) =>
  [...root.querySelectorAll<HTMLButtonElement>("button")].find(
    (b) => b.getAttribute("aria-label") === label || b.textContent?.trim() === label,
  ) as HTMLButtonElement;

const rowLabels = (root: ShadowRoot) =>
  [...root.querySelectorAll(".start .agent .name")].map((l) => l.textContent);

const rowSubtitles = (root: ShadowRoot) =>
  [...root.querySelectorAll(".start .agent .sub")].map((l) => l.textContent);

const kindChoice = (root: ShadowRoot, name: string) =>
  [...root.querySelectorAll<HTMLButtonElement>(".kind-choice")].find(
    (b) => b.querySelector(".name")?.textContent === name,
  ) as HTMLButtonElement;

const field = (root: ShadowRoot, id: string) => root.querySelector(`#${id}`) as HTMLInputElement;

const pick = (root: ShadowRoot, name: string) =>
  [...root.querySelectorAll<HTMLButtonElement>(".agent .pick")].find(
    (b) => b.querySelector(".name")?.textContent === name,
  ) as HTMLButtonElement;

/** The colour token `name` resolves to inside the page, as computed styles give colours. */
const token = (root: ShadowRoot, name: string) => {
  const probe = document.createElement("span");
  probe.style.color = `var(${name})`;
  root.append(probe);
  const colour = getComputedStyle(probe).color;
  probe.remove();
  return colour;
};

/** The card of agent `name` in the list. */
const card = (root: ShadowRoot, name: string) => pick(root, name).closest(".agent") as HTMLElement;

/** The agents set up, each with what sets it apart, beside the first of them open in the editor. */
export const Agents: Story = {
  render: (_, { globals }) => startPreferences(theme(globals), "agents"),
  play: async ({ canvasElement }) => {
    const { root } = await shadow(canvasElement);
    expect(root.querySelector("nav button.active")?.textContent?.trim()).toBe("Agents");
    const kept = root.querySelector("nav .file");
    expect(kept?.textContent).toContain("agents.toml");
    expect(kept?.getAttribute("title")).toBe("~/.config/adroit/agents.toml");
    expect(rowLabels(root)).toEqual(["Claude (work)", "Codex", "Pi with GPT"]);
    expect(rowSubtitles(root)).toEqual([
      "Claude Code · own account · opus · default",
      "Codex",
      "Pi · openai/gpt-5.5",
    ]);
    expect(root.querySelector(".editor h2")?.textContent).toBe("Claude (work)");
    expect(field(root, "agent-name").value).toBe("Claude (work)");
    expect(field(root, "agent-configDir").value).toBe("~/.claude-work");
    expect(field(root, "agent-default").checked).toBe(true);
    expect([...root.querySelectorAll<HTMLInputElement>(".pair input")].map((i) => i.value)).toEqual(
      ["model", "opus", "mode", "plan"],
    );
    expect((root.querySelector(".advanced") as HTMLDetailsElement).open).toBe(false);
  },
};

/** Edits Pi with GPT: its model cleared, refused, set again, and it made the default. */
async function editedAgent(canvasElement: HTMLElement) {
  const { page, root } = await shadow(canvasElement);
  await userEvent.click(pick(root, "Pi with GPT"));
  await waitFor(() => expect(field(root, "agent-model").value).toBe("openai/gpt-5.5"));
  // userEvent.clear cannot focus a field in a shadow root.
  const model = field(root, "agent-model");
  model.value = "";
  model.dispatchEvent(new Event("input", { bubbles: true }));
  // A Pi without a model is not saved: it says why where the model is.
  await waitFor(() =>
    expect(root.querySelector(".editor .problem")?.textContent).toBe("Pi needs a model"),
  );
  expect(page.changes).toEqual([]);
  await userEvent.type(field(root, "agent-model"), "anthropic/opus");
  await waitFor(() =>
    expect(page.changes.at(-1)?.agents?.[2]).toEqual({
      id: "pi-gpt",
      name: "Pi with GPT",
      kind: "pi",
      model: "anthropic/opus",
    }),
  );
  expect(rowSubtitles(root)[2]).toBe("Pi · anthropic/opus");
  await userEvent.click(field(root, "agent-default"));
  await waitFor(() => expect(page.changes.at(-1)).toEqual({ defaultAgent: "pi-gpt" }));
  expect(rowSubtitles(root)[2]).toBe("Pi · anthropic/opus · default");
  return { page, root };
}

/** An agent is saved as it is changed, and made the default agent from the editor. */
export const EditingAnAgent: Story = {
  render: (_, { globals }) => startPreferences(theme(globals), "agents"),
  play: async ({ canvasElement }) => {
    await editedAgent(canvasElement);
  },
};

/** An agent removed from the editor leaves the list, and the default with it. */
export const RemovingAnAgent: Story = {
  name: "Removing an agent",
  render: (_, { globals }) => startPreferences(theme(globals), "agents"),
  play: async ({ canvasElement }) => {
    const { page, root } = await editedAgent(canvasElement);
    await userEvent.click(button(root, "Remove Pi with GPT"));
    await waitFor(() => expect(rowLabels(root)).toEqual(["Claude (work)", "Codex"]));
    // Removing the default agent takes it out of the settings too.
    expect(page.changes.at(-2)).toEqual({ defaultAgent: null });
    expect(root.querySelector(".editor h2")?.textContent).toBe("Codex");
  },
};

/** Advanced holds how the agent's program is run: its id, the program, arguments and environment. */
export const AdvancedSettings: Story = {
  render: (_, { globals }) => startPreferences(theme(globals), "agents"),
  play: async ({ canvasElement }) => {
    const { page, root } = await shadow(canvasElement);
    await userEvent.click(pick(root, "Codex"));
    await userEvent.click(root.querySelector(".advanced summary") as HTMLElement);
    await userEvent.type(field(root, "agent-program"), "~/bin/codex");
    await userEvent.type(field(root, "agent-args"), "--profile work");
    await userEvent.click(button(root, "Add a variable"));
    await userEvent.type(root.querySelector(".advanced .pair input") as HTMLElement, "CODEX_LOG");
    await userEvent.type(root.querySelectorAll(".advanced .pair input")[1] as HTMLElement, "debug");
    await waitFor(() =>
      expect(page.changes.at(-1)?.agents?.[1]).toEqual({
        id: "codex",
        kind: "codex",
        program: "~/bin/codex",
        args: ["--profile", "work"],
        env: { CODEX_LOG: "debug" },
      }),
    );
  },
};

/** The order is the start form's: changed by dragging a row, or from the keyboard. */
export const ReorderingAgents: Story = {
  render: (_, { globals }) => startPreferences(theme(globals), "agents"),
  play: async ({ canvasElement }) => {
    const { root } = await shadow(canvasElement);
    pick(root, "Pi with GPT").focus();
    await userEvent.keyboard("{Alt>}{ArrowUp}{/Alt}");
    await waitFor(() => expect(rowLabels(root)).toEqual(["Claude (work)", "Pi with GPT", "Codex"]));
    expect(root.querySelector(".agent.selected .name")?.textContent).toBe("Pi with GPT");
    await userEvent.click(button(root, "Move Pi with GPT up"));
    await waitFor(() => expect(rowLabels(root)).toEqual(["Pi with GPT", "Claude (work)", "Codex"]));
    const rows = [...root.querySelectorAll<HTMLElement>(".agent")];
    const data = new DataTransfer();
    rows[2]?.dispatchEvent(new DragEvent("dragstart", { bubbles: true, dataTransfer: data }));
    rows[0]?.dispatchEvent(
      new DragEvent("dragover", { bubbles: true, cancelable: true, dataTransfer: data }),
    );
    rows[0]?.dispatchEvent(
      new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: data }),
    );
    await waitFor(() => expect(rowLabels(root)).toEqual(["Codex", "Pi with GPT", "Claude (work)"]));
    expect(root.querySelector(".agent.selected .name")?.textContent).toBe("Pi with GPT");
  },
};

/** + Add asks what the agent runs: each kind the page knows, and any other program that speaks ACP. */
export const ChoosingAKind: Story = {
  render: (_, { globals }) => startPreferences(theme(globals), "agents"),
  play: async ({ canvasElement }) => {
    const { root } = await shadow(canvasElement);
    await userEvent.click(button(root, "Add an agent"));
    await waitFor(() => expect(root.querySelectorAll(".kind-choice").length).toBeGreaterThan(0));
    const names = [...root.querySelectorAll(".kind-choice .name")].map((n) => n.textContent);
    expect(names[0]).toBe("Claude Code");
    expect(names.at(-1)).toBe("Another ACP agent");
    await waitFor(() => expect(root.activeElement?.classList.contains("kind-choice")).toBe(true));
    const add = button(root, "Add an agent").getBoundingClientRect();
    const menu = (root.querySelector(".kinds") as HTMLElement).getBoundingClientRect();
    expect(menu.top).toBeGreaterThanOrEqual(add.bottom);
    expect(Math.round(menu.left)).toBe(Math.round(add.left));
  },
};

/** In a narrow page, with no agent yet, the Add menu stays inside the page. */
export const ChoosingAKindNarrow: Story = {
  render: (_, { globals }) => {
    const page = startPreferences(theme(globals), "agents", {});
    page.style.width = "560px";
    return page;
  },
  play: async ({ canvasElement }) => {
    const { page, root } = await shadow(canvasElement);
    await userEvent.click(button(root, "Add an agent"));
    await waitFor(() => expect(root.querySelector(".kinds.end")).not.toBeNull());
    const bounds = page.getBoundingClientRect();
    const add = button(root, "Add an agent").getBoundingClientRect();
    const menu = (root.querySelector(".kinds") as HTMLElement).getBoundingClientRect();
    expect(menu.top).toBeGreaterThanOrEqual(add.bottom);
    expect(Math.round(menu.right)).toBe(Math.round(add.right));
    expect(menu.left).toBeGreaterThanOrEqual(bounds.left);
    expect(menu.right).toBeLessThanOrEqual(bounds.right);
  },
};

/** A press anywhere outside the Add menu closes it; one inside does not. */
export const LeavingTheAddMenu: Story = {
  render: (_, { globals }) => startPreferences(theme(globals), "agents"),
  play: async ({ canvasElement }) => {
    const { root } = await shadow(canvasElement);
    await userEvent.click(button(root, "Add an agent"));
    await waitFor(() => expect(root.querySelector(".kinds")).not.toBeNull());
    await userEvent.click(root.querySelector(".kinds-title") as HTMLElement);
    expect(root.querySelector(".kinds")).not.toBeNull();
    await userEvent.click(root.querySelector(".editor h2") as HTMLElement);
    await waitFor(() => expect(root.querySelector(".kinds")).toBeNull());
    expect(button(root, "Add an agent").getAttribute("aria-expanded")).toBe("false");
  },
};

/** A kind picked is a draft at the end of the list, not in agents.toml until it is added. */
export const ADraft: Story = {
  render: (_, { globals }) => startPreferences(theme(globals), "agents"),
  play: async ({ canvasElement }) => {
    const { page, root } = await shadow(canvasElement);
    await userEvent.click(button(root, "Add an agent"));
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(root.querySelector(".kinds")).toBeNull());
    await userEvent.click(button(root, "Add an agent"));
    await userEvent.click(kindChoice(root, "Another ACP agent"));
    await waitFor(() =>
      expect(root.querySelector(".agent.draft .sub")?.textContent).toBe(
        "ACP agent · not added yet",
      ),
    );
    expect(root.querySelector(".editor .badge")?.textContent).toBe("Not added yet");
    // Its command, which it cannot be added without, is in Advanced, open for it.
    expect((root.querySelector(".advanced") as HTMLDetailsElement).open).toBe(true);
    await userEvent.type(field(root, "agent-name"), "Zed");
    await userEvent.click(button(root, "Add agent"));
    await waitFor(() =>
      expect(root.querySelector(".editor .problem")?.textContent).toBe("ACP agent needs a command"),
    );
    expect(page.changes).toEqual([]);
    expect(rowLabels(root).at(-1)).toBe("Zed");
  },
};

/** A draft added becomes an agent like the others; one discarded leaves the file as it was. */
export const AddingAnAgent: Story = {
  render: (_, { globals }) => startPreferences(theme(globals), "agents"),
  play: async ({ canvasElement }) => {
    const { page, root } = await shadow(canvasElement);
    await userEvent.click(button(root, "Add an agent"));
    await userEvent.click(kindChoice(root, "Goose"));
    await waitFor(() => expect(root.querySelector(".agent.draft")).not.toBeNull());
    await userEvent.click(button(root, "Discard"));
    await waitFor(() => expect(root.querySelector(".agent.draft")).toBeNull());
    expect(root.querySelector(".editor h2")?.textContent).toBe("Claude (work)");
    await userEvent.click(button(root, "Add an agent"));
    await userEvent.click(kindChoice(root, "Pi"));
    await waitFor(() => expect(field(root, "agent-name")).toBe(root.activeElement));
    await userEvent.type(field(root, "agent-name"), "Pi with Claude");
    await userEvent.type(field(root, "agent-model"), "anthropic/opus");
    await userEvent.click(button(root, "Add a default"));
    await userEvent.type(root.querySelector(".pair input") as HTMLElement, "thinking");
    await userEvent.type(root.querySelectorAll(".pair input")[1] as HTMLElement, "high");
    await userEvent.click(field(root, "agent-default"));
    expect(page.changes).toEqual([]);
    await userEvent.click(button(root, "Add agent"));
    await waitFor(() => expect(root.querySelector(".agent.draft")).toBeNull());
    expect(page.changes.slice(-2)).toEqual([
      { defaultAgent: "pi" },
      {
        agents: [
          ...(START.agents as unknown[]),
          {
            id: "pi",
            name: "Pi with Claude",
            kind: "pi",
            model: "anthropic/opus",
            defaults: { thinking: "high" },
          },
        ],
      },
    ]);
    expect(rowLabels(root)).toEqual(["Claude (work)", "Codex", "Pi with GPT", "Pi with Claude"]);
    expect(root.querySelector(".agent.selected .name")?.textContent).toBe("Pi with Claude");
    expect(root.querySelector(".editor-foot .hint")?.textContent).toContain("Saved as you type");
  },
};

/** The programs on the PATH of a user who installed some of the agents, in Homebrew's folder. */
const INSTALLED = ["claude", "codex", "gemini", "pi"];

/** Where the host finds each program, as it would on that user's PATH. */
async function findPrograms(agents: Runs[]): Promise<FoundProgram[]> {
  const own: Record<string, string> = { qwen: "qwen", antigravity: "agy" };
  return agents.map(({ kind, program, command }) => {
    const runs = program ?? (kind === "acp" ? command?.[0] : (own[kind] ?? kind));
    if (!runs) return { program: null, path: null };
    return {
      program: runs,
      path: INSTALLED.includes(runs) ? `/opt/homebrew/bin/${runs}` : null,
    };
  });
}

/** + Add says which kinds' programs are found on the PATH, and the editor where the agent's is. */
export const ProgramsOnThePath: Story = {
  render: (_, { globals }) => {
    const page = startPreferences(theme(globals), "agents");
    page.findPrograms = findPrograms;
    return page;
  },
  play: async ({ canvasElement }) => {
    const { root } = await shadow(canvasElement);
    await waitFor(() =>
      expect(root.querySelector(".editor .where code")?.textContent).toBe(
        "/opt/homebrew/bin/claude",
      ),
    );
    await userEvent.click(button(root, "Add an agent"));
    const tag = (name: string) =>
      kindChoice(root, name).querySelector(".found")?.textContent ?? null;
    await waitFor(() => expect(tag("Claude Code")).toBe("Found"));
    expect(tag("Goose")).toBe("Missing");
    expect(tag("Pi")).toBe("Found");
    expect(tag("Another ACP agent")).toBeNull();
  },
};

/** An agent whose program is not found says so where it says what it runs, and where to set it. */
export const AProgramMissing: Story = {
  render: (_, { globals }) => {
    const agents = [...(START.agents as unknown[])];
    agents[1] = { id: "codex", kind: "codex", program: "~/bin/codex-nightly" };
    const page = startPreferences(theme(globals), "agents", { ...START, agents });
    page.findPrograms = findPrograms;
    return page;
  },
  play: async ({ canvasElement }) => {
    const { root } = await shadow(canvasElement);
    await userEvent.click(pick(root, "Codex"));
    await waitFor(() => expect(root.querySelector(".editor .found")?.textContent).toBe("Missing"));
    expect(root.querySelector(".editor .where")?.textContent).toContain(
      "~/bin/codex-nightly is not found",
    );
  },
};

/** A user signed in to their work account only, in its own configuration folder. */
async function signInState(agent: Record<string, unknown>): Promise<SignInState | null> {
  return agent.configDir === "~/.claude-work" ? "signedIn" : "signedOut";
}

type SigningIn = WithChanges & { signedIn: string[] };

/** The Agents section over a host that reads each agent's sign-in and runs it as `signIn` does. */
function signingIn(
  theme: "light" | "dark",
  signIn: (id: string) => Promise<void> = async () => {},
): SigningIn {
  const page = startPreferences(theme, "agents") as SigningIn;
  page.signedIn = [];
  page.signInState = signInState;
  page.signIn = async (id) => {
    page.signedIn.push(id);
    await signIn(id);
  };
  return page;
}

const signInSaid = (root: ShadowRoot) => root.querySelector(".sign-in .state")?.textContent ?? null;

/** An agent with an account of its own says it is signed in there. */
export const SignedIn: Story = {
  render: (_, { globals }) => signingIn(theme(globals)),
  play: async ({ canvasElement }) => {
    const { root } = await shadow(canvasElement);
    await waitFor(() => expect(signInSaid(root)).toBe("Signed in"));
    expect(button(root, "Sign in…")).toBeDefined();
  },
};

/** Drafts a Claude Code agent with an account of its own, not signed in there. */
async function ownAccountDraft(canvasElement: HTMLElement) {
  const { page: shown, root } = await shadow(canvasElement);
  const page = shown as SigningIn;
  await userEvent.click(button(root, "Add an agent"));
  await userEvent.click(kindChoice(root, "Claude Code"));
  await waitFor(() => expect(root.querySelector(".agent.draft")).not.toBeNull());
  const own = [...root.querySelectorAll(".segment label")].find((l) =>
    l.textContent?.includes("One of its own"),
  ) as HTMLElement;
  await userEvent.click(own);
  await waitFor(() => expect(field(root, "agent-configDir")).not.toBeNull());
  await userEvent.type(field(root, "agent-configDir"), "~/.claude-personal");
  await waitFor(() => expect(signInSaid(root)).toBe("Not signed in"));
  expect(button(root, "Sign in…")).toBeUndefined();
  expect(root.querySelector(".sign-in ~ .hint")?.textContent).toBe("Add the agent to sign it in.");
  return { page, root };
}

/** A draft with an account of its own says it is not signed in there, and that adding it lets it sign in. */
export const SignedOut: Story = {
  render: (_, { globals }) => signingIn(theme(globals)),
  play: async ({ canvasElement }) => {
    await ownAccountDraft(canvasElement);
  },
};

/** Added, it is signed in by the id the host reads it by, and the sign-in goes on in the terminal. */
export const FinishSigningIn: Story = {
  name: "Signing in: finish in the terminal",
  render: (_, { globals }) => signingIn(theme(globals)),
  play: async ({ canvasElement }) => {
    const { page, root } = await ownAccountDraft(canvasElement);
    await userEvent.click(button(root, "Add agent"));
    await waitFor(() => expect(root.querySelector(".agent.draft")).toBeNull());
    await userEvent.click(button(root, "Sign in…"));
    await waitFor(() => expect(page.signedIn).toEqual(["claude"]));
    await waitFor(() =>
      expect(root.querySelector(".sign-in + .hint")?.textContent).toBe(
        "Finish signing in in the terminal, then check again.",
      ),
    );
  },
};

/** A sign-in the host could not run says why, and what to run instead. */
export const SignInFailed: Story = {
  render: (_, { globals }) =>
    signingIn(theme(globals), async () => {
      throw "No terminal could be opened; run this in one: codex login";
    }),
  play: async ({ canvasElement }) => {
    const { root } = await shadow(canvasElement);
    await userEvent.click(pick(root, "Codex"));
    await waitFor(() => expect(signInSaid(root)).toBe("Not signed in"));
    await userEvent.click(button(root, "Sign in…"));
    await waitFor(() =>
      expect(root.querySelector(".sign-in ~ .problem")?.textContent).toBe(
        "No terminal could be opened; run this in one: codex login",
      ),
    );
  },
};

/** An agent added starts a session from its editor, by the start form with it chosen; a draft does not. */
export const StartingASession: Story = {
  render: (_, { globals }) => startPreferences(theme(globals), "agents"),
  play: async ({ canvasElement }) => {
    const { page, root } = await shadow(canvasElement);
    const asked: string[] = [];
    page.addEventListener("start-session", (e) => {
      asked.push((e as CustomEvent<{ agent: string }>).detail.agent);
    });
    await userEvent.click(pick(root, "Pi with GPT"));
    await waitFor(() => expect(root.querySelector(".editor h2")?.textContent).toBe("Pi with GPT"));
    await userEvent.click(button(root, "Start a session with Pi with GPT"));
    await waitFor(() => expect(asked).toEqual(["pi-gpt"]));
    await userEvent.click(button(root, "Add an agent"));
    await userEvent.click(kindChoice(root, "Goose"));
    await waitFor(() => expect(root.querySelector(".editor .badge")).not.toBeNull());
    expect(root.querySelector(".pane-head")?.textContent).not.toContain("Start a session");
    await userEvent.click(button(root, "Discard"));
    await waitFor(() => expect(button(root, "Start a session with Pi with GPT")).toBeDefined());
  },
};

/** Nothing set up yet: the start form offers what it finds on the PATH. */
export const NoAgents: Story = {
  render: (_, { globals }) => startPreferences(theme(globals), "agents", {}),
  play: async ({ canvasElement }) => {
    const { root } = await shadow(canvasElement);
    expect(root.querySelector(".agent-pane .empty")?.textContent).toContain("No agent is set up");
  },
};

/** Agents and a default agent that do not hold: each shown on its agent and at its field, the rest above. */
export const AgentProblems: Story = {
  render: (_, { globals }) =>
    startPreferences(
      theme(globals),
      "agents",
      { ...START, agents: [...(START.agents as unknown[]), "pi"] },
      {
        problems: [
          { path: "/agents/2/model", message: '"" is shorter than 1 character' },
          { path: "/agents/3", message: '"pi" is not of type "object"' },
        ],
      },
      [{ path: "/defaultAgent", message: '"gone" names no agent' }],
    ),
  play: async ({ canvasElement }) => {
    const { root } = await shadow(canvasElement);
    expect(root.querySelectorAll(".start .agent.invalid")).toHaveLength(2);
    expect(rowLabels(root).at(-1)).toBe("Not an agent");
    expect(root.querySelector("nav .dot")).not.toBeNull();
    expect(root.querySelector(".start .banner")?.textContent).toContain("names no agent");
    await userEvent.click(pick(root, "Pi with GPT"));
    await waitFor(() =>
      expect(root.querySelector(".editor .problem")?.textContent).toBe(
        '"" is shorter than 1 character',
      ),
    );
    expect(field(root, "agent-model").getAttribute("aria-invalid")).toBe("true");
    // A card that does not hold is outlined in red all round, with no bar on one side to bend
    // round its corners; selected and focused, it still shows one outline.
    for (const name of ["Pi with GPT", "Not an agent"]) {
      const style = getComputedStyle(card(root, name));
      expect(style.boxShadow).toBe("none");
      expect(style.borderLeftColor).toBe(token(root, "--fail"));
      expect(style.borderTopColor).toBe(token(root, "--fail"));
      expect(style.borderLeftWidth).toBe(style.borderTopWidth);
    }
    // Focused after a key, as from the keyboard, the way focus-visible is meant.
    await userEvent.keyboard("{Shift}");
    pick(root, "Pi with GPT").focus();
    await waitFor(() =>
      expect(card(root, "Pi with GPT").matches(":has(.pick:focus-visible)")).toBe(true),
    );
    const focused = getComputedStyle(card(root, "Pi with GPT"));
    expect(focused.outlineStyle).toBe("solid");
    // Drawn over the border, not as a second ring around it.
    expect(parseFloat(focused.outlineOffset)).toBeLessThan(0);
  },
};

/** An agents.toml that is not TOML: shown, never written over. */
export const UnreadableAgents: Story = {
  render: (_, { globals }) => startPreferences(theme(globals), "agents", {}, { readable: false }),
  play: async ({ canvasElement }) => {
    const { root } = await shadow(canvasElement);
    expect(root.querySelector(".start .banner")?.textContent).toContain("not written over");
    expect(button(root, "Add an agent").disabled).toBe(true);
  },
};

/** A narrow window puts the editor under the list. */
export const NarrowAgents: Story = {
  render: (_, { globals }) => {
    const page = startPreferences(theme(globals), "agents");
    page.style.width = "620px";
    return page;
  },
  play: async ({ canvasElement }) => {
    const { root } = await shadow(canvasElement);
    const list = root.querySelector(".agent-list")?.getBoundingClientRect();
    const pane = root.querySelector(".agent-pane")?.getBoundingClientRect();
    expect(pane && list && pane.top >= list.bottom).toBe(true);
  },
};

/** The folder sources: pinned folders, patterns and commands, each added and removed. */
export const Folders: Story = {
  render: (_, { globals }) => startPreferences(theme(globals), "folders"),
  play: async ({ canvasElement }) => {
    const { page, root } = await shadow(canvasElement);
    await userEvent.type(
      root.querySelector("input[aria-label='Add to Patterns']") as HTMLElement,
      "~/work/*{Enter}",
    );
    await waitFor(() =>
      expect(page.changes.at(-1)).toEqual({
        folders: {
          pinned: ["~/notebook", "~/work/site"],
          patterns: ["~/ghq/*/*/*", "~/work/*"],
          commands: [{ name: "ghq", run: ["ghq", "list", "--full-path"] }],
        },
      }),
    );
    await userEvent.type(
      root.querySelector("input[aria-label='Name of the command']") as HTMLElement,
      "projects",
    );
    await userEvent.type(
      root.querySelector("input[aria-label='Command']") as HTMLElement,
      "sh -c 'ls -d ~/projects/*'{Enter}",
    );
    await waitFor(() =>
      expect(
        (page.changes.at(-1)?.folders as { commands: unknown[] } | undefined)?.commands.at(-1),
      ).toEqual({ name: "projects", run: ["sh", "-c", "ls -d ~/projects/*"] }),
    );
    await userEvent.click(button(root, "Remove ~/work/site"));
    await waitFor(() =>
      expect((page.changes.at(-1)?.folders as { pinned?: string[] } | undefined)?.pinned).toEqual([
        "~/notebook",
      ]),
    );
  },
};

/** The system could not open its folder chooser: the list says so, and pins nothing. */
export const ChooserUnopened: Story = {
  render: (_, { globals }) => {
    const page = startPreferences(theme(globals), "folders");
    page.pickFolder = () => Promise.reject("macOS could not open the file dialog");
    return page;
  },
  play: async ({ canvasElement }) => {
    const { page, root } = await shadow(canvasElement);
    await userEvent.click(button(root, "Choose…"));
    await waitFor(() =>
      expect(root.querySelector("[aria-labelledby='pinned-label'] .problem")?.textContent).toBe(
        "macOS could not open the file dialog",
      ),
    );
    expect(page.changes).toEqual([]);
  },
};
