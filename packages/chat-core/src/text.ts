import type { ContentBlock, ContentOf, Cost } from "./acp.ts";
import type { MentionMeta } from "./completion.ts";
import type { ContextUsage, ToolEntry } from "./state.ts";

/** What a message holds besides its text. */
export type Attachment =
  | { type: "image"; mimeType: string; data: string }
  | {
      type: "link";
      name: string;
      uri: string;
      /** How it is shown: the mention as it was written, or `@name`. */
      label: string;
    };

type Block<Tag extends string> = Extract<ContentBlock, { type: Tag }>;

/** The text of `blocks`, joined as they were sent. */
export function textOf(blocks: readonly ContentBlock[]): string {
  return blocks.map((b) => (b.type === "text" ? (b as Block<"text">).text : "")).join("");
}

/** What `blocks` carry besides their text. */
export function attachmentsOf(blocks: readonly ContentBlock[]): Attachment[] {
  return blocks.flatMap((b): Attachment[] => {
    switch (b.type) {
      case "image": {
        const image = b as Block<"image">;
        return [{ type: "image", mimeType: image.mimeType, data: image.data }];
      }
      case "resource_link": {
        const link = b as Block<"resource_link">;
        const name = link.title ?? link.name;
        return [{ type: "link", name, uri: link.uri, label: mentionOf(b) ?? `@${name}` }];
      }
      case "resource": {
        const { uri } = (b as Block<"resource">).resource;
        const name = uri.split("/").pop() || uri;
        return [{ type: "link", name, uri, label: mentionOf(b) ?? `@${name}` }];
      }
      default:
        return [];
    }
  });
}

/** The mention a block was sent for, as it was written, when the Chat marked it. */
function mentionOf(block: ContentBlock): string | undefined {
  const meta = (block as { _meta?: MentionMeta | null })._meta;
  const mention = meta?.adroitChat?.mention;
  return typeof mention === "string" ? mention : undefined;
}

/** A block of code and the language it is coloured as. */
export interface CodeBlock {
  as: "code";
  language: string;
  text: string;
}

/** The first line of `text` that holds anything, for a row too narrow for the rest. */
export function firstLine(text: string): string {
  return (
    text
      .split("\n")
      .map((l) => l.trim())
      .find((l) => l !== "") ?? ""
  );
}

/** Whether `text` is too long to show whole at first: more than a few lines, or a long paragraph. */
export function isLong(text: string): boolean {
  const trimmed = text.trimEnd();
  return trimmed.split("\n").length > 6 || [...trimmed].length > 600;
}

/** `text` cut to `chars` characters, marked when it was cut. */
export function cut(text: string, chars: number): string {
  const all = [...text];
  return all.length > chars ? `${all.slice(0, chars).join("")}…` : text;
}

/** Each field of `value` but those `skipped`, as its name and its value cut short, on one line. */
export function briefly(value: unknown, skipped: readonly string[] = []): string {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return "";
  return Object.entries(value)
    .filter(([name]) => !skipped.includes(name))
    .map(([name, v]) => {
      const shown =
        typeof v === "string"
          ? cut(v, 40)
          : Array.isArray(v)
            ? `[${v.length}]`
            : v !== null && typeof v === "object"
              ? "{…}"
              : String(v);
      return `${name.replaceAll("_", " ")} ${shown}`;
    })
    .join(", ");
}

/** A count of tokens as it is read at a glance. */
export function tokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(n);
}

export function money(cost: Cost): string {
  return cost.currency === "USD"
    ? `$${cost.amount.toFixed(2)}`
    : `${cost.amount.toFixed(2)} ${cost.currency}`;
}

/** How much of the context window is used, as a percentage; nothing when either is unknown. */
export function contextShare(context: ContextUsage): string {
  if (context.used === null || context.size === null || context.size <= 0) return "";
  return `${Math.round((context.used / context.size) * 100)}%`;
}

/** How full the context window is, from 0 to 1; none when either is unknown. */
export function contextFill(context: ContextUsage): number | null {
  if (context.used === null || context.size === null || context.size <= 0) return null;
  return Math.min(1, Math.max(0, context.used / context.size));
}

