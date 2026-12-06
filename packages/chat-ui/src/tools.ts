import {
  type AskedQuestions,
  type AskEntry,
  askedQuestions,
  type ContentOf,
  type ToolEntry,
  textOf,
  toolDiffs,
  toolInput,
  unifiedDiff,
} from "@adroit-app/chat-core";
import { base64Utf8 } from "./markdown/picture.ts";
import type { MarkdownPolicy } from "./markdown/render.ts";
import { fileName, languageOfPath, numberedLines, readBlocks, unfenced } from "./read.ts";

/** A tool call as a renderer sees it: the call the agent reported, and its text. */
export interface ToolCallView {
  /** The tool call: its ACP kind, title, status, content, locations and raw input and output. */
  call: Readonly<ToolEntry>;
  /** What it was given, as text: its command, or its input as JSON; null when given nothing. */
  inputText: string | null;
  /** What it gave back, as text: its text content, or its raw output; null when nothing. */
  outputText: string | null;
  /** The ask the Chat answered for this call, such as the form of a question it asked; none when none. */
  ask: AskEntry | null;
}

/** One labelled value, as a short row. */
export interface Field {
  label: string;
  value: string;
  /** How the value reads: a file path, code, a URL, or text (the default). */
  as?: "path" | "code" | "url";
}

/**
 * How one part of a tool call is drawn. `text`, where a variant takes it,
 * draws that instead of the part's own text.
 */
export type Rendering =
  /** As plain text, coloured by nothing. */
  | { as: "plain"; text?: string }
  /** As code in `language`, as highlight.js names it. */
  | { as: "code"; language: string; text?: string }
  /** As JSON, laid out when it parses, plain when it does not. */
  | { as: "json"; text?: string }
  /** As Markdown, under the Chat's policy with `options` over it. */
  | { as: "markdown"; options?: Partial<MarkdownPolicy>; text?: string }
  /** As a unified diff. */
  | { as: "diff"; text?: string }
  /** As labelled rows. */
  | { as: "fields"; fields: Field[] }
  /** As the form questions were asked in, read only: each with its options, the chosen checked. */
  | ({ as: "answers" } & AskedQuestions)
  /** As several renderings, one under another. */
  | { as: "group"; parts: Rendering[] }
  /** As one of several renderings the user switches between, the first shown first. */
  | { as: "views"; views: Array<{ label: string; rendering: Rendering }> }
  /** As images, each opening on its own on a click. */
  | { as: "images"; images: ToolImage[] }
  /** Not at all. */
  | { as: "none" }
  /** As an element the host built; the Chat only places it. */
  | { as: "element"; element: HTMLElement };

/** An image a tool gave back: its bytes, and its file when it has one. */
export interface ToolImage {
  /** Base64 of the image's bytes. */
  data: string;
  mimeType: string;
  name?: string;
  path?: string;
}

/** How a call's parts are drawn; a part left out is someone else's to choose. */
export type ToolRendering = { input?: Rendering; output?: Rendering };

/**
 * Chooses how a tool call's input and output are drawn. The Chat draws a
 * part it leaves out, or every part of a call it returns nothing for, as
 * `defaultToolRenderer` does.
 */
export type ToolRenderer = (view: ToolCallView) => ToolRendering | undefined | null;

/** What a part is drawn as, once settled. */
export type Drawn =
  | { as: "code"; language: string; text: string }
  | { as: "markdown"; text: string; options: Partial<MarkdownPolicy> }
  | { as: "fields"; fields: Field[] }
  | ({ as: "answers" } & AskedQuestions)
  | { as: "group"; parts: Drawn[] }
  | { as: "views"; views: Array<{ label: string; drawn: Drawn }> }
  | { as: "images"; images: ToolImage[] }
  | { as: "element"; element: HTMLElement };

export function viewOf(call: ToolEntry, ask: AskEntry | null = null): ToolCallView {
  const texts = call.content.flatMap((c) =>
    c.type === "content" ? [blockText((c as ContentOf<"content">).content)] : [],
  );
  const raw = call.rawOutput;
  const outputText =
    texts.length > 0
      ? texts.join("\n")
      : typeof raw === "string"
        ? raw
        : raw === undefined || raw === null
          ? null
          : JSON.stringify(raw);
  return {
    call,
    inputText: toolInput(call)?.text ?? null,
    outputText: outputText?.trim() ? outputText : null,
    ask,
  };
}

/**
 * `renderers` as one: each part is drawn as the first of them that chooses
 * for it.
 */
