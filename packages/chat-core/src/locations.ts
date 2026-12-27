/** A place in a file the Chat shows, for the host to open. */
export interface Location {
  /** The path as written. */
  path: string;
  /** The path resolved against the session's folder, when it can be. */
  absolutePath?: string;
  line?: number;
  column?: number;
}

/**
 * The root a Windows path starts at: its drive (`C:`) or its share
 * (`\\server\share`), as written out, and the length it takes in `path`.
 */
function windowsRoot(path: string): { name: string; length: number } | null {
  const drive = /^[A-Za-z]:(?=[\\/]|$)/.exec(path);
  if (drive) return { name: drive[0].toUpperCase(), length: drive[0].length };
  const share = /^[\\/]{2}([^\\/]+)[\\/]+([^\\/]+)/.exec(path);
  return share ? { name: `\\\\${share[1]}\\${share[2]}`, length: share[0].length } : null;
}

/** Whether `path` is absolute, on POSIX or on Windows. */
function isAbsolute(path: string): boolean {
  return path.startsWith("/") || windowsRoot(path) !== null;
}

/**
 * `path`, which is absolute, with `.` and `..` resolved: a POSIX path, or a
 * Windows one with backslashes after its drive or share.
 */
function normalize(path: string): string {
  const root = windowsRoot(path);
  const parts: string[] = [];
  for (const part of path.slice(root?.length ?? 0).split(root ? /[\\/]/ : "/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") parts.pop();
    else parts.push(part);
  }
  return root ? `${root.name}\\${parts.join("\\")}` : `/${parts.join("/")}`;
}

/** `path`, with no line after it, resolved against `folder` when it is relative; undefined when it cannot be. */
export function resolvePath(path: string, folder: string | null): string | undefined {
  if (isAbsolute(path)) return normalize(path);
  return folder ? normalize(`${folder}/${path}`) : undefined;
}

/** `path` with its percent-encoding undone; as written when it is not percent-encoded. */
function decoded(path: string): string {
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
}

/** The location `text` names, its path read by `read` once its line and column are off it. */
function locate(
  text: string,
  cwd: string | null,
  read: (path: string) => string = (path) => path,
): Location | null {
  const match = /^(.*?)(?::(\d+))?(?::(\d+))?$/.exec(text);
  const path = read(match?.[1] ?? text);
  if (path === "") return null;
  const location: Location = { path };
  const absolutePath = resolvePath(path, cwd);
  if (absolutePath) location.absolutePath = absolutePath;
  if (match?.[2]) location.line = Number(match[2]);
  if (match?.[3]) location.column = Number(match[3]);
  return location;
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
      // A file URL names a file on a Windows drive as `/C:/…`, and one on a share by its host.
      const url = new URL(text);
      const path = decodeURIComponent(url.pathname);
      text =
        url.hostname && url.hostname !== "localhost"
          ? `//${url.hostname}${path}`
          : path.replace(/^\/(?=[A-Za-z]:\/)/, "");
    } catch {
      return null;
    }
  }
  return locate(text, cwd);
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
  if (!/^(?:[A-Za-z]:)?[\w./\\@-]+(?::\d+(?::\d+)?)?$/.test(code)) return false;
  if (code.startsWith("-") || code.startsWith("@") || code.includes("@")) return false;
  // A backslash names a file in a POSIX folder too, but no agent means one by it.
  if (code.includes("\\") && !(cwd && windowsRoot(cwd))) return false;
  const location = parseLocation(code, cwd);
  if (!location) return false;
  const name = location.path.split(/[\\/]/).pop() ?? "";
  const dot = name.lastIndexOf(".");
  if (dot <= 0 && !/^(Makefile|Dockerfile|justfile|LICENSE)$/.test(name)) return false;
  if (dot > 0 && !EXTENSIONS.has(name.slice(dot + 1).toLowerCase())) return false;
  if (!/[A-Za-z]/.test(name.slice(0, dot > 0 ? dot : undefined))) return false;
  if (!cwd || !location.absolutePath) return !isAbsolute(location.path);
  const folder = normalize(cwd);
  const separator = windowsRoot(folder) ? "\\" : "/";
  const root = folder.endsWith(separator) ? folder : `${folder}${separator}`;
  return location.absolutePath.startsWith(root);
}

/** What a link in the Chat's Markdown points at. */
export type LinkTarget =
  | {
      type: "location";
      location: Location;
      /**
       * The files the link names instead where they are there, a `#` or a
       * `%20` in it being part of the name: the longest name first.
       */
      named?: Location[];
    }
  | { type: "link"; url: string };

/** `location` at the line a `fragment` such as `L10`, `L10C4` or `L10-L20` names, if it names one. */
function atFragment(location: Location, fragment: string): Location {
  const match = /^L(\d+)(?:C(\d+))?(?:-L?\d+(?:C\d+)?)?$/.exec(fragment);
  if (!match) return location;
  const place: Location = { ...location, line: Number(match[1]) };
  if (match[2]) place.column = Number(match[2]);
  return place;
}

/**
 * What a link in the Chat's Markdown points at: a file to open, a web or
 * mail link to open elsewhere, or neither (a link within the page, or any
 * other scheme). A path in a link is a URL's, so it is percent-decoded, and
 * a fragment after it is a place in the file.
 */
export function linkTarget(href: string, cwd: string | null): LinkTarget | null {
  if (/^(https?|mailto):/i.test(href)) return { type: "link", url: href };
  if (href.startsWith("#")) return null;
  // A drive letter is not a scheme.
  const scheme = /^[a-z][a-z0-9+.-]*:/i.test(href) && windowsRoot(href) === null;
  if (scheme && !href.startsWith("file:")) return null;
  const read = (text: string): Location | null =>
    text.startsWith("file:")
      ? parseLocation(text.replaceAll("#", "%23"), cwd)
      : locate(text, cwd, decoded);
  const written = href.trim();
  const parts = written.split("#");
  const [file, ...longer] = parts.map((_, n) => {
    const text = parts.slice(0, n + 1).join("#");
    const fragment = parts.slice(n + 1).join("#");
    const location = read(text);
    // The renderer hands over a `file:` URL as its decoded path, which looks
    // the same as an absolute path still encoded, so either may be meant.
    const asIs = isAbsolute(text) && decoded(text) !== text ? locate(text, cwd) : null;
    return {
      location: location && atFragment(location, fragment),
      asIs: asIs && atFragment(asIs, fragment),
    };
  });
  if (!file?.location) return null;
  const named = [...longer.reverse().flatMap((l) => [l.asIs, l.location]), file.asIs].filter(
    (l) => l !== null,
  );
  return {
    type: "location",
    location: file.location,
    ...(named.length > 0 ? { named } : {}),
  };
}
