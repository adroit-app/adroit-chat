import { type Location, parseLocation, resolvePath } from "./locations.ts";
import type { ChatState, Transcript } from "./state.ts";
import { toolDiffs } from "./text.ts";

/**
 * What a host that can look at the session's files answers, so that a path
 * written in the Chat that names no file as written can still be opened.
 */
export interface FileFinder {
  /** Which of `paths`, all absolute, are there. */
  existing(paths: string[]): Promise<string[]>;
  /**
   * The files under the session's folder whose paths end with the segments
   * of `path`, a relative one, as absolute paths.
   */
  find(path: string): Promise<string[]>;
}

/** What the session's tool calls tell of the files the agent works on. */
export interface SessionFiles {
  /** The files the tool calls read, edited, deleted or moved, most recent first. */
  touched: string[];
  /** The folders the agent's tools ran in, most recent first. */
  workingFolders: string[];
}

const TOUCHING = new Set(["read", "edit", "delete", "move"]);

/** The input fields a file tool names its file by. */
const FILE_FIELDS = ["file_path", "notebook_path", "path"];

/** What the tool calls in `state`, and its subagents', tell of the files the agent works on. */
export function sessionFiles(state: ChatState, cwd: string | null): SessionFiles {
  const touched: string[] = [];
  const workingFolders: string[] = [];
  const transcripts: Transcript[] = [state, ...Object.values(state.subagents)];
  for (const transcript of transcripts) {
    for (const entry of [...transcript.entries].reverse()) {
      if (entry.kind !== "tool") continue;
      const input =
        entry.rawInput && typeof entry.rawInput === "object"
          ? (entry.rawInput as Record<string, unknown>)
          : {};
      const folder = typeof input.cwd === "string" ? input.cwd : null;
      if (folder && parseLocation(folder, null)?.absolutePath) workingFolders.push(folder);
      if (!TOUCHING.has(entry.toolKind)) continue;
      const written = [
        ...toolDiffs(entry).flatMap((d) =>
          d.changes.flatMap((c) => (c.oldPath ? [c.path, c.oldPath] : [c.path])),
        ),
        ...entry.locations.map((l) => l.path),
        ...FILE_FIELDS.flatMap((f) => (typeof input[f] === "string" ? [input[f]] : [])),
      ];
      for (const path of written) {
        const absolute = path ? parseLocation(path, cwd)?.absolutePath : undefined;
        if (absolute) touched.push(absolute);
      }
    }
  }
  return { touched: [...new Set(touched)], workingFolders: [...new Set(workingFolders)] };
}

/** The segments `path` names, or null when it climbs out with `..`. */
function segments(path: string): string[] | null {
  const parts = path.split(/[\\/]/).filter((p) => p !== "" && p !== ".");
  return parts.includes("..") ? null : parts;
}

/** Those of `files` whose paths end with the whole segments of `path`, in their order. */
export function matchingFiles(path: string, files: string[]): string[] {
  const wanted = segments(path);
  if (!wanted || wanted.length === 0) return [];
  return files.filter((file) => {
    const parts = file.split(/[\\/]/);
    if (parts.length < wanted.length) return false;
    return wanted.every((part, n) => parts[parts.length - wanted.length + n] === part);
  });
}

/**
 * The files `location` may name, for the Chat to open the one or offer the
 * several: an absolute path is the file it names; a relative one is the
 * files the session touched that end with it, failing those the path under
 * the agent's working folders or `cwd` that is there, failing that what
 * `finder` finds under the session's folder.
 */
export async function resolveLocation(
  location: Location,
  cwd: string | null,
  session: SessionFiles,
  finder: FileFinder,
): Promise<string[]> {
  if (location.absolutePath && resolvePath(location.path, null)) {
    return [location.absolutePath];
  }
  const touched = matchingFiles(location.path, session.touched);
  const under = [...session.workingFolders.filter((f) => f !== cwd), ...(cwd ? [cwd] : [])]
    .map((folder) => resolvePath(location.path, folder))
    .filter((p): p is string => p !== undefined);
  const there = new Set(await finder.existing([...new Set([...touched, ...under])]));
  const found = touched.filter((p) => there.has(p));
  if (found.length > 0) return found;
  const written = under.find((p) => there.has(p));
  if (written) return [written];
  if (!segments(location.path)) return [];
  return finder.find(location.path);
}

/**
 * The first of `named` that names a file that is there, looked for as
 * `resolveLocation` does, otherwise `location`: also when the finder fails,
 * as the click has to open something.
 */
export async function namedLocation(
  location: Location,
  named: Location[],
  cwd: string | null,
  session: SessionFiles,
  finder: FileFinder,
): Promise<Location> {
  try {
    for (const one of named) {
      const files = await resolveLocation(one, cwd, session, finder);
      const there = resolvePath(one.path, null) ? await finder.existing(files) : files;
      if (there.length > 0) return one;
    }
  } catch {
    return location;
  }
  return location;
}

/** `path` named from `folder` when it is under it, otherwise as it is. */
export function relativeTo(folder: string | null, path: string): string {
  if (!folder) return path;
  const separator = /^[A-Za-z]:|^\\\\/.test(folder) ? "\\" : "/";
  const root = folder.endsWith(separator) ? folder : `${folder}${separator}`;
  return path.startsWith(root) ? path.slice(root.length) : path;
}