export function composeToolRenderers(...renderers: ToolRenderer[]): ToolRenderer {
  return (view) => {
    const chosen: ToolRendering = {};
    for (const renderer of renderers) {
      if (chosen.input && chosen.output) break;
      const r = renderer(view);
      if (!r) continue;
      chosen.input ??= r.input;
      chosen.output ??= r.output;
    }
    return chosen;
  };
}

/**
 * How `call`'s input and output are drawn: as `renderer` chooses, and as
 * `defaultToolRenderer` does for what it leaves out.
 */
export function drawnParts(
  call: ToolEntry,
  renderer: ToolRenderer | null | undefined,
  ask: AskEntry | null = null,
): { input: Drawn | null; output: Drawn | null } {
  const view = viewOf(call, ask);
  const chosen = composeToolRenderers(renderer ?? defaultToolRenderer, defaultToolRenderer)(view);
  return {
    input: settle(chosen?.input, view.inputText),
    output: settle(chosen?.output, view.outputText),
  };
}

function settle(rendering: Rendering | undefined, own: string | null): Drawn | null {
  switch (rendering?.as) {
    case "element":
    case "answers":
      return rendering;
    case "none":
      return null;
    case "fields":
      return rendering.fields.length > 0 ? { as: "fields", fields: rendering.fields } : null;
    case "group": {
      const parts = rendering.parts.flatMap((p) => settle(p, own) ?? []);
      return parts.length > 0 ? { as: "group", parts } : null;
    }
    case "views": {
      const views = rendering.views.flatMap((v) => {
        const drawn = settle(v.rendering, own);
        return drawn ? [{ label: v.label, drawn }] : [];
      });
      if (views.length === 0) return null;
      return views.length === 1 ? (views[0] as { drawn: Drawn }).drawn : { as: "views", views };
    }
    case "images":
      return rendering.images.length > 0 ? rendering : null;
  }
  const text = rendering?.text ?? own;
  if (text === null) return null;
  switch (rendering?.as) {
    case undefined:
    case "plain":
      return { as: "code", language: "plaintext", text };
    case "code":
      return { as: "code", language: rendering.language, text };
    case "diff":
      return { as: "code", language: "diff", text };
    case "markdown":
      return { as: "markdown", text, options: rendering.options ?? {} };
    case "json":
      try {
        return { as: "code", language: "json", text: JSON.stringify(JSON.parse(text), null, 2) };
      } catch {
        return { as: "code", language: "plaintext", text };
      }
  }
}

type Input = Record<string, unknown>;

function inputOf(call: Readonly<ToolEntry>): Input | null {
  const raw = call.rawInput;
  return raw !== null && typeof raw === "object" && !Array.isArray(raw) ? (raw as Input) : null;
}

function flat(value: unknown): value is string | number | boolean {
  return typeof value === "string" || typeof value === "number" || typeof value === "boolean";
}

function string(input: Input | null, ...keys: string[]): string | null {
  for (const key of keys) {
    const value = input?.[key];
    if (typeof value === "string" && value !== "") return value;
  }
  return null;
}

