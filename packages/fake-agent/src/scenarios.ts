import type {
  BackgroundWork,
  SessionConfigOption,
  SessionUpdate,
  StartedWith,
  Usage,
} from "@adroit-app/chat-core";
import type { FakeAgentOptions, Step, WhileWorking } from "./agent.ts";

/** A session the fake agent plays from the start. */
export interface Scenario {
  id: string;
  title: string;
  description: string;
  steps: Step[];
  whileWorking?: WhileWorking;
  /** How long the agent takes to take in a prompt sent while idle. */
  takeIn?: number;
  /** Whether the agent begins a turn before it tells the prompt it took in, as acp-adapter does. */
  turnFirst?: boolean;
  /** Sign-in the agent offers, and whether the session waits for one. */
  signIn?: FakeAgentOptions["signIn"];
  /** The agent as the host names it, with the model and mode it started it with. */
  agent?: { name: string } & StartedWith;
  /** The session's settings, as the response that opened it gives them. */
  configOptions?: SessionConfigOption[];
  /** Changes to its settings the agent refuses, with why. */
  configRefusals?: FakeAgentOptions["configRefusals"];
  /** How the agent delivers a prompt sent while it works, which it then lists and changes. */
  delivery?: FakeAgentOptions["delivery"];
  /** The agent is given a prompt's context. */
  context?: boolean;
  /** What the agent says fills its context window, or why it cannot. */
  breakdown?: FakeAgentOptions["breakdown"];
  mcp?: FakeAgentOptions["mcp"];
}

type ToolStep = Extract<Step, { type: "tool" }>;

/** Claude Code's ways to sign in as acp-adapter offers them, and one the agent handles. */
const SIGN_IN_METHODS = [
  {
    id: "claude-login",
    name: "Claude subscription",
    description: "Sign in to Claude Code with a Claude subscription",
    type: "terminal",
    args: ["--login"],
  },
  {
    id: "console-login",
    name: "Anthropic Console",
    description: "Sign in to Claude Code with an Anthropic Console account",
    type: "terminal",
    args: ["--login", "--console"],
  },
  { id: "api-key", name: "Use the API key in the environment" },
];

/** Gemini CLI's ways to sign in as it advertises them: its key method names an `api-key` in `_meta`. */
const API_KEY_SIGN_IN_METHODS = [
  {
    id: "oauth-personal",
    name: "Log in with Google",
    description: "Log in with your Google account",
    type: "agent",
  },
  {
    id: "gemini-api-key",
    name: "Gemini API key",
    description: "Use an API key with Gemini Developer API",
    type: "agent",
    _meta: { "api-key": { provider: "google" } },
  },
];

/** How Claude Code delivers a prompt sent while it works, through acp-adapter. */
const CLAUDE_CODE: Scenario["delivery"] = { now: "now", next: "next", recall: true };

const usage = (input: number, output: number): Usage => ({
  inputTokens: input,
  outputTokens: output,
  totalTokens: input + output,
});

const update = (u: Record<string, unknown>, session?: string): Step => ({
  type: "update",
  update: u as SessionUpdate,
  ...(session ? { session } : {}),
});

/** When the timed scenario's prompt was taken: 15:20:10 on the stories' day, in UTC. */
const TIMED_START = Date.UTC(2026, 11, 1, 15, 20, 10);

/** When the first turn of the turn-first scenario began: 02:36:10 on the stories' day, in UTC. */
const TURN_FIRST_START = Date.UTC(2026, 11, 1, 2, 36, 10);

/** A turn bound as acp-adapter tells it: the state it moved to, and when. */
const bound = (state: "running" | "idle", at: number): Step =>
  update({
    sessionUpdate: "state_update",
    state,
    ...(state === "idle" ? { stopReason: "end_turn" } : {}),
    _meta: { acpAdapter: { at } },
  });

/** A prompt acp-adapter took in at `at`, with the id it gave it. */
const taken = (messageId: string, text: string, at: number): Step =>
  update({
    sessionUpdate: "user_message",
    messageId,
    content: [{ type: "text", text }],
    _meta: { acpAdapter: { at } },
  });

const state = (s: "running" | "requires_action"): Step =>
  update({ sessionUpdate: "state_update", state: s });

/** A finished exchange: the user's prompt and the work that answered it. */
function turn(
  prompt: string,
  work: Step[],
  end: Step = { type: "stop", usage: usage(1800, 240) },
): Step[] {
  return [{ type: "user", text: prompt }, { type: "start" }, ...work, end];
}

const read = (path: string, output = `// ${path}\nexport {};\n`): ToolStep => ({
  type: "tool",
  title: `Read ${path}`,
  kind: "read",
  input: { file_path: `/work/app/${path}` },
  output,
  ms: 250,
});

const WRITING_FILE = {
  type: "tool_input",
  name: "Write",
  kind: "edit",
  path: "/work/app/mock.html",
} as const;

const WRITING_COMMAND = { type: "tool_input", name: "Bash", kind: "execute" } as const;

const PREPARING_TOOL = {
  type: "tool_input",
  name: "mcp__adroit__start_session",
  kind: "other",
} as const;

/** A turn under way that has read a file and goes on. */
const DRAWING: Step[] = [
  { type: "user", text: "Draw the two designs as a page and open it." },
  { type: "start" },
  { type: "say", text: "I will draw both and put them side by side." },
  read("src/theme.css"),
];

/**
 * A read as acp-adapter reports Claude Code's Read: the file's lines numbered
 * as `cat -n` numbers them, fenced for clients that render text as Markdown,
 * and the tool's own text, with the reminder it adds, as the raw output.
 */
