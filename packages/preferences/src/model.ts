/** The user's settings, as `settings.json` holds them. */
export type Settings = Record<string, unknown>;

/** A value in the settings that does not hold, as the host found it. */
export interface Problem {
  /** A JSON Pointer to the value; "" for the whole file. */
  path: string;
  message: string;
}

interface Base {
  path: string[];
  label: string;
  description?: string;
}

/** One setting the window shows, by how it is edited. */
export type Field =
  | (Base & {
      kind: "choice";
      options: Array<{ value: string; label: string }>;
      default: string | undefined;
    })
  | (Base & { kind: "toggle"; default: boolean })
  | (Base & { kind: "scale"; default: number; min: number; max: number; step: number })
  | (Base & { kind: "text"; placeholder: string })
  | (Base & {
      kind: "number";
      default: number;
      min: number;
      max: number;
      step: number;
      unit: string;
    })
  | (Base & { kind: "keys"; action: "send" | "newline" | "steer" | "stop" });

export interface Section {
  id: string;
  title: string;
  fields: Field[];
}

const choice = (
  path: string[],
  label: string,
  options: Array<[string, string]>,
  fallback: string | undefined,
  description?: string,
): Field => ({
  kind: "choice",
  path,
  label,
  options: options.map(([value, text]) => ({ value, label: text })),
  default: fallback,
  ...(description ? { description } : {}),
});

const toggle = (path: string[], label: string, fallback: boolean, description?: string): Field => ({
  kind: "toggle",
  path,
  label,
  default: fallback,
  ...(description ? { description } : {}),
});