function count(input: Input | null, key: string): number | null {
  const value = input?.[key];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function field(label: string, value: string, as?: Field["as"]): Field {
  return as ? { label, value, as } : { label, value };
}

/** The fields `input` has besides `used`, and a JSON part for what is not flat. */
function rest(input: Input | null, used: readonly string[]): Rendering[] {
  if (!input) return [];
  const fields: Field[] = [];
  const nested: Input = {};
  for (const [key, value] of Object.entries(input)) {
    if (used.includes(key) || value === undefined || value === null) continue;
    if (flat(value)) fields.push(field(key, String(value)));
    else nested[key] = value;
  }
  const parts: Rendering[] = [];
  if (fields.length > 0) parts.push({ as: "fields", fields });
  if (Object.keys(nested).length > 0) {
    parts.push({ as: "code", language: "json", text: JSON.stringify(nested, null, 2) });
  }
  return parts;
}

/** `parts` as one rendering: fields side by side are joined, a single part stands alone. */
function together(...parts: Rendering[]): Rendering {
  const joined: Rendering[] = [];
  for (const part of parts) {
    const last = joined[joined.length - 1];
    if (part.as === "fields" && last?.as === "fields") {
      joined[joined.length - 1] = { as: "fields", fields: [...last.fields, ...part.fields] };
    } else {
      joined.push(part);
    }
  }
  if (joined.length === 0) return { as: "none" };
  return joined.length === 1 ? (joined[0] as Rendering) : { as: "group", parts: joined };
}

function at(path: string, line: number | null | undefined): string {
  return line != null ? `${path}:${line}` : path;
}

/** Questions asked of the user: each with its options, the chosen marked, and what was written. */
const questionRenderer: ToolRenderer = ({ call, ask }) => {
  const asked = askedQuestions(call, ask);
  if (!asked) return undefined;
  return { input: { as: "answers", ...asked }, output: { as: "none" } };
};

/** A command, whatever kind its call is, as shell. */
const commandRenderer: ToolRenderer = ({ call }) => {
  const block = toolInput(call);
  return block?.language === "sh"
    ? { input: { as: "code", language: "sh", text: block.text } }
    : undefined;
};

const EDIT_KEYS = ["file_path", "notebook_path", "old_string", "new_string", "edits", "content"];

/** An edit or a write: its file and its change, which ACP diff content shows when there is one. */
const editRenderer: ToolRenderer = ({ call }) => {
  const input = inputOf(call);
  const edits = input && ("old_string" in input || "new_string" in input || "edits" in input);
  if (call.toolKind !== "edit" && !edits) return undefined;
  if (toolDiffs(call).length > 0) return { input: { as: "none" } };
  const path = string(input, "file_path", "notebook_path", "path") ?? call.locations[0]?.path;
  const changes = Array.isArray(input?.edits) ? (input.edits as Input[]) : input ? [input] : [];
  const diff = changes
    .flatMap((change) => {
      const after = string(change, "new_string") ?? (change.new_string === "" ? "" : null);
      if (after !== null) return [unifiedDiff(string(change, "old_string") ?? "", after)];
      const written = change.content;
      return typeof written === "string" ? [unifiedDiff(null, written)] : [];
    })
    .filter((d) => d !== "")
    .join("\n");
  return {
    input: together(
      ...(path ? [fieldsOf([field("file", at(path, call.locations[0]?.line), "path")])] : []),
      ...rest(input, [...EDIT_KEYS, "path"]),
      ...(diff ? [{ as: "diff", text: diff } as const] : []),
    ),
  };
};

function fieldsOf(fields: Field[]): Rendering {
  return { as: "fields", fields };
}

/** A read: its file, at the line it starts from, and how many lines. */
const readRenderer: ToolRenderer = ({ call }) => {
  if (call.toolKind !== "read") return undefined;
  const input = inputOf(call);
  const location = call.locations[0];
  const path = string(input, "file_path", "notebook_path", "path") ?? location?.path;
  const offset = count(input, "offset");
  const limit = count(input, "limit");
  const fields: Field[] = [];
  if (path) fields.push(field("file", at(path, offset ?? location?.line), "path"));
  if (offset !== null && limit !== null)
    fields.push(field("lines", `${offset}–${offset + limit - 1}`));
  else if (limit !== null) fields.push(field("lines", `1–${limit}`));
  return {
    input: together(
      fieldsOf(fields),
      ...rest(input, ["file_path", "notebook_path", "path", "offset", "limit"]),
    ),
  };
};

/**
 * What a read gave back, drawn as its file: an image as the image, SVG as
 * an image beside its code, Markdown rendered beside its code, and other
 * text as code in the language its extension names, without the line
 * numbers the tool put before each line.
 *
 * A read of part of a file, by its offset or limit or by lines numbered from
 * past the first, says which lines it holds, as their numbers say. Its
 * Markdown opens on its code and its SVG is only code, since a fragment
 * rendered looks like the whole. One whose lines are not numbered cannot
 * say which lines it holds, so it is drawn as any output is, as is a read
 * that failed or whose file is not in what it gave back.
 */
const readOutputRenderer: ToolRenderer = ({ call }) => {
  if (call.toolKind !== "read" || call.status === "failed") return undefined;
  const input = inputOf(call);
  const path = string(input, "file_path", "notebook_path", "path") ?? call.locations[0]?.path;
  if (!path) return undefined;
  const name = fileName(path);
  const blocks = readBlocks(call.rawOutput);
  if (blocks.some((b) => b.type === "image")) {
    // Text beside an image, such as a page's caption or a warning, stays where it was said.
    const parts: Rendering[] = [];
    for (const block of blocks) {
      const last = parts[parts.length - 1];
      if (block.type === "text") parts.push({ as: "plain", text: block.text });
      else {
        const image = { data: block.data, mimeType: block.mimeType, name, path };
        if (last?.as === "images") last.images.push(image);
        else parts.push({ as: "images", images: [image] });
      }
    }
    return { output: parts.length === 1 ? (parts[0] as Rendering) : { as: "group", parts } };
  }
  const read = readText(call);
  if (read === null) return undefined;
  const numbered = numberedLines(read);
  const partial =
    count(input, "offset") !== null || count(input, "limit") !== null || (numbered?.first ?? 1) > 1;
  if (partial && !numbered) return undefined;
  const text = numbered?.text ?? read;
  const language = languageOfPath(path);
  const file = ((): Rendering => {
    const code: Rendering = { as: "code", language: language ?? "plaintext", text };
    if (language === "markdown") {
      const views = [
        { label: "Rendered", rendering: { as: "markdown", text } as Rendering },
        { label: "Code", rendering: code },
      ];
      return { as: "views", views: partial ? views.reverse() : views };
    }
    if (!partial && /\.svg$/i.test(path) && /<svg[\s>]/i.test(text)) {
      const image = { data: base64Utf8(text), mimeType: "image/svg+xml", name, path };
      return {
        as: "views",
        views: [
          { label: "Image", rendering: { as: "images", images: [image] } },
          { label: "Code", rendering: code },
        ],
      };
    }
    return code;
  })();
  if (!partial || !numbered) return { output: file };
  const last = numbered.first + text.split("\n").length - 1;
  const lines = last === numbered.first ? `line ${last}` : `lines ${numbered.first}–${last}`;
  return {
    output: {
      as: "group",
      parts: [fieldsOf([field("read", `${lines}, part of the file`)]), file],
    },
  };
};

/**
 * The text a read gave back: its raw output when that is text, as the
 * agent's tool gave it, or else its one text content when that is a
 * single fenced block, as an adapter that fences a file's text sends it.
 */
function readText(call: Readonly<ToolEntry>): string | null {
  const raw = call.rawOutput;
  if (typeof raw === "string") return raw;
  if (Array.isArray(raw) && raw.length > 0) {
    const texts = raw.map((b: unknown) =>
      b !== null && typeof b === "object" && (b as { type?: unknown }).type === "text"
        ? (b as { text?: unknown }).text
        : null,
    );
    if (texts.every((t): t is string => typeof t === "string")) return texts.join("\n");
  }
  const blocks = call.content.flatMap((c) =>
    c.type === "content" ? [(c as ContentOf<"content">).content] : [],
  );
  const only = blocks.length === 1 ? (blocks[0] as Block) : null;
  return only?.type === "text" ? unfenced(textOf([only])) : null;
}

/** A search: its pattern, where it looks, and its options. */
const searchRenderer: ToolRenderer = ({ call }) => {
  if (call.toolKind !== "search") return undefined;
  const input = inputOf(call);
  if (!input) return undefined;
  const fields: Field[] = [];
  const pattern = string(input, "pattern");
  const query = string(input, "query");
  const path = string(input, "path");
  const glob = string(input, "glob");
  if (pattern) fields.push(field("pattern", pattern, "code"));
  if (query) fields.push(field("query", query));
  if (path) fields.push(field("path", path, "path"));
  if (glob) fields.push(field("glob", glob, "code"));
  return {
    input: together(fieldsOf(fields), ...rest(input, ["pattern", "query", "path", "glob"])),
  };
};

/** A fetch: its URL, and the prompt or query it was given. */
const fetchRenderer: ToolRenderer = ({ call }) => {
  if (call.toolKind !== "fetch") return undefined;
  const input = inputOf(call);
  if (!input) return undefined;
  const fields: Field[] = [];
  const url = string(input, "url");
  if (url) fields.push(field("url", url, "url"));
  return { input: together(fieldsOf(fields), ...rest(input, ["url"])) };
};

/** Thinking and planning: what it was told, as text. */
const thinkRenderer: ToolRenderer = ({ call }) => {
  if (call.toolKind !== "think" && call.toolKind !== "switch_mode") return undefined;
  const input = inputOf(call);
  if (!input) return undefined;
  const texts: Rendering[] = [];
  for (const key of ["prompt", "thought", "text"]) {
    const text = string(input, key);
    if (text) texts.push({ as: "plain", text });
  }
  const plan = string(input, "plan");
  if (plan) texts.push({ as: "markdown", text: plan });
  const todos = Array.isArray(input.todos) ? (input.todos as Input[]) : null;
  if (todos) {
    const marks: Record<string, string> = { completed: "●", in_progress: "◐" };
    const lines = todos.map((t) => `${marks[String(t.status)] ?? "○"} ${String(t.content ?? "")}`);
    texts.push({ as: "plain", text: lines.join("\n") });
  }
  return {
    input: together(...rest(input, ["prompt", "thought", "text", "plan", "todos"]), ...texts),
  };
};

/** A move: where from and where to. */
const moveRenderer: ToolRenderer = ({ call }) => {
  if (call.toolKind !== "move") return undefined;
  const input = inputOf(call);
  const from = string(input, ...MOVE_FROM) ?? call.locations[0]?.path;
  const to = string(input, ...MOVE_TO) ?? call.locations[1]?.path;
  if (!from || !to) return undefined;
  return {
    input: together(
      fieldsOf([field("from", from, "path"), field("to", to, "path")]),
      ...rest(input, [...MOVE_FROM, ...MOVE_TO]),
    ),
  };
};

const MOVE_FROM = ["source", "from", "old_path", "source_path"];
const MOVE_TO = ["destination", "to", "new_path", "destination_path"];

/** A delete: the path it removes. */
const deleteRenderer: ToolRenderer = ({ call }) => {
  if (call.toolKind !== "delete") return undefined;
  const input = inputOf(call);
  const path = string(input, "path", "file_path") ?? call.locations[0]?.path;
  if (!path) return undefined;
  return {
    input: together(fieldsOf([field("path", path, "path")]), ...rest(input, ["path", "file_path"])),
  };
};

/** Any other input: flat as labelled rows, nested as JSON, text as it is. */
const otherInputRenderer: ToolRenderer = ({ call }) => {
  const raw = call.rawInput;
  if (raw === undefined || raw === null) return { input: { as: "none" } };
  if (typeof raw === "string") return { input: { as: "plain", text: raw } };
  const input = inputOf(call);
  if (!input) return { input: { as: "json" } };
  const values = Object.values(input).filter((v) => v !== undefined && v !== null);
  if (values.length === 0) return { input: { as: "none" } };
  if (values.every(flat)) return { input: together(...rest(input, [])) };
  return { input: { as: "code", language: "json", text: JSON.stringify(input, null, 2) } };
};

/** Output as JSON when it is a JSON object or list, and plain otherwise: never Markdown. */
const outputRenderer: ToolRenderer = ({ call, outputText }) => {
  if (outputText === null) return { output: { as: "none" } };
  // ACP: text in a text content block is CommonMark wherever it appears,
  // tool calls included; an embedded text resource is Markdown only by type.
  const blocks = call.content.flatMap((c) =>
    c.type === "content" ? [(c as ContentOf<"content">).content] : [],
  );
  if (blocks.length > 0) {
    const markdown = blocks.every(
      (b) => b.type === "text" || (b.type === "resource" && isMarkdown(resourceOf(b)?.mimeType)),
    );
    return { output: markdown ? { as: "markdown" } : { as: "plain" } };
  }
  try {
    const value: unknown = JSON.parse(outputText.trim());
    if (value !== null && typeof value === "object") return { output: { as: "json" } };
  } catch {
    // Not JSON: shown as the tool gave it.
  }
  return { output: { as: "plain" } };
};

/** The default renderers, one per kind of call, which a host can compose with its own. */
export const toolRenderers = {
  question: questionRenderer,
  command: commandRenderer,
  edit: editRenderer,
  read: readRenderer,
  search: searchRenderer,
  fetch: fetchRenderer,
  think: thinkRenderer,
  move: moveRenderer,
  delete: deleteRenderer,
  otherInput: otherInputRenderer,
  readOutput: readOutputRenderer,
  output: outputRenderer,
} satisfies Record<string, ToolRenderer>;

/**
 * How the Chat draws a call when its host does not choose: by the call's
 * ACP kind and what its input carries. A command is shell; an edit is its
 * file and its change; a read, a search, a fetch, a move or a delete are
 * their paths, patterns and URLs as labelled rows; thinking is its text.
 * Other input is labelled rows when flat and JSON when not; output is JSON
 * when it parses and plain otherwise.
 */
export const defaultToolRenderer: ToolRenderer = composeToolRenderers(
  ...Object.values(toolRenderers),
);

type Block = ContentOf<"content">["content"];

function resourceOf(block: Block): { text?: string; mimeType?: string | null } | null {
  return block.type === "resource"
    ? ((block as { resource?: { text?: string; mimeType?: string | null } }).resource ?? null)
    : null;
}

function isMarkdown(mimeType: string | null | undefined): boolean {
  return mimeType === "text/markdown" || mimeType === "text/x-markdown";
}

/** A content block's text: its own, or an embedded text resource's. */
function blockText(block: Block): string {
  return block.type === "resource" ? (resourceOf(block)?.text ?? "") : textOf([block]);
}
