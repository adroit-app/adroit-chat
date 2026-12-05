/** A place in a file the Chat shows, for the host to open. */
export interface Location {
  /** The path as written. */
  path: string;
  /** The path resolved against the session's folder, when it can be. */
  absolutePath?: string;
  line?: number;
  column?: number;
}

/** `path` with `.` and `..` resolved, as a POSIX path. */
function normalize(path: string): string {
  const parts: string[] = [];
  for (const part of path.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") parts.pop();
    else parts.push(part);
  }
  return `/${parts.join("/")}`;
}

/**
 * The location `written` names: a path, optionally `:line` and `:column`
 * after it, or a `file://` URL; resolved against `cwd` when it is relative.
 */
export function parseLocation(written: string, cwd: string | null): Location | null {
  let text = written.trim();
  if (text === "") return null;
  if (text.startsWith("file://")) {
    try {
      text = decodeURIComponent(new URL(text).pathname);
    } catch {
      return null;
    }
  }
  const match = /^(.*?)(?::(\d+))?(?::(\d+))?$/.exec(text);
  const path = match?.[1] ?? text;
  if (path === "") return null;
  const location: Location = { path };
  if (path.startsWith("/")) location.absolutePath = normalize(path);
  else if (cwd) location.absolutePath = normalize(`${cwd}/${path}`);
  if (match?.[2]) location.line = Number(match[2]);
  if (match?.[3]) location.column = Number(match[3]);
  return location;
}

/** Extensions of files an agent names, for telling a file name from other code. */
const EXTENSIONS = new Set(
  (
    "ts tsx js jsx mjs cjs rs py rb go java kt swift c h cc cpp hpp cs php lua sh bash zsh fish " +
    "md mdx txt json jsonc toml yaml yml xml html css scss sass less vue svelte sql proto nix " +
    "lock ini cfg conf env gradle csv tsv svg"
  ).split(" "),
);

/**
 * Whether inline `code` in an agent's reply names a file under the session's
 * folder: a relative path, or an absolute one inside `cwd`, with a known
 * extension, and nothing a path does not hold (spaces, calls, schemes).
 * Conservative: an identifier such as `res.cookie` is left alone.
 */
export function looksLikePath(code: string, cwd: string | null): boolean {
  if (!/^[\w./@-]+(?::\d+(?::\d+)?)?$/.test(code)) return false;
  if (code.startsWith("-") || code.startsWith("@") || code.includes("@")) return false;
  const location = parseLocation(code, cwd);
  if (!location) return false;
  const name = location.path.split("/").pop() ?? "";
  const dot = name.lastIndexOf(".");
  if (dot <= 0 && !/^(Makefile|Dockerfile|justfile|LICENSE)$/.test(name)) return false;
  if (dot > 0 && !EXTENSIONS.has(name.slice(dot + 1).toLowerCase())) return false;
  if (!/[A-Za-z]/.test(name.slice(0, dot > 0 ? dot : undefined))) return false;
  if (!cwd || !location.absolutePath) return !location.path.startsWith("/");
  const root = cwd.endsWith("/") ? cwd : `${cwd}/`;
  return location.absolutePath.startsWith(root);
}

/**
 * What a link in the Chat's Markdown points at: a file to open, a web or
 * mail link to open elsewhere, or neither (a link within the page, or any
 * other scheme).
 */
export function linkTarget(
  href: string,
  cwd: string | null,
): { type: "location"; location: Location } | { type: "link"; url: string } | null {
  if (/^(https?|mailto):/i.test(href)) return { type: "link", url: href };
  if (href.startsWith("#")) return null;
  if (/^[a-z][a-z0-9+.-]*:/i.test(href) && !href.startsWith("file:")) return null;
  const location = parseLocation(href, cwd);
  return location ? { type: "location", location } : null;
}