/** The settings, in the sections the window lists them in. */
export const SECTIONS: Section[] = [
  {
    id: "general",
    title: "General",
    fields: [
      choice(
        ["defaultAgent"],
        "Default agent",
        [
          ["", "None: say how to start one"],
          ["claude", "Claude Code"],
          ["codex", "Codex"],
          ["gemini", "Gemini CLI"],
          ["opencode", "OpenCode"],
          ["goose", "Goose"],
          ["qwen", "Qwen Code"],
          ["pi", "Pi"],
        ],
        "",
        "What adroit-chat runs when started from a terminal with no agent named.",
      ),
    ],
  },
  {
    id: "appearance",
    title: "Appearance",
    fields: [
      choice(
        ["theme"],
        "Theme",
        [
          ["system", "System"],
          ["light", "Light"],
          ["dark", "Dark"],
        ],
        "system",
      ),
      {
        kind: "scale",
        path: ["fontScale"],
        label: "Text size",
        description: "View's Zoom In and Zoom Out move it too.",
        default: 1,
        min: 0.5,
        max: 2,
        step: 0.1,
      },
    ],
  },
  {
    id: "keys",
    title: "Keys",
    fields: [
      { kind: "keys", path: ["keymap", "send"], action: "send", label: "Send" },
      {
        kind: "keys",
        path: ["keymap", "steer"],
        action: "steer",
        label: "Send now",
        description: "Stops the work running and sends at once.",
      },
      { kind: "keys", path: ["keymap", "newline"], action: "newline", label: "New line" },
      {
        kind: "keys",
        path: ["keymap", "stop"],
        action: "stop",
        label: "Stop",
        description: "Copies instead while text is selected.",
      },
    ],
  },
  {
    id: "chat",
    title: "Chat",
    fields: [
      toggle(["foldThinking"], "Fold thinking", false, "The agent's thinking starts folded."),
      choice(
        ["toolWrap"],
        "Long lines in tools",
        [
          ["wrap", "Wrap"],
          ["scroll", "Scroll"],
        ],
        "wrap",
      ),
      toggle(
        ["linkifyPaths"],
        "Open paths in replies",
        true,
        "Inline code naming a file in the session's folder opens it.",
      ),
      toggle(["completion", "paths"], "Complete paths after @", true),
      choice(
        ["completion", "hiddenFiles"],
        "Hidden files after @",
        [
          ["typed", "Once a dot is typed"],
          ["always", "Always"],
        ],
        "typed",
        "Files and folders whose names start with a dot.",
      ),
    ],
  },
  {
    id: "markdown",
    title: "Markdown",
    fields: [
      choice(
        ["markdown", "rawHtml"],
        "Raw HTML",
        [
          ["escape", "Show as text"],
          ["filter", "Allow safe tags"],
          ["allow", "Allow"],
        ],
        "escape",
      ),
      choice(
        ["markdown", "remoteImages"],
        "Web images",
        [
          ["block", "Don't load"],
          ["load", "Load"],
        ],
        "block",
        "Loading one tells its server you read the message.",
      ),
      choice(
        ["markdown", "localImages"],
        "Local images",
        [
          ["block", "Don't show"],
          ["defer", "Show"],
        ],
        "defer",
      ),
      choice(
        ["markdown", "highlight"],
        "Code colouring",
        [
          ["off", "Off"],
          ["common", "Common languages"],
          ["all", "Every language"],
        ],
        "common",
      ),
      toggle(["markdown", "math"], "Math", false),
      toggle(["markdown", "mermaid"], "Diagrams", true),
      toggle(["markdown", "svg"], "SVG blocks as images", true),
      toggle(["markdown", "htmlEmbed"], "HTML embeds", false),
    ],
  },
  {
    id: "images",
    title: "Images",
    fields: [
      {
        kind: "number",
        path: ["images", "maxDimension"],
        label: "Largest side sent",
        description: "An attached image larger than this is scaled down before it is sent.",
        default: 1568,
        min: 256,
        max: 8192,
        step: 1,
        unit: "px",
      },
    ],
  },
  {
    id: "agents",
    title: "Agents",
    fields: [
      {
        kind: "text",
        path: ["claude", "model"],
        label: "Claude Code's model",
        placeholder: "Claude Code's own default",
        description: "Takes effect in the next window; --model still wins.",
      },
      choice(
        ["claude", "permissionMode"],
        "Claude Code's permissions",
        [
          ["", "Claude Code's own settings"],
          ["default", "Ask"],
          ["acceptEdits", "Accept edits"],
          ["plan", "Plan only"],
          ["bypassPermissions", "Never ask"],
        ],
        "",
        "Takes effect in the next window.",
      ),
      {
        kind: "text",
        path: ["codex", "model"],
        label: "Codex's model",
        placeholder: "Codex's own configuration",
        description: "Takes effect in the next window; --model still wins.",
      },
    ],
  },
];

const isObject = (value: unknown): value is Settings =>
  value !== null && typeof value === "object" && !Array.isArray(value);

/** The value at `path` in `settings`; undefined where there is none. */
export function settingAt(settings: Settings, path: string[]): unknown {
  let at: unknown = settings;
  for (const key of path) {
    if (!isObject(at)) return undefined;
    at = at[key];
  }
  return at;
}

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/**
 * `settings` with `value` at `path`. A value that is the default, or none,
 * is taken out, with any object that leaves empty, so the file holds only
 * what the user chose.
 */
export function withSetting(
  settings: Settings,
  path: string[],
  value: unknown,
  fallback: unknown,
): Settings {
  const remove = value === undefined || value === "" || same(value, fallback);
  const write = (at: Settings, depth: number): Settings => {
    const key = path[depth] as string;
    const next = { ...at };
    if (depth === path.length - 1) {
      if (remove) delete next[key];
      else next[key] = value;
      return next;
    }
    const inner = write(isObject(at[key]) ? at[key] : {}, depth + 1);
    if (Object.keys(inner).length === 0) delete next[key];
    else next[key] = inner;
    return next;
  };
  return write(settings, 0);
}

/** The problems in the setting at `path`, or in anything inside it. */
export function problemsAt(problems: Problem[], path: string[]): Problem[] {
  const pointer = `/${path.join("/")}`;
  return problems.filter((p) => p.path === pointer || p.path.startsWith(`${pointer}/`));
}
