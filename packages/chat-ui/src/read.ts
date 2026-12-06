/** highlight.js's names of languages, by a file's extension, lower case. */
const BY_EXTENSION: Record<string, string> = {
  ts: "typescript",
  tsx: "typescript",
  mts: "typescript",
  cts: "typescript",
  js: "javascript",
  jsx: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  rs: "rust",
  py: "python",
  rb: "ruby",
  go: "go",
  java: "java",
  kt: "kotlin",
  kts: "kotlin",
  swift: "swift",
  c: "c",
  h: "c",
  cc: "cpp",
  cpp: "cpp",
  cxx: "cpp",
  hpp: "cpp",
  hh: "cpp",
  cs: "csharp",
  php: "php",
  pl: "perl",
  lua: "lua",
  r: "r",
  sh: "bash",
  bash: "bash",
  zsh: "bash",
  json: "json",
  jsonc: "json",
  yaml: "yaml",
  yml: "yaml",
  toml: "ini",
  ini: "ini",
  cfg: "ini",
  xml: "xml",
  svg: "xml",
  html: "xml",
  htm: "xml",
  vue: "xml",
  svelte: "xml",
  css: "css",
  scss: "scss",
  less: "less",
  sql: "sql",
  graphql: "graphql",
  gql: "graphql",
  md: "markdown",
  markdown: "markdown",
  mdx: "markdown",
  diff: "diff",
  patch: "diff",
  nix: "nix",
  hs: "haskell",
  ex: "elixir",
  exs: "elixir",
  erl: "erlang",
  clj: "clojure",
  scala: "scala",
  dart: "dart",
  proto: "protobuf",
  vim: "vim",
};

/** highlight.js's names of languages, by a whole file name, for files named for their tool. */
const BY_NAME: Record<string, string> = {
  dockerfile: "dockerfile",
  makefile: "makefile",
  gnumakefile: "makefile",
};

/** The file name at the end of `path`. */
export function fileName(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

/** The language highlight.js highlights the file at `path` as; null for a type it does not know. */
export function languageOfPath(path: string): string | null {
  const name = fileName(path).toLowerCase();
  const byName = BY_NAME[name];
  if (byName) return byName;
  const dot = name.lastIndexOf(".");
  if (dot <= 0) return null;
  return BY_EXTENSION[name.slice(dot + 1)] ?? null;
}

const NUMBERED = /^ *(\d+)(?:\t|→)(.*)$/;
const REMINDER = /^\s*(?:<system-reminder>[\s\S]*?<\/system-reminder>\s*)*$/;

/**
 * A file's text as a read tool gave it, `cat -n` style, without the number
 * before each line: the number its first line has, and the text. The
 * numbers must run on from line to line, so text that only looks numbered
 * is left alone; reminders the tool adds after the file are not the file.
 * Null when the text is not numbered so.
 */
export function numberedLines(text: string): { first: number; text: string } | null {
  const lines = text.split("\n");
  const kept: string[] = [];
  let first: number | null = null;
  let i = 0;
  for (; i < lines.length; i++) {
    const match = NUMBERED.exec(lines[i] as string);
    if (!match) break;
    const n = Number(match[1]);
    if (first === null) first = n;
    else if (n !== first + kept.length) return null;
    kept.push(match[2] as string);
  }
  if (first === null || !REMINDER.test(lines.slice(i).join("\n"))) return null;
  return { first, text: kept.join("\n") };
}

/** The code of `text` when it is one fenced code block and nothing else; null otherwise. */
export function unfenced(text: string): string | null {
  const match = /^(`{3,})[^`\n]*\n([\s\S]*?)\n\1[ \t]*$/.exec(text.trim());
  return match ? (match[2] as string) : null;
}

/** A block of a read's raw output the Chat draws. */
export type ReadBlock =
  | { type: "text"; text: string }
  | { type: "image"; data: string; mimeType: string };

/**
 * A read's raw output as blocks, in order: its text, and its images as ACP's
 * image content or an image block as the Anthropic API spells it, which
 * Claude Code's Read returns and acp-adapter passes on as the raw output.
 */
export function readBlocks(raw: unknown): ReadBlock[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((block: unknown): ReadBlock[] => {
    if (block === null || typeof block !== "object") return [];
    const b = block as Record<string, unknown>;
    if (b.type === "text" && typeof b.text === "string") return [{ type: "text", text: b.text }];
    if (b.type !== "image") return [];
    if (typeof b.data === "string" && typeof b.mimeType === "string") {
      return [{ type: "image", data: b.data, mimeType: b.mimeType }];
    }
    const source = b.source as Record<string, unknown> | undefined;
    if (typeof source?.data === "string" && typeof source.media_type === "string") {
      return [{ type: "image", data: source.data, mimeType: source.media_type }];
    }
    return [];
  });
}