function readFile(
  path: string,
  lines: string[],
  range: { offset?: number; limit?: number } = {},
): ToolStep {
  const first = range.offset ?? 1;
  const numbered = lines.map((l, i) => `${String(first + i).padStart(6)}\t${l}`).join("\n");
  const language = path.split(".").pop() === "md" ? "markdown" : (path.split(".").pop() ?? "");
  const longest = Math.max(0, ...(numbered.match(/`+/g) ?? []).map((run) => run.length));
  const fence = "`".repeat(Math.max(3, longest + 1));
  return {
    type: "tool",
    title: `Read /work/app/${path}`,
    kind: "read",
    input: { file_path: `/work/app/${path}`, ...range },
    output: `${fence}${language}\n${numbered}\n${fence}`,
    rawOutput: `${numbered}\n\n<system-reminder>\nWhenever you read a file, you should consider whether it would be considered malware.\n</system-reminder>\n`,
    ms: 250,
  };
}

/** A small PNG: a blue half and an amber half. */
const PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAGAAAABACAIAAABqVuVZAAAAhElEQVR4nO3QMRGAMBRAsfoCddVUYUzMiGD4b8hdFGRd+015zp2yxkcECRIkKGR8RJAgQYJCBAkSJEiQIEGCBEWMjwgSJEhQiCBBggQJEiRIkKCI8RFBggQJChEkSJAgQYIECRIUMT4iSJAgQSGCBAkSJEiQIEGCIsZHBAkSJChEkKB/PloB5ndL0JcsAAAAAElFTkSuQmCC";

const search = (pattern: string, output: string): ToolStep => ({
  type: "tool",
  title: `Search for \`${pattern}\``,
  kind: "search",
  input: { pattern, path: "/work/app/src" },
  output,
  ms: 300,
});

const run = (
  command: string,
  description: string,
  output: string,
  extra: Partial<ToolStep> = {},
): ToolStep => ({
  type: "tool",
  title: `\`${command}\``,
  kind: "execute",
  input: { command, description },
  output,
  ms: 700,
  ...extra,
});

const plan = (items: Array<["pending" | "in_progress" | "completed", string]>): Step =>
  update({
    sessionUpdate: "plan_update",
    plan: {
      type: "items",
      planId: "plan",
      entries: items.map(([status, content]) => ({ content, status, priority: "medium" })),
    },
  });

const REPLY = `The login loop comes from \`refreshToken\` retrying on **every** 401, including the one the refresh endpoint itself returns.

### What happens

1. The access token expires and a request gets a 401.
2. \`refreshToken\` calls \`/auth/refresh\`, whose session is gone too, so it also gets a 401.
3. That 401 goes through the same interceptor, and the cycle repeats.

### The fix

Skip the interceptor for the refresh call, and send the user to sign in when it fails:

\`\`\`ts
api.interceptors.response.use(undefined, async (error) => {
  const request = error.config;
  if (error.response?.status !== 401 || request.url === "/auth/refresh") {
    throw error;
  }
  await refreshToken().catch(() => router.push("/login"));
  return api(request);
});
\`\`\`

| File | Change |
| --- | --- |
| \`src/api/client.ts\` | skip the refresh call |
| \`src/auth/session.ts\` | redirect on failure |

> The tests in \`auth.test.ts\` cover the redirect, so \`npm test\` will tell you whether this holds.`;

const DIAGRAM_ANSWER = `\`refreshToken\` retries on **every** 401, including the one \`/auth/refresh\` itself returns, so a session that has expired loops:

\`\`\`mermaid
graph LR
  A[Request] --> B[401 interceptor]
  B --> C["/auth/refresh"]
  C --> B
\`\`\`

Skip the interceptor for the refresh call, and send the user to sign in when it fails:

\`\`\`ts
if (error.response?.status !== 401 || request.url === "/auth/refresh") {
  throw error;
}
await refreshToken().catch(() => router.push("/login"));
\`\`\`

The tests in \`auth.test.ts\` cover the redirect.`;

const PATCH = [
  "diff --git a/src/api/client.ts b/src/api/client.ts",
  "--- a/src/api/client.ts",
  "+++ b/src/api/client.ts",
  "@@ -12,7 +12,10 @@ export const api = axios.create({ baseURL });",
  " api.interceptors.response.use(undefined, async (error) => {",
  "   const request = error.config;",
  "-  if (error.response?.status !== 401) throw error;",
  "-  await refreshToken();",
  '+  if (error.response?.status !== 401 || request.url === "/auth/refresh") {',
  "+    throw error;",
  "+  }",
  '+  await refreshToken().catch(() => router.push("/login"));',
  "   return api(request);",
  " });",
].join("\n");

const permissionThen = (status: string, reply: string): Step[] => [
  state("running"),
  update({ sessionUpdate: "tool_call_update", toolCallId: "rm", status }),
  { type: "say", text: reply },
  { type: "stop" },
];

/** Claude Code's settings, as an agent that reports them gives them, on `mode`. */
const settings = (mode: string): SessionConfigOption[] => [
  {
    type: "select",
    configId: "model",
    name: "Model",
    category: "model",
    currentValue: "opus",
    options: [
      { value: "opus", name: "Opus 5.5" },
      { value: "sonnet", name: "Sonnet 5.5" },
    ],
  },
  {
    type: "select",
    configId: "effort",
    name: "Effort",
    category: "thought_level",
    currentValue: "high",
    options: [
      { value: "medium", name: "Medium" },
      { value: "high", name: "High" },
    ],
  },
  {
    type: "select",
    configId: "mode",
    name: "Permission mode",
    category: "mode",
    currentValue: mode,
    options: [
      { value: "plan", name: "Plan" },
      { value: "acceptEdits", name: "Accept edits" },
      { value: "bypassPermissions", name: "Bypass permissions" },
    ],
  },
];

/** When the subagent was set to work, as the agent times it: 4m 10s before the stories' clock. */
const EXPLORE_START = Date.UTC(2026, 11, 1, 8, 55, 50);

/** A subagent sent to sweep the codebase, up to its last step. */
const exploring: Step[] = [
  { type: "user", text: "Find every place we parse dates by hand." },
  { type: "start" },
  { type: "say", text: "I'll have a subagent sweep the codebase." },
  update({
    sessionUpdate: "subagent_update",
    sessionId: "explore-1",
    title: "Explore",
    description: "Find hand-written date parsing",
    state: { state: "running" },
    _meta: { acpAdapter: { startedAt: EXPLORE_START } },
  }),
  update(
    {
      sessionUpdate: "session_message",
      messageId: "task",
      senderSessionId: "fake-session",
      content: [
        {
          type: "text",
          text: "Find every place that parses dates without the date library.",
        },
      ],
    },
    "explore-1",
  ),
  { type: "start", session: "explore-1" },
  {
    ...search("new Date\\(", "src/report.ts:12\nsrc/export/csv.ts:40\nsrc/import.ts:88"),
    session: "explore-1",
  },
  { ...read("src/report.ts"), session: "explore-1" },
  { ...read("src/export/csv.ts"), session: "explore-1" },
  { ...search('split\\("-"\\)', "src/import.ts:91"), session: "explore-1" },
];

/** The stories' clock: 09:00:00 on their day, in UTC. */
const STORY_NOW = Date.UTC(2026, 11, 1, 9, 0, 0);

/** `text` as ACP sends a terminal's output: its UTF-8 bytes in base64. */
const base64 = (text: string): string =>
  btoa(String.fromCharCode(...new TextEncoder().encode(text)));

const asSubagent = (sessionId: string): BackgroundWork => ({ type: "subagent", sessionId });
const asTerminal = (terminalId: string): BackgroundWork => ({ type: "terminal", terminalId });

/**
 * A subagent Claude Code runs in the background, as acp-adapter tells it:
 * announced with when it started, given its task, at work on `steps`, the
 * last of them still running.
 */
function backgroundSubagent(
  sessionId: string,
  title: string,
  description: string,
  startedAt: number,
  steps: ToolStep[],
): Step[] {
  const last = steps.length - 1;
  return [
    update({
      sessionUpdate: "subagent_update",
      sessionId,
      title,
      description,
      state: { state: "running" },
      _meta: { acpAdapter: { startedAt } },
    }),
    update(
      {
        sessionUpdate: "session_message",
        messageId: `${sessionId}-task`,
        senderSessionId: "fake-session",
        content: [{ type: "text", text: description }],
      },
      sessionId,
    ),
    { type: "start", session: sessionId },
    ...steps.map(
      (s, i): Step => ({ ...s, session: sessionId, ...(i === last ? { open: true } : {}) }),
    ),
  ];
}

const edit = (path: string): ToolStep => ({
  type: "tool",
  title: `Edit ${path}`,
  kind: "edit",
  input: { file_path: `/work/app/${path}` },
  ms: 200,
});

const RUST_STEPS: ToolStep[] = [
  read("crates/adroit-chat/src/lib.rs"),
  edit("crates/adroit-chat/Cargo.toml"),
  edit("crates/adroit-chat/src/neovim.rs"),
  run("cargo build --features neovim", "Build with Neovim", "Finished `dev` profile"),
  run("cargo test --features neovim", "Run the tests", ""),
];

const CHAT_UI_STEPS: ToolStep[] = [
  read("packages/chat-ui/src/prompt-input.ts"),
  edit("packages/chat-ui/src/textarea-input.ts"),
  edit("packages/chat-ui/src/prompt-composer.ts"),
  run("bun test packages/chat-ui", "Run the tests", ""),
];

/** What the VM checks have printed so far, its last line what they are at. */
const CI_VM_OUTPUT = [
  "vitro: starting linux-ci… ready in 14s",
  "lint › biome check .",
  "  Checked 412 files in 1.2s. No fixes applied.",
  "types › tsc -b",
  "  done in 18.4s",
  "unit › bun test",
  "  872 pass · 0 fail",
  "visual › 214 passed, 3 running",
  "",
].join("\n");

/**
 * A shell Claude Code runs in the background, as acp-adapter tells it: the
 * call that started it ends at once, and the shell goes on as a terminal of
 * its own, named by its task.
 */
const backgroundShell = (terminalId: string, command: string, output: string): Step[] => [
  run(command, "Run in the background", `Command running in background with ID: ${terminalId}`, {
    ms: 100,
  }),
  update({ sessionUpdate: "terminal_update", terminalId, command, cwd: "/work/app" }),
  update({ sessionUpdate: "terminal_update", terminalId, output: { data: base64(output) } }),
];

/** Two subagents and the VM checks left running in the background as the turn ends. */
const backgroundWork: Step[] = [
  {
    type: "user",
    text: "Split this in two: move the Neovim prompt from Next into adroit-chat, and rebuild the composer on the PromptInput contract. Run the VM checks meanwhile.",
  },
  { type: "start" },
  {
    type: "say",
    text: "I'll give each half to a subagent so they run side by side, and start the VM checks in the background.",
  },
  ...backgroundSubagent(
    "bg-rust",
    "Rust",
    "Move the Neovim prompt into adroit-chat behind the neovim feature",
    STORY_NOW - 250_000,
    RUST_STEPS,
  ),
  ...backgroundSubagent(
    "bg-chat-ui",
    "chat-ui",
    "Rebuild the composer on the PromptInput contract",
    STORY_NOW - 211_000,
    CHAT_UI_STEPS,
  ),
  ...backgroundShell("b1", "just ci-vm", CI_VM_OUTPUT),
  {
    type: "say",
    text: "Both halves are with their subagents and the VM checks are running. Each reports back when it is done; I'll go through the reports then.",
  },
  {
    type: "stop",
    background: [asSubagent("bg-rust"), asSubagent("bg-chat-ui"), asTerminal("b1")],
  },
];

const PACKAGES = [
  "theme",
  "scale",
  "icons",
  "tokens",
  "i18n",
  "router",
  "store",
  "forms",
  "table",
  "chart",
  "dialog",
  "menu",
  "toast",
  "tabs",
  "tree",
  "editor",
  "upload",
  "auth",
  "api",
  "cache",
  "logger",
  "config",
  "search",
  "filters",
  "calendar",
  "avatar",
  "badge",
  "card",
  "drawer",
  "grid",
  "layout",
  "link",
  "list",
  "map",
  "markdown",
  "media",
  "nav",
  "pager",
  "picker",
  "popover",
  "progress",
  "rating",
  "select",
  "slider",
  "spinner",
  "stepper",
  "switch",
  "tag",
  "tooltip",
  "video",
];

export const SCENARIOS: Scenario[] = [
  {
    id: "settings",
    title: "The agent, its model and its mode",
    description:
      "The composer picks the model, effort and mode the agent reports; leaving plan mode, the mode changes there.",
    agent: { name: "Claude Code" },
    configOptions: settings("plan"),
    steps: turn("Plan the move of the session store to IndexedDB, then do it.", [
      {
        type: "say",
        text: "The plan: open the database, copy the entries, then switch the reads.",
      },
      update({ sessionUpdate: "config_option_update", configOptions: settings("acceptEdits") }),
      { type: "say", text: "Plan accepted. Moving the store now." },
    ]),
  },
  {
    id: "settings-change",
    title: "Changing the model and the mode",
    description:
      "Each setting the agent reports is a pick in the composer: a change shows at once and stands as the agent answers; one the agent refuses goes back, with why.",
    agent: { name: "Claude Code" },
    configOptions: settings("plan"),
    configRefusals: [
      {
        configId: "mode",
        value: "bypassPermissions",
        reason: "Bypass permissions is turned off by your organization",
      },
    ],
    steps: turn("Plan the move of the session store to IndexedDB.", [
      {
        type: "say",
        text: "The plan: open the database, copy the entries, then switch the reads.",
      },
    ]),
  },
  {
    id: "settings-while-working",
    title: "Changing a setting while the agent works",
    description:
      "A setting changes while a turn runs: the change goes at once, and the agent decides when it takes effect.",
    agent: { name: "Claude Code" },
    configOptions: settings("plan"),
    steps: [
      { type: "user", text: "Move the session store to IndexedDB." },
      { type: "start" },
      { type: "say", text: "Opening the database first." },
      { type: "tool", title: "Edit src/store/session.ts", kind: "edit", open: true },
    ],
  },
  {
    id: "settings-started",
    title: "The agent as the host started it",
    description:
      "An agent that reports no settings: the composer shows the model the host started it with, read only.",
    agent: { name: "Codex", model: "gpt-5.5" },
    steps: turn("Why does the build cache miss on CI?", [
      {
        type: "say",
        text: "The cache key includes the runner's temp path, which changes each run.",
      },
    ]),
  },
  {
    id: "empty",
    title: "Empty",
    description: "A new session: nothing said yet.",
    steps: [],
  },
  {
    id: "reply",
    title: "Reply with Markdown and code",
    description: "A plain reply: headings, a list, code, a table and a quote.",
    steps: turn("Why does the app keep sending me back to the login page?", [
      { type: "say", text: REPLY },
    ]),
  },
  {
    id: "suggestion",
    title: "The prompt the agent suggests next",
    description:
      "After its turn, the agent predicts what the user sends next: the empty composer shows it faintly, and Tab writes it there to send.",
    agent: { name: "Claude Code" },
    steps: [
      ...turn("Why does the app keep sending me back to the login page?", [
        {
          type: "say",
          text: "The session cookie is set without `SameSite`, so the redirect drops it.",
        },
      ]),
      update({
        sessionUpdate: "prompt_suggestions_update",
        suggestions: [
          { prompt: [{ type: "text", text: "Set SameSite=Lax on the cookie and add a test" }] },
        ],
      }),
    ],
  },
  {
    id: "diagram-answer",
    title: "Answer with a diagram and code",
    description: "A short answer that draws the loop it explains, then shows the fix.",
    steps: turn("Why does the app keep sending me back to the login page?", [
      { type: "say", text: DIAGRAM_ANSWER },
    ]),
  },
  {
    id: "many-tools",
    title: "Many tools in a row",
    description: "Many reads and searches, each a row of its own that keeps its place.",
    steps: turn("Find where the session cookie is set.", [
      { type: "say", text: "I'll look through the auth code." },
      search("setCookie", "src/auth/session.ts:42\nsrc/server/login.ts:17"),
      read("src/auth/session.ts"),
      read("src/server/login.ts"),
      search("SESSION_TTL", "src/config.ts:8"),
      read("src/config.ts"),
      read("src/server/middleware.ts"),
      {
        type: "say",
        text: "The cookie is set in `src/server/login.ts` (line 17), with its lifetime from `SESSION_TTL` in `src/config.ts`.",
      },
    ]),
  },
  {
    id: "bare-names",
    title: "Files named without their folder",
    description:
      "A reply that names files by their bare names: one the folder has once, one the session read in two folders, one no folder has.",
    steps: turn("Where is the session kept?", [
      read("src/auth/session.ts"),
      read("src/server/session.ts"),
      {
        type: "say",
        text: "The session is created in `session.ts`, after `login.ts:17` checks the password. Routes would go in `routes.ts`, which does not exist yet.",
      },
    ]),
  },
  {
    id: "absolute-paths",
    title: "Files named by their absolute paths",
    description:
      "A reply that lists files by their absolute paths, in text and in inline code: outside the session's folder, with spaces, Japanese and brackets in their names, and one that is not there.",
    steps: turn("観察の記録はどこにありますか？", [
      {
        type: "say",
        text: [
          "次のファイルにまとめました。",
          "",
          "- /home/me/Documents/garden/garden 観察レポート- 夏の水やりを減らしてよいか.md",
          "- /home/me/Documents/garden/garden plan 植え替えリストの一覧（初版）.md",
          "- /tmp/scratchpad/slack.md（Slack の下書き）",
          "",
          "設定は `/etc/app/My Settings.toml:12:3` で、入口は `/work/app/src/main.ts` と `src/config.ts` です。`cat /tmp/scratchpad/slack.md` でも読めます。",
          "",
          "/tmp/scratchpad/later.md はまだありません。 https://example.com/tmp/scratchpad/slack.md は URL です。",
          "",
          "```sh",
          "cat /tmp/scratchpad/slack.md",
          "ls --all /tmp/scratchpad",
          "```",
          "",
          "```ini",
          "notes=/tmp/2024/notes.md",
          "```",
        ].join("\n"),
      },
    ]),
  },
  {
    id: "references",
    title: "Names the host opens",
    description:
      "A prompt and a reply that name other sessions by their codes: in text, beside Japanese, in inline code, and where a code is left as it is.",
    steps: turn("Hand it to #k2m4, or to #p7q9.", [
      {
        type: "say",
        text: [
          "I handed it to #k2m4 and told `#p7q9` of it. 続きは#k2m4で進みます。",
          "",
          "Issue #95, #k2m4s and #zzzz name no session, and [#k2m4](https://example.com/) is a link of its own.",
          "",
          "```sh",
          "echo '#k2m4'",
          "```",
        ].join("\n"),
      },
    ]),
  },
  {
    id: "long-output",
    title: "A long tool output",
    description: "A command whose output runs long: plain text, never Markdown.",
    steps: turn("Run the test suite.", [
      run(
        "npm test",
        "Run the tests",
        [
          "> app@1.4.0 test",
          "> vitest run",
          "",
          ...Array.from(
            { length: 40 },
            (_, i) =>
              ` ✓ src/module-${i + 1}.test.ts (${((i * 7) % 23) + 2} tests) ${((i * 13) % 90) + 5}ms`,
          ),
          "",
          " # Not a heading, ** not bold **, - [ ] not a task",
          "",
          " Test Files  40 passed (40)",
          "      Tests  503 passed (503)",
        ].join("\n"),
      ),
      { type: "say", text: "All 503 tests pass." },
    ]),
  },
  {
    id: "edits",
    title: "Edits with diffs",
    description: "File edits, each with the patch it applied.",
    steps: turn("Apply the fix.", [
      {
        type: "tool",
        title: "Edit src/api/client.ts",
        kind: "edit",
        input: { file_path: "/work/app/src/api/client.ts" },
        content: [
          {
            type: "diff",
            changes: [{ operation: "modify", path: "/work/app/src/api/client.ts" }],
            patch: { format: "git_patch", text: PATCH },
          },
        ],
      },
      {
        type: "tool",
        title: "Create src/auth/redirect.ts",
        kind: "edit",
        input: { file_path: "/work/app/src/auth/redirect.ts" },
        content: [
          {
            type: "diff",
            changes: [{ operation: "add", path: "/work/app/src/auth/redirect.ts" }],
            patch: {
              format: "git_patch",
              text: '--- /dev/null\n+++ b/src/auth/redirect.ts\n@@ -0,0 +1,3 @@\n+export function toLogin(router: Router) {\n+  return router.push("/login");\n+}',
            },
          },
        ],
      },
      {
        type: "say",
        text: "Both files are updated. The refresh call no longer goes through the interceptor.",
      },
    ]),
  },
  {
    id: "thinking",
    title: "Thinking",
    description: "The agent's reasoning, faint above its reply.",
    steps: turn("Should the cache live in the store or the component?", [
      {
        type: "say",
        thought: true,
        text: "The component re-mounts on every route change, so a cache there is lost each time. The **store** outlives it, and two other views read the same list. But the store is persisted to `localStorage`, so a stale list would survive a reload; it needs an *expiry*.\n\nHow often does the list change? The API says hourly at most. An expiry of a few minutes keeps it fresh enough without refetching on every visit.\n\nOne more thing: the admin view edits the list, so it has to:\n\n- invalidate the cache on save\n- refetch once saved",
      },
      {
        type: "say",
        text: "Put it in the **store**, with a short expiry: the component is re-created on every route change, and two other views read the same list.",
      },
    ]),
  },
  {
    id: "activity",
    title: "What the agent is doing",
    description:
      "Between the steps it writes, the agent tells what it is doing: it thinks, writes a file, a command, and another tool's input. Played live, each tool call lands where the line stood.",
    steps: turn("Draw the two designs as a page and open it.", [
      { type: "say", text: "I will draw both and put them side by side." },
      read("src/theme.css"),
      { type: "wait", ms: 2500 },
      { type: "activity", activity: { type: "thinking" } },
      { type: "wait", ms: 1000 },
      { type: "activity", activity: { type: "thinking", tokens: 120 }, ago: 1000 },
      { type: "wait", ms: 1000 },
      { type: "activity", activity: { type: "thinking", tokens: 350 }, ago: 2000 },
      { type: "wait", ms: 1000 },
      { type: "activity", activity: { ...WRITING_FILE, lines: 40 } },
      { type: "wait", ms: 1000 },
      { type: "activity", activity: { ...WRITING_FILE, lines: 180 }, ago: 1000 },
      { type: "wait", ms: 1000 },
      { type: "activity", activity: { ...WRITING_FILE, lines: 312 }, ago: 2000 },
      { type: "wait", ms: 1000 },
      { type: "activity", activity: null },
      {
        type: "tool",
        title: "Write mock.html",
        kind: "edit",
        input: { file_path: "/work/app/mock.html" },
      },
      { type: "activity", activity: { ...WRITING_COMMAND, lines: 12 } },
      { type: "wait", ms: 1000 },
      { type: "activity", activity: { ...WRITING_COMMAND, lines: 86 }, ago: 1000 },
      { type: "wait", ms: 1000 },
      { type: "activity", activity: null },
      { type: "tool", title: "Check that the page draws", kind: "execute" },
      { type: "activity", activity: PREPARING_TOOL },
      { type: "wait", ms: 2000 },
      { type: "activity", activity: null },
      { type: "tool", title: "Open the page", kind: "other" },
      { type: "say", text: "Both designs are on the page." },
    ]),
  },
  {
    id: "activity-thinking",
    title: "Thinking without a word",
    description: "The agent thinks and tells only how much, so a line says so.",
    steps: [
      ...DRAWING,
      { type: "activity", activity: { type: "thinking", tokens: 350 }, ago: 12_000 },
    ],
  },
  {
    id: "activity-writing-file",
    title: "Writing a file",
    description: "The agent writes a long file: the line names it and counts its lines.",
    steps: [
      ...DRAWING,
      { type: "activity", activity: { ...WRITING_FILE, lines: 312 }, ago: 24_000 },
    ],
  },
  {
    id: "activity-writing-command",
    title: "Writing a command",
    description: "The agent writes a long command, which has no name before it is whole.",
    steps: [
      ...DRAWING,
      { type: "activity", activity: { ...WRITING_COMMAND, lines: 86 }, ago: 18_000 },
    ],
  },
  {
    id: "activity-preparing-tool",
    title: "Preparing a tool",
    description: "The agent writes any other tool's input, an MCP tool's here.",
    steps: [...DRAWING, { type: "activity", activity: PREPARING_TOOL, ago: 9_000 }],
  },
  {
    id: "activity-beside-tool",
    title: "Writing beside a tool",
    description: "A tool runs while the agent already writes the next one's input.",
    steps: [
      ...DRAWING,
      { type: "tool", title: "Run the tests", kind: "execute", open: true },
      { type: "activity", activity: { ...WRITING_FILE, lines: 40 }, ago: 4_000 },
    ],
  },
  {
    id: "activity-queued",
    title: "Doing, with a prompt queued",
    description: "A queued prompt waits below the line that says what the agent is doing.",
    delivery: CLAUDE_CODE,
    steps: [
      ...DRAWING,
      { type: "activity", activity: { ...WRITING_FILE, lines: 312 }, ago: 24_000 },
      { type: "send", text: "Add a dark version too." },
    ],
  },
  {
    id: "plan",
    title: "Plan",
    description: "A plan the agent keeps up to date as it works.",
    steps: [
      { type: "user", text: "Migrate the settings page to the new form library." },
      { type: "start" },
      plan([
        ["completed", "Read the current settings form"],
        ["completed", "Add the form library"],
        ["in_progress", "Port each section to the new form"],
        ["pending", "Move validation into schemas"],
        ["pending", "Run the tests and fix what breaks"],
      ]),
      read("src/settings/SettingsPage.tsx"),
      { type: "say", text: "Porting the *Profile* section first." },
      { type: "tool", title: "Edit src/settings/Profile.tsx", kind: "edit", open: true },
    ],
  },
  {
    id: "subagent",
    title: "Subagent",
    description: "Work handed to a subagent, shown as a row with its latest steps under it.",
    steps: [...exploring, { ...read("src/import.ts"), session: "explore-1", open: true }],
  },
  {
    id: "subagent-finished",
    title: "Subagent finished",
    description: "A subagent that has done its work: its one row, its report in its sheet.",
    steps: [
      ...exploring,
      { ...read("src/import.ts"), session: "explore-1" },
      {
        type: "say",
        session: "explore-1",
        text: "Three places parse dates by hand: `src/report.ts:12` builds a `Date` from a string, `src/export/csv.ts:40` formats one with string concatenation, and `src/import.ts:91` splits an ISO date on `-`. All three can use `parseISO` and `format` from the date library; the import one also drops the time zone.",
      },
      { type: "stop", session: "explore-1" },
      update({
        sessionUpdate: "subagent_update",
        sessionId: "explore-1",
        state: { state: "idle" },
        _meta: { acpAdapter: { startedAt: EXPLORE_START, endedAt: EXPLORE_START + 362_000 } },
      }),
      {
        type: "say",
        text: "The subagent found three places; I'll move them onto the date library next.",
      },
      { type: "stop" },
    ],
  },
  {
    id: "background",
    title: "Background work",
    description:
      "Two subagents and the VM checks go on after the turn has ended, listed over the composer a line each, as acp-adapter lists them.",
    steps: backgroundWork,
  },
  {
    id: "background-closed",
    title: "Background work, cut off",
    description:
      "The session closes while two subagents and the VM checks go on: none is shown running any more, and a quiet line each says that it was cut off, not that it finished.",
    steps: [...backgroundWork, { type: "close" }],
  },
  {
    id: "background-other",
    title: "Background work of other kinds",
    description:
      "After the turn, the agent lists tasks of its own, one with what it last reported, work it cannot name and why, and a subagent the Chat has not heard of: a line each, so the count over the list is what the agent lists.",
    delivery: CLAUDE_CODE,
    steps: [
      { type: "user", text: "Deploy the docs and let me know when it is live." },
      { type: "start" },
      { type: "say", text: "The deploy is running; I'll watch it in the background." },
      {
        type: "stop",
        background: [
          {
            type: "_acp-adapter/task",
            taskId: "k1",
            runId: "r1",
            description: "Watch the docs deploy",
            taskType: "local_bash",
            progress: {
              summary: "Build 3 of 5 steps done",
              lastTool: "Bash",
              usage: { totalTokens: 10_587, toolUses: 4, durationMs: 92_000 },
            },
            _meta: { acpAdapter: { startedAt: STORY_NOW - 95_000 } },
          },
          {
            type: "_acp-adapter/task",
            taskId: "k2",
            description: "Index the docs",
            taskType: "local_agent",
          },
          { type: "_acp-adapter/unreported-work", reason: "native_running" },
          asSubagent("bg-unseen"),
        ],
      },
    ],
  },
  {
    id: "background-finished",
    title: "Background work, finished",
    description:
      "One of the subagents in the background finishes: its line turns to a check for a moment, and a quiet line in the conversation keeps when it finished.",
    steps: [
      ...backgroundWork,
      {
        type: "say",
        session: "bg-chat-ui",
        text: "The composer is on the PromptInput contract now: `textarea-input.ts` implements it, and `prompt-composer.ts` takes any input that does. The tests pass.",
      },
      { type: "stop", session: "bg-chat-ui" },
      update({
        sessionUpdate: "subagent_update",
        sessionId: "bg-chat-ui",
        state: { state: "idle" },
        _meta: { acpAdapter: { startedAt: STORY_NOW - 362_000, endedAt: STORY_NOW } },
      }),
      update({
        sessionUpdate: "state_update",
        state: "idle",
        background: [asSubagent("bg-rust"), asTerminal("b1")],
      }),
    ],
  },
  {
    id: "background-queue",
    title: "Background work and the queue",
    description:
      "The agent works with four more at work in the background, and two prompts wait to be taken in.",
    delivery: CLAUDE_CODE,
    steps: [
      {
        type: "user",
        text: "Close the gaps the contract review found, and keep the VM checks going.",
      },
      {
        type: "start",
        background: [
          asSubagent("bg-rust"),
          asSubagent("bg-gaps"),
          asTerminal("b1"),
          asSubagent("bg-docs"),
        ],
      },
      ...backgroundSubagent(
        "bg-rust",
        "Rust",
        "Move the Neovim prompt into adroit-chat behind the neovim feature",
        STORY_NOW - 250_000,
        [...RUST_STEPS.slice(0, -1), run("cargo clippy --features neovim", "Lint", "")],
      ),
      ...backgroundSubagent(
        "bg-gaps",
        "Contract gaps",
        "Find where the composer still reaches past the PromptInput contract",
        STORY_NOW - 98_000,
        [
          read("packages/chat-ui/src/prompt-input.ts"),
          read("packages/chat-ui/src/prompt-composer.ts"),
        ],
      ),
      ...backgroundShell(
        "b1",
        "just ci-vm",
        CI_VM_OUTPUT.replace("214 passed, 3 running", "296 passed, 1 running"),
      ),
      ...backgroundSubagent(
        "bg-docs",
        "Docs",
        "Describe the composer's input contract",
        STORY_NOW - 41_000,
        [edit("docs/composer.md")],
      ),
      update({
        sessionUpdate: "state_update",
        state: "running",
        background: [
          asSubagent("bg-rust"),
          asSubagent("bg-gaps"),
          asTerminal("b1"),
          asSubagent("bg-docs"),
        ],
      }),
      { type: "say", text: "Reading what the review found in the composer." },
      { type: "send", text: "Also keep the old composer's keyboard shortcuts." },
      { type: "send", text: "And note in the changelog what moved." },
      {
        type: "tool",
        title: "Read packages/chat-ui/src/composer.ts",
        kind: "read",
        input: { file_path: "/work/app/packages/chat-ui/src/composer.ts" },
        open: true,
      },
    ],
  },
  {
    id: "background-many",
    title: "Many in the background",
    description:
      "A subagent for each package, fifty at once: the list over the composer keeps to five lines and scrolls inside.",
    steps: [
      { type: "user", text: "Move every package onto the new theme tokens, one subagent each." },
      { type: "start" },
      { type: "say", text: "Starting a subagent for each package." },
      ...PACKAGES.flatMap((name, i) =>
        backgroundSubagent(
          `bg-${name}`,
          `Migrate ${name}`,
          `Move packages/${name} onto the new theme tokens`,
          STORY_NOW - 300_000 - i * 1_000,
          [read(`packages/${name}/src/index.ts`)],
        ),
      ),
      { type: "say", text: "All fifty are at work; each reports back when it is done." },
      { type: "stop", background: PACKAGES.map((name) => asSubagent(`bg-${name}`)) },
    ],
  },
  {
    id: "timed",
    title: "Timed by the agent",
    description:
      "A turn the agent timed itself, as acp-adapter tells it: when the prompt was taken and when the turn started and ended; then one replayed without times.",
    steps: [
      update({
        sessionUpdate: "user_message",
        messageId: "timed-prompt",
        content: [{ type: "text", text: "Upgrade the date library and fix what breaks." }],
        _meta: { acpAdapter: { at: TIMED_START } },
      }),
      update({
        sessionUpdate: "state_update",
        state: "running",
        _meta: { acpAdapter: { at: TIMED_START } },
      }),
      read("package.json"),
      run("npm install date-fns@4", "Upgrade the date library", "added 1 package"),
      run("npm test", "Run the tests", "ok"),
      { type: "say", text: "The date library is on 4 and the tests pass." },
      update({
        sessionUpdate: "state_update",
        state: "idle",
        stopReason: "end_turn",
        _meta: { acpAdapter: { at: TIMED_START + 362_000 } },
      }),
      { type: "user", text: "And the changelog?" },
    ],
  },
  {
    id: "turn-first",
    title: "Turns begun before their prompts",
    description:
      "Turns in the order acp-adapter tells them, each begun before the prompt it took in: two replayed with the agent's times, then one sent live.",
    turnFirst: true,
    steps: [
      bound("running", TURN_FIRST_START),
      taken("tf-prompt-1", "Show the kernel and today's date.", TURN_FIRST_START + 40),
      update({
        sessionUpdate: "tool_call_update",
        toolCallId: "tf-uname",
        title: "Show kernel info and current date",
        kind: "execute",
        status: "completed",
        rawInput: { command: "uname -a && date", description: "Show kernel info and current date" },
        content: [
          {
            type: "content",
            content: {
              type: "text",
              text: "Darwin work 25.6.0 Darwin Kernel Version 25.6.0 arm64\nTue Dec  1 02:36:14 UTC 2026",
            },
          },
        ],
        _meta: {
          acpAdapter: { startedAt: TURN_FIRST_START + 4_000, endedAt: TURN_FIRST_START + 4_100 },
        },
      }),
      update({
        sessionUpdate: "agent_message",
        messageId: "tf-reply-1",
        content: [
          { type: "text", text: "Darwin 25.6.0 on arm64; it is Tuesday, 1 December 2026." },
        ],
      }),
      bound("idle", TURN_FIRST_START + 9_000),
      bound("running", TURN_FIRST_START + 60_000),
      taken("tf-prompt-2", "And the time in Tokyo?", TURN_FIRST_START + 60_040),
      update({
        sessionUpdate: "agent_message",
        messageId: "tf-reply-2",
        content: [{ type: "text", text: "11:37 in Tokyo, nine hours ahead of UTC." }],
      }),
      bound("idle", TURN_FIRST_START + 64_000),
      update({ sessionUpdate: "replay_complete" }),
      { type: "send", text: "Thanks." },
    ],
  },
  {
    id: "permission",
    title: "Permission ask",
    description: "The agent asks before running a command, with the options it offers.",
    steps: [
      { type: "user", text: "Clean the build and rebuild." },
      { type: "start" },
      { type: "say", text: "I need to remove the old build first." },
      update({
        sessionUpdate: "tool_call_update",
        toolCallId: "rm",
        title: "`rm -rf dist`",
        kind: "delete",
        status: "pending",
        rawInput: { command: "rm -rf dist", description: "Remove the old build" },
      }),
      state("requires_action"),
      {
        type: "permission",
        request: {
          title: "Run `rm -rf dist`?",
          description: "Removes the build output before rebuilding.",
          subject: {
            type: "command",
            command: "rm -rf dist",
            cwd: "/work/app",
            toolCallId: "rm",
          },
          options: [
            { optionId: "once", name: "Allow once", kind: "allow_once" },
            { optionId: "always", name: "Always allow rm here", kind: "allow_always" },
            { optionId: "reject", name: "Reject", kind: "reject_once" },
          ],
        },
        after: {
          once: permissionThen("completed", "Removed. Rebuilding now."),
          always: permissionThen("completed", "Removed, and I won't ask about `rm` here again."),
          reject: permissionThen("cancelled", "Understood, I'll leave `dist` alone."),
        },
      },
    ],
  },
  {
    id: "withdrawn-ask",
    title: "Ask answered elsewhere",
    description:
      "The agent stops waiting on an ask, as when another device answered it: the ask closes, and the transcript keeps it as no longer asked.",
    steps: [
      { type: "user", text: "Clean the build and rebuild." },
      { type: "start" },
      { type: "say", text: "I need to remove the old build first." },
      update({
        sessionUpdate: "tool_call_update",
        toolCallId: "rm",
        title: "`rm -rf dist`",
        kind: "delete",
        status: "pending",
        rawInput: { command: "rm -rf dist", description: "Remove the old build" },
      }),
      state("requires_action"),
      {
        type: "permission",
        request: {
          title: "Run `rm -rf dist`?",
          subject: { type: "command", command: "rm -rf dist", cwd: "/work/app", toolCallId: "rm" },
          options: [
            { optionId: "once", name: "Allow once", kind: "allow_once" },
            { optionId: "reject", name: "Reject", kind: "reject_once" },
          ],
        },
        withdrawAfter: 2000,
      },
      ...permissionThen("completed", "Allowed on another device. Removed, rebuilding now."),
    ],
  },
  {
    id: "parallel-asks",
    title: "Parallel asks",
    description:
      "Two subagents each wait on a permission at once: one ask is shown at a time, with a way to move between them.",
    steps: [
      { type: "user", text: "Publish both packages." },
      { type: "start" },
      { type: "say", text: "Publishing the two packages side by side." },
      update({
        sessionUpdate: "tool_call_update",
        toolCallId: "pub-core",
        title: "`npm publish` in packages/core",
        kind: "execute",
        status: "pending",
        rawInput: { command: "npm publish", description: "Publish core" },
      }),
      update({
        sessionUpdate: "tool_call_update",
        toolCallId: "pub-ui",
        title: "`npm publish` in packages/ui",
        kind: "execute",
        status: "pending",
        rawInput: { command: "npm publish --tag next", description: "Publish ui" },
      }),
      state("requires_action"),
      {
        type: "permission",
        concurrent: true,
        request: {
          title: "Publish core?",
          subject: {
            type: "tool_call",
            toolCall: { toolCallId: "pub-core", title: "`npm publish` in packages/core" },
          },
          options: [
            { optionId: "once", name: "Allow once", kind: "allow_once" },
            { optionId: "reject", name: "Reject", kind: "reject_once" },
          ],
        },
      },
      {
        type: "permission",
        request: {
          title: "Publish ui?",
          subject: {
            type: "tool_call",
            toolCall: { toolCallId: "pub-ui", title: "`npm publish` in packages/ui" },
          },
          options: [
            { optionId: "once", name: "Allow once", kind: "allow_once" },
            { optionId: "reject", name: "Reject", kind: "reject_once" },
          ],
        },
      },
    ],
  },
  {
    id: "not-signed-in",
    title: "Not signed in",
    description:
      "The agent needs a sign-in before the session opens: the composer's place offers its ways to sign in.",
    signIn: { required: true, methods: SIGN_IN_METHODS },
    steps: [],
  },
  {
    id: "signed-out",
    title: "Signed out mid-session",
    description:
      "The user is signed out between turns: the next prompt fails for want of sign-in, and the composer's place asks for one.",
    signIn: { methods: SIGN_IN_METHODS },
    steps: [
      ...turn("Where is the session cookie set?", [
        { type: "say", text: "In `src/server/login.ts`, line 17." },
      ]),
      { type: "auth-status", state: "unauthenticated" },
      { type: "sign-out" },
      { type: "send", text: "Now add a test for it." },
    ],
  },
  {
    id: "api-key-sign-in",
    title: "Sign in with an API key",
    description:
      "The agent offers a way to sign in that takes an API key, as Gemini CLI does: choosing it asks for the key in a password field.",
    signIn: { required: true, methods: API_KEY_SIGN_IN_METHODS },
    steps: [],
  },
  {
    id: "elicitation",
    title: "Form ask",
    description: "The agent asks for details it needs, as a form.",
    steps: [
      { type: "user", text: "Open a pull request for this." },
      { type: "start" },
      state("requires_action"),
      {
        type: "elicitation",
        request: {
          mode: "form",
          message: "How should the pull request be opened?",
          requestedSchema: {
            type: "object",
            properties: {
              base: { type: "string", title: "Base branch", default: "main" },
              title: {
                type: "string",
                title: "Title",
                description: "Shown at the top of the pull request",
              },
              draft: { type: "boolean", title: "Open as draft", default: true },
              reviewers: {
                type: "array",
                title: "Reviewers",
                items: { type: "string", enum: ["alice", "bob", "carol"] },
              },
              priority: {
                type: "string",
                title: "Priority",
                oneOf: [
                  { const: "low", title: "Low" },
                  { const: "normal", title: "Normal" },
                  { const: "high", title: "High" },
                ],
              },
            },
            required: ["base", "title"],
          },
        },
        after: [
          state("running"),
          { type: "say", text: "Opened the pull request." },
          { type: "stop" },
        ],
      },
    ],
  },
  {
    id: "elicitation-long",
    title: "Form ask, a question of several lines",
    description:
      "The agent asks with a question that runs past one line: the row names it by its first line, and the answered form, opened, keeps it whole.",
    steps: [
      { type: "user", text: "Cut the release." },
      { type: "start" },
      state("requires_action"),
      {
        type: "elicitation",
        request: {
          mode: "form",
          message:
            "Which version should the release take?\nThe last tag is v1.4.2, and three changes since then break the settings file: https://github.com/example/app/compare/v1.4.2...main?expand=1&diff=split&w=1&settings_file_breaking_changes_since_the_last_release_tag=3",
          requestedSchema: {
            type: "object",
            properties: {
              version: { type: "string", title: "Version", default: "v2.0.0" },
            },
            required: ["version"],
          },
        },
        after: [state("running"), { type: "say", text: "Tagged v2.0.0." }, { type: "stop" }],
      },
    ],
  },
  {
    id: "queued",
    title: "Prompts sent while it works",
    description:
      "Prompts sent during a turn wait last in the conversation, to be taken in at the agent's next step; as Claude Code does, each can be sent now, held until the turn ends, or taken back.",
    delivery: CLAUDE_CODE,
    steps: [
      { type: "user", text: "Upgrade every dependency and fix what breaks." },
      { type: "start" },
      { type: "say", text: "Upgrading the dependencies one by one." },
      run(
        "npm outdated",
        "List outdated packages",
        "Package  Current  Wanted  Latest\nreact    18.3.1   18.3.1  19.2.0\nvite     6.3.0    6.3.5   8.4.1",
      ),
      { type: "send", text: "Also update the README badges when you're done." },
      {
        type: "send",
        text: "And then write a short summary of what changed\nwith one line per package,\nand note anything I need to check by hand.",
      },
      {
        type: "tool",
        title: "`npm install react@19`",
        kind: "execute",
        input: { command: "npm install react@19" },
        open: true,
      },
    ],
  },
  {
    id: "sending",
    title: "A prompt on its way",
    description:
      "A prompt sent while nothing runs reads as sent at once, marked until the agent takes it in.",
    takeIn: 2500,
    steps: [
      ...turn("Where is the session's title kept?", [
        { type: "say", text: "In `ChatState.title`, set from the agent's `session_info_update`." },
      ]),
      { type: "send", text: "Show it in the window's title bar too." },
    ],
  },
  {
    id: "next-step",
    title: "Taken in at the next step",
    description:
      "A prompt sent during a turn waits last in the conversation until the agent reaches its next step, where it lands as the user's message inside the turn, and the agent changes course.",
    delivery: CLAUDE_CODE,
    steps: [
      { type: "user", text: "Rename `getUser` to `fetchUser` everywhere." },
      { type: "start" },
      search(
        "getUser",
        "src/api/user.ts:4\nsrc/pages/Profile.tsx:9\nsrc/pages/Admin.tsx:31\nsrc/legacy/old.ts:2",
      ),
      { type: "tool", title: "Edit src/api/user.ts", kind: "edit", ms: 400 },
      { type: "send", text: "Skip anything under src/legacy." },
      { type: "next-step" },
      { type: "say", text: "Got it — I'll leave `src/legacy` as it is." },
      { type: "tool", title: "Edit src/pages/Profile.tsx", kind: "edit", ms: 400 },
      { type: "tool", title: "Edit src/pages/Admin.tsx", kind: "edit", ms: 400 },
      {
        type: "say",
        text: "Renamed in three files; `src/legacy/old.ts` still calls `getUser`.",
      },
      { type: "stop", usage: usage(5200, 610) },
    ],
  },
  {
    id: "interrupted",
    title: "Interrupted turn",
    description: "The user stopped the work midway.",
    steps: turn(
      "Reformat the whole repository.",
      [
        { type: "say", text: "Running the formatter over every package." },
        run("npx prettier --write .", "Format", "src/a.ts 41ms\nsrc/b.ts 12ms", { failed: true }),
      ],
      { type: "stop", reason: "cancelled" },
    ),
  },
  {
    id: "failed",
    title: "Failed turn",
    description: "The work ended on an error from the agent.",
    steps: turn(
      "Summarize the open issues.",
      [
        { type: "say", text: "Fetching the issues from GitHub." },
        {
          type: "tool",
          title: "Fetch issues",
          kind: "fetch",
          input: { url: "https://api.github.com/repos/acme/app/issues" },
          failed: true,
          output: "HTTP 401 Unauthorized",
        },
      ],
      {
        type: "stop",
        reason: "error",
        error: "Authentication required: the GitHub token has expired.",
      },
    ),
  },
  {
    id: "failed-internal",
    title: "Failed turn with details",
    description:
      "The work ended on JSON-RPC's generic internal error, the reason in its data; the details open under the failed line.",
    steps: turn(
      "Run the migration on the staging database.",
      [{ type: "say", text: "Connecting to the staging database." }],
      {
        type: "stop",
        reason: "error",
        error: {
          code: -32603,
          message: "Internal error",
          data: {
            method: "session/prompt",
            reason: "the agent's process exited with status 1",
            stderr:
              "Error: connect ECONNREFUSED 10.0.12.7:5432 at TCPConnectWrap.afterConnect [as oncomplete] (node:net:1607:16) while running migrations/2026_12_01_add_index_on_orders_created_at.sql",
          },
        },
      },
    ),
  },
  {
    id: "usage",
    title: "Usage, notices and compaction",
    description: "What a turn used, the context window, a notice, and a compaction.",
    steps: [
      ...turn(
        "Explain the build pipeline.",
        [{ type: "say", text: "It has three stages: lint, test, and package." }],
        { type: "stop", usage: usage(12_400, 1_830) },
      ),
      update({
        sessionUpdate: "compaction_update",
        compactionId: "c1",
        status: "completed",
        summary: [
          {
            type: "text",
            text: "The user asked how the build pipeline works; it lints, tests and packages.",
          },
        ],
      }),
      update({
        sessionUpdate: "notice",
        severity: "warning",
        title: "Rate limited",
        description: "Retrying in 20 seconds.",
      }),
      ...turn(
        "And how long does it take?",
        [{ type: "say", text: "About four minutes, most of it in the tests." }],
        { type: "stop", usage: usage(14_900, 420) },
      ),
      update({
        sessionUpdate: "usage_update",
        used: 61_000,
        size: 200_000,
        cost: { amount: 0.42, currency: "USD" },
      }),
    ],
  },
  {
    id: "mcp-servers",
    title: "MCP servers",
    description: "An agent that tells its MCP servers and changes them when asked.",
    mcp: {
      servers: [
        {
          name: "docs",
          status: "connected",
          scope: "project",
          transport: "stdio",
          tools: ["search", "fetch"],
          actions: ["reconnect", "disable"],
        },
        {
          name: "tracker",
          status: "needs_sign_in",
          scope: "user",
          transport: "http",
          actions: ["sign_in", "reconnect", "disable"],
        },
        {
          name: "browser",
          status: "failed",
          error: "ENOENT: no such file or directory",
          scope: "local",
          transport: "stdio",
          actions: ["reconnect", "disable"],
        },
        { name: "metrics", status: "disabled", scope: "user", actions: ["enable"] },
      ],
      refusals: { browser: "ENOENT: still no such file or directory" },
    },
    steps: [...turn("Look the issue up.", [])],
  },
  {
    id: "context-breakdown",
    title: "What fills the context window",
    description: "An agent that tells what fills its context window, part by part, when asked.",
    breakdown: {
      model: "claude-opus-5-5",
      used: 78_900,
      size: 200_000,
      parts: [
        { name: "System prompt", tokens: 3_200, kind: "used" },
        { name: "System tools", tokens: 12_400, kind: "used" },
        {
          name: "MCP tools",
          tokens: 8_600,
          kind: "used",
          items: [
            { name: "search_issues", source: "tracker", tokens: 4_900 },
            { name: "create_issue", source: "tracker", tokens: 2_500 },
            { name: "fetch", source: "web", tokens: 1_200 },
          ],
        },
        {
          name: "Memory files",
          tokens: 6_300,
          kind: "used",
          items: [
            { name: "/work/app/AGENTS.md", source: "Project", tokens: 4_100 },
            { name: "~/.claude/CLAUDE.md", source: "User", tokens: 2_200 },
          ],
        },
        { name: "Skills", tokens: 400, kind: "used" },
        { name: "Messages", tokens: 48_000, kind: "used" },
        { name: "Free space", tokens: 88_100, kind: "free" },
        { name: "Autocompact buffer", tokens: 33_000, kind: "reserved" },
        { name: "MCP tools (deferred)", tokens: 21_700, kind: "deferred" },
      ],
    },
    steps: [
      ...turn("Explain the build pipeline.", [
        { type: "say", text: "It has three stages: lint, test, and package." },
      ]),
      update({ sessionUpdate: "usage_update", used: 78_900, size: 200_000 }),
    ],
  },
  {
    id: "compacted-twice",
    title: "Compacted twice",
    description:
      "Two compactions, each folding what came since the one before it; the second comes mid-turn, and that turn fails after it.",
    steps: [
      ...turn("What does the parser do?", [{ type: "say", text: "It reads the config file." }]),
      ...turn("And the loader?", [{ type: "say", text: "It loads the plugins the config names." }]),
      update({
        sessionUpdate: "compaction_update",
        compactionId: "c1",
        status: "completed",
        summary: [{ type: "text", text: "The parser reads the config; the loader loads plugins." }],
      }),
      ...turn("What talks to the API?", [{ type: "say", text: "The client module." }]),
      ...turn(
        "Run its tests.",
        [
          { type: "say", text: "Running the client's tests." },
          update({
            sessionUpdate: "compaction_update",
            compactionId: "c2",
            status: "completed",
            summary: [{ type: "text", text: "The client module talks to the API." }],
          }),
          { type: "say", text: "The suite needs a token." },
        ],
        { type: "stop", reason: "error", error: "The API token has expired." },
      ),
    ],
  },
  {
    id: "long-conversation",
    title: "Long conversation",
    description: "New output arrives while the user reads further up: a New mark and a way down.",
    steps: [
      ...Array.from({ length: 6 }, (_, i) =>
        turn(`What does module ${i + 1} do?`, [
          read(`src/module-${i + 1}.ts`),
          {
            type: "say",
            text: `Module ${i + 1} ${["parses the config", "loads plugins", "talks to the API", "caches responses", "renders the list", "handles errors"][i]}. It is small, and its tests cover every branch.\n\nTwo other modules use it.`,
          },
        ]),
      ).flat(),
      { type: "user", text: "Now summarize all of them." },
      { type: "start" },
      { type: "scroll-up" },
      {
        type: "say",
        text: "Here is a summary of the six modules, from configuration to error handling.",
      },
      read("src/index.ts"),
    ],
  },
  {
    id: "tool-output",
    title: "Tool output: Markdown and code",
    description:
      "A subagent's review comes back as Markdown and is drawn as Markdown; a command's output comes back fenced and stays code.",
    steps: turn("Review the parser and run its tests.", [
      {
        type: "tool",
        title: "Review src/parser.ts",
        kind: "other",
        input: { description: "Review src/parser.ts", subagent_type: "code-reviewer" },
        output:
          "Three things to fix:\n\n1. `tokenize` drops a trailing `\\n` before EOF.\n2. `parseExpression` recurses without a depth limit.\n3. Errors lose their **position**; keep `span` on each node.",
        ms: 600,
      },
      run(
        "npm test -- parser",
        "Run the parser tests",
        "```\n> app@1.0.0 test\n> vitest run parser\n\n ✓ parser.test.ts (12 tests) 31ms\n\n Test Files  1 passed (1)\n```",
      ),
      { type: "say", text: "The tests pass; the review found three things to fix." },
    ]),
  },
  {
    id: "mixed-turn",
    title: "A turn of every kind of row",
    description:
      "Thinking, tool calls with and without a description that adds to the title, a quiet call, an ask answered, and the reply: every row on one grid.",
    steps: [
      { type: "user", text: "Clean the build and check the session code." },
      { type: "start" },
      {
        type: "say",
        thought: true,
        text: "The old build has to go first; then the session code, then the tests.",
      },
      {
        type: "tool",
        title: "Review src/parser.ts",
        kind: "other",
        input: { description: "Review src/parser.ts" },
        output: "Nothing to fix.",
        ms: 400,
      },
      run("npm test -- session", "Run the session tests", "ok", { ms: 1200 }),
      { type: "tool", title: "Update the plan", kind: "think", ms: 100 },
      {
        type: "update",
        update: {
          sessionUpdate: "tool_call_update",
          toolCallId: "timed",
          title: "Read src/server/session.ts",
          kind: "read",
          status: "completed",
          rawInput: { file_path: "/work/app/src/server/session.ts" },
          _meta: { acpAdapter: { startedAt: 1_796_489_629_033, endedAt: 1_796_489_694_500 } },
        } as SessionUpdate,
      },
      {
        type: "say",
        text: "The build is clean and the session tests pass.",
      },
      { type: "stop", usage: usage(4_200, 380) },
    ],
  },
  {
    id: "questions",
    title: "Questions asked of the user",
    description:
      "Claude Code's AskUserQuestion: one question answered, two answered, and one cancelled, each row saying what was asked and answered.",
    steps: [
      { type: "user", text: "Set up the project." },
      { type: "start" },
      update({
        sessionUpdate: "tool_call_update",
        toolCallId: "q-one",
        title: "Which UI tech should adroit-chat use?",
        kind: "think",
        status: "completed",
        rawInput: {
          questions: [
            {
              question: "Which UI tech should adroit-chat use?",
              header: "UI tech",
              options: [
                { label: "Tauri + TS", description: "A webview with a TypeScript UI" },
                { label: "Dioxus", description: "Rust all the way" },
              ],
              multiSelect: false,
            },
          ],
        },
        rawOutput: {
          answers: [{ question: "Which UI tech should adroit-chat use?", chosen: ["Tauri + TS"] }],
        },
      }),
      update({
        sessionUpdate: "tool_call_update",
        toolCallId: "q-two",
        title: "Which platforms first?",
        kind: "think",
        status: "completed",
        rawInput: {
          questions: [
            {
              question: "Which platforms first?",
              header: "Platforms",
              options: [{ label: "macOS" }, { label: "Linux" }, { label: "Windows" }],
              multiSelect: true,
            },
            {
              question: "Ship a CLI too?",
              header: "CLI",
              options: [{ label: "Yes" }, { label: "No" }],
              multiSelect: false,
            },
          ],
        },
        rawOutput: {
          answers: [
            { question: "Which platforms first?", chosen: ["macOS", "Linux"] },
            { question: "Ship a CLI too?", chosen: [], text: "Later, once the window settles" },
          ],
        },
      }),
      update({
        sessionUpdate: "tool_call_update",
        toolCallId: "q-cancelled",
        title: "Which licence?",
        kind: "think",
        status: "cancelled",
        rawInput: {
          questions: [
            {
              question: "Which licence?",
              header: "Licence",
              options: [{ label: "MIT" }, { label: "Apache-2.0" }],
              multiSelect: false,
            },
          ],
        },
      }),
      { type: "say", text: "Set up with Tauri for macOS and Linux." },
      { type: "stop" },
    ],
  },
  {
    id: "reads",
    title: "Reads by file type",
    description:
      "Reads as acp-adapter reports Claude Code's Read: Markdown rendered with its code to switch to, an SVG as an image beside its code, part of a source file saying which lines it holds, and an image.",
    steps: turn("Look over the README, the icon, the session code and the screenshot.", [
      readFile("README.md", [
        "# Session store",
        "",
        "Keeps each user's session between requests.",
        "",
        "- **In memory** while developing",
        "- **IndexedDB** in the browser",
        "",
        "```ts",
        'const store = open("sessions");',
        "```",
      ]),
      readFile("assets/icon.svg", [
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64">',
        '  <rect width="64" height="64" rx="14" fill="#3b82f6"/>',
        '  <circle cx="32" cy="32" r="14" fill="#fff"/>',
        "</svg>",
      ]),
      readFile(
        "src/server/session.ts",
        [
          "export function setSession(res: Response, id: string) {",
          '  res.cookie("sid", id, { httpOnly: true, sameSite: "lax" });',
          "}",
        ],
        { offset: 40, limit: 3 },
      ),
      {
        type: "tool",
        title: "Read /work/app/docs/shot.png",
        kind: "read",
        input: { file_path: "/work/app/docs/shot.png" },
        rawOutput: [
          { type: "image", source: { type: "base64", media_type: "image/png", data: PNG } },
        ],
        ms: 250,
      },
      {
        type: "say",
        text: "The README, the icon and the session code agree on the cookie's name.",
      },
    ]),
  },
  {
    id: "tool-kinds",
    title: "Tools by kind",
    description:
      "Claude Code's well-known tools, each drawn from its kind and its input: reads, searches, edits known only by their input, a fetch, a subagent's prompt, a move and an unknown tool.",
    steps: turn("Tidy the session code and check the docs.", [
      {
        type: "tool",
        title: "Read /work/app/src/server/session.ts",
        kind: "read",
        input: { file_path: "/work/app/src/server/session.ts", offset: 40, limit: 30 },
        output:
          '40  export function setSession(res: Response, id: string) {\n41    res.cookie("sid", id, { httpOnly: true });\n42  }',
        ms: 250,
      },
      {
        type: "tool",
        title: "Search for `res.cookie`",
        kind: "search",
        input: {
          pattern: "res\\.cookie",
          path: "/work/app/src",
          glob: "*.ts",
          output_mode: "content",
          "-n": true,
        },
        output: 'src/server/session.ts:41:    res.cookie("sid", id, { httpOnly: true });',
        ms: 300,
      },
      {
        type: "tool",
        title: "Find **/*.test.ts",
        kind: "search",
        input: { pattern: "**/*.test.ts" },
        output: "src/server/session.test.ts\nsrc/server/login.test.ts",
        ms: 200,
      },
      {
        type: "tool",
        title: "Edit /work/app/src/server/session.ts",
        kind: "edit",
        input: {
          file_path: "/work/app/src/server/session.ts",
          old_string: '  res.cookie("sid", id, { httpOnly: true });',
          new_string: '  res.cookie("sid", id, { httpOnly: true, sameSite: "lax" });',
        },
        ms: 300,
      },
      {
        type: "tool",
        title: "Edit /work/app/src/config.ts",
        kind: "edit",
        input: {
          file_path: "/work/app/src/config.ts",
          edits: [
            { old_string: "SESSION_TTL = 3600", new_string: "SESSION_TTL = 7200" },
            { old_string: "SECURE = false", new_string: "SECURE = true" },
          ],
        },
        ms: 300,
      },
      {
        type: "tool",
        title: "Write /work/app/src/server/cookies.ts",
        kind: "edit",
        input: {
          file_path: "/work/app/src/server/cookies.ts",
          content: 'export const SESSION_COOKIE = "sid";\nexport const SAME_SITE = "lax";\n',
        },
        ms: 300,
      },
      {
        type: "tool",
        title: "Fetch https://expressjs.com/en/api.html",
        kind: "fetch",
        input: { url: "https://expressjs.com/en/api.html", prompt: "What does res.cookie take?" },
        output: "res.cookie(name, value [, options]) sets cookie name to value.",
        ms: 400,
      },
      {
        type: "tool",
        title: "Check the other cookies",
        kind: "think",
        input: {
          description: "Check the other cookies",
          subagent_type: "general-purpose",
          prompt: "List every cookie the server sets and whether it has sameSite.",
        },
        output: "Only `sid` is set, now with sameSite.",
        ms: 400,
      },
      {
        type: "tool",
        title: "Move the old helper",
        kind: "move",
        input: {
          source: "/work/app/src/util/cookie.ts",
          destination: "/work/app/src/server/cookie-old.ts",
        },
        ms: 200,
      },
      {
        type: "tool",
        title: "mcp__github__create_issue",
        kind: "other",
        input: { owner: "acme", repo: "app", title: "Session cookie lacks sameSite", draft: false },
        output: '{"number":42,"url":"https://github.com/acme/app/issues/42"}',
        ms: 300,
      },
      {
        type: "say",
        text: "The session cookie is now `sameSite: lax`, and an issue tracks the rest.",
      },
    ]),
  },
];

/** One reply with raw HTML, a remote image, math and a diagram, to compare Markdown policies. */
export const MARKDOWN_SAMPLE: Scenario = {
  id: "markdown-sample",
  title: "Markdown an agent wrote",
  description:
    "Raw HTML, a remote image, math, a quote and a diagram in one reply, to a prompt that quotes.",
  steps: turn("> You said you can render Markdown.\n\nShow me what you can render.", [
    {
      type: "say",
      text: [
        'Raw HTML: <kbd>Ctrl</kbd>+<kbd>C</kbd>, and a <span style="color:red;font-size:30px">styled span</span>.',
        "",
        "> A quote, at the text's edge.",
        "",
        "<details><summary>A details block</summary>Hidden text.</details>",
        "",
        "A remote image: ![tracking pixel](https://example.com/pixel.png?leak=secret)",
        "",
        "Shell variables: echo $HOME/$USER, and a formula: $e^{i\\pi} + 1 = 0$.",
        "",
        "```mermaid",
        "graph LR",
        "  A[Prompt] --> B[Agent] --> C[Transcript]",
        "```",
      ].join("\n"),
    },
  ]),
};

/** Tool calls whose input and output a host may want drawn its own way. */
export const TOOL_SAMPLE: Scenario = {
  id: "tool-sample",
  title: "Tools a host renders its own way",
  description: "A web fetch that returns Markdown, a query in SQL, and numbers for a chart.",
  steps: turn("Look up the deploy docs and last week's numbers.", [
    {
      type: "tool",
      title: "Fetch https://docs.example.com/deploy",
      kind: "fetch",
      input: { url: "https://docs.example.com/deploy" },
      output:
        "# Deploying\n\nRun `make deploy` from a clean checkout.\n\n- Staging deploys on every merge\n- Production deploys on a tag",
    },
    {
      type: "tool",
      title: "Build the weekly query",
      kind: "other",
      input: { table: "deploys", range: "7d" },
      output:
        "SELECT day, count(*) AS deploys\nFROM deploys\nWHERE day > now() - interval '7 days'\nGROUP BY day ORDER BY day;",
    },
    {
      type: "tool",
      title: "Chart deploys per day",
      kind: "other",
      input: { series: [3, 5, 2, 6, 4, 1, 5] },
      output: "[3,5,2,6,4,1,5]",
    },
    { type: "say", text: "Deploys follow the docs above; last week averaged four a day." },
  ]),
};

/** A session with an agent that speaks ACP v1, through acp-adapter or not. */
export interface V1Scenario extends Scenario {
  /** Whether the agent side speaks acp-adapter's extensions. */
  extensions: boolean;
}

const upgrade: Step[] = [
  { type: "send", text: "Upgrade every dependency and fix what breaks." },
  { type: "start" },
  { type: "say", text: "Upgrading the dependencies one by one." },
  run(
    "npm outdated",
    "List outdated packages",
    "Package  Current  Latest\nreact    18.3.1   19.2.0",
  ),
  { type: "send", text: "Also update the README badges when you're done." },
  { type: "send", text: "Then write a short summary of what changed." },
  {
    type: "tool",
    title: "`npm install react@19`",
    kind: "execute",
    input: { command: "npm install react@19" },
    open: true,
  },
];

export const V1_SCENARIOS: V1Scenario[] = [
  {
    id: "v1-adapter-queue",
    title: "ACP v1 through acp-adapter: prompts queued",
    description:
      "Prompts sent during a turn are queued by acp-adapter to go next; each can be sent now, held until the turn ends, or removed.",
    extensions: true,
    steps: upgrade,
  },
  {
    id: "v1-plain-queue",
    title: "ACP v1 without extensions: prompts held here",
    description: "A plain v1 agent takes one prompt at a time; the Chat holds the rest.",
    extensions: false,
    steps: upgrade,
  },
  {
    id: "v1-thought-tally",
    title: "ACP v1 through acp-adapter: thought tallies",
    description: "An agent that thinks without saying what is told by how many tokens it thought.",
    extensions: true,
    steps: [
      { type: "send", text: "Refactor the parser into smaller functions." },
      { type: "start" },
      ...[120, 840, 2310].map(
        (n): Step =>
          update({
            sessionUpdate: "agent_thought_chunk",
            messageId: "tally",
            // acp-adapter once wrote the count as the thought's text too.
            content: { type: "text", text: `Thought for ${n} tokens.` },
            _meta: { acpAdapter: { thinkingTokens: n } },
          }),
      ),
      read("src/parser.ts"),
      {
        type: "say",
        text: "The parser splits cleanly into `tokenize`, `parseExpression` and `parseStatement`.",
      },
      { type: "stop", usage: usage(9_100, 2_400) },
    ],
  },
  {
    id: "v1-thinking-tokens",
    title: "ACP v1 through acp-adapter: a turn's thinking tokens",
    description:
      "acp-adapter counts the tokens a turn thought with its usage; the count shows under the turn's reply.",
    extensions: true,
    steps: [
      { type: "send", text: "Why does the cache miss after a reload?" },
      { type: "start" },
      {
        type: "say",
        text: "The store is persisted without its expiry, so a reload restores an entry that already expired.",
      },
      update({
        sessionUpdate: "usage_update",
        used: 18_400,
        size: 200_000,
        _meta: { acpAdapter: { thinkingTokens: 640 } },
      }),
      { type: "stop", usage: usage(6_200, 310) },
    ],
  },
];