/** The fields of a tool's input that say what it runs or reads. */
const NAMED = ["command", "cmd", "file_path", "path", "pattern", "url", "query"] as const;

function commandOf(input: unknown): string | null {
  if (input === null || typeof input !== "object") return null;
  const record = input as Record<string, unknown>;
  const command = record.command ?? record.cmd;
  if (typeof command === "string") return command;
  if (Array.isArray(command) && command.every((c) => typeof c === "string")) {
    return command.join(" ");
  }
  return null;
}

/**
 * What a tool was given, as one line beside its title: what it runs or reads
 * when its input says, or else each field briefly; nothing when the title
 * already says as much.
 */
export function toolLine(tool: ToolEntry): string {
  const input = tool.rawInput;
  let line = commandOf(input);
  if (line === null && input !== null && typeof input === "object") {
    const record = input as Record<string, unknown>;
    const named = NAMED.map((n) => record[n]).find((v) => typeof v === "string");
    line = typeof named === "string" ? named : briefly(input, ["description"]);
  }
  if (!line) {
    const at = tool.locations[0];
    line = at ? (at.line != null ? `${at.path}:${at.line}` : at.path) : "";
  }
  if (line && tool.title.includes(line)) return "";
  return cut(line, 120);
}

/** What the agent said a call is for, when it said. */
export function toolNote(tool: ToolEntry): string | null {
  const input = tool.rawInput;
  if (input === null || typeof input !== "object") return null;
  const note = (input as Record<string, unknown>).description;
  return typeof note === "string" && note.trim() !== "" ? note.trim() : null;
}

/** What a tool was given, whole: the shell command it ran, or else its input as JSON. */
export function toolInput(tool: ToolEntry): CodeBlock | null {
  const command = commandOf(tool.rawInput);
  if (command !== null) {
    return { as: "code", language: "sh", text: command };
  }
  const input = tool.rawInput;
  if (input === undefined || input === null) return null;
  if (typeof input === "object" && Object.keys(input).length === 0) return null;
  if (typeof input === "string") return { as: "code", language: "plaintext", text: input };
  return { as: "code", language: "json", text: JSON.stringify(input, null, 2) };
}

/**
 * What a tool gave back, whole: laid out as JSON when it is a JSON object or
 * list, and plain otherwise. Never read as Markdown, which a tool's output is
 * not known to be, nor coloured by a language a highlighter would guess.
 */
export function toolOutput(tool: ToolEntry): CodeBlock | null {
  const texts = tool.content.flatMap((c) =>
    c.type === "content" ? [textOf([(c as ContentOf<"content">).content])] : [],
  );
  const raw = tool.rawOutput;
  const text =
    texts.length > 0
      ? texts.join("\n")
      : typeof raw === "string"
        ? raw
        : raw === undefined || raw === null
          ? ""
          : JSON.stringify(raw);
  if (text.trim() === "") return null;
  try {
    const value: unknown = JSON.parse(text.trim());
    if (value !== null && typeof value === "object") {
      return { as: "code", language: "json", text: JSON.stringify(value, null, 2) };
    }
  } catch {
    // Not JSON: shown as the tool gave it.
  }
  return { as: "code", language: "plaintext", text };
}

/** A change a tool made to files: what it touched, and its patch when the agent sent one. */
export interface DiffView {
  changes: Array<{ operation: string; path: string; oldPath: string | null }>;
  patch: string | null;
}

/** The changes `tool` reports making. */
export function toolDiffs(tool: ToolEntry): DiffView[] {
  return tool.content.flatMap((c): DiffView[] => {
    if (c.type !== "diff") return [];
    const diff = c as ContentOf<"diff">;
    return [
      {
        changes: diff.changes.map((change) => {
          const named = change as { operation: string; path?: string; oldPath?: string };
          return {
            operation: named.operation,
            path: named.path ?? "",
            oldPath: named.oldPath ?? null,
          };
        }),
        patch: diff.patch?.text ?? null,
      },
    ];
  });
}

/** The terminals `tool` shows. */
export function toolTerminals(tool: ToolEntry): string[] {
  return tool.content.flatMap((c) =>
    c.type === "terminal" ? [(c as ContentOf<"terminal">).terminalId] : [],
  );
}
