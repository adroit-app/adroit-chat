import { type Location, parseLocation } from "./locations.ts";

/** An absolute path that starts in a text, with every place it may end. */
export interface WrittenPath {
  start: number;
  /** Where it may end, the furthest first, and what it names when it ends there. */
  ends: { end: number; location: Location; absolutePath: string }[];
  /** It starts right after a letter, as `は/tmp` does, so it may be the middle of another path. */
  inWord: boolean;
  /** Where the next path may start in a word when this one names nothing. */
  wordEnd: number;
}

export interface PathLink {
  start: number;
  end: number;
  location: Location;
  /** The paths it would name if it went on further, none of which exists. */
  longer: string[];
}

export interface WrittenPathOptions {
  /** The part of the text to look in; what is around it only tells where a path cannot start or end. */
  from?: number;
  to?: number;
  /** More text may follow, so a path at the end may be unfinished. */
  growing?: boolean;
}

/** The longest name, and the longest path, file systems take. */
const NAME_MAX = 255;
const PATH_MAX = 1024;

const URL = /[a-z][a-z0-9+.-]*:\/\/\S*/gi;
// No share (`\\server\share`): asking whether a file is there would sign in to
// a server the agent chose.
const START = /[A-Za-z]:[\\/](?![\\/\s])|\/(?![\\/\s])/g;
const BEFORE_PATH = /[\s"'`([{<>|*,;:=“‘「『（【〈《、。，：]/;
const WORD = /[\p{L}\p{N}\p{M}_]/u;
const NEVER_LAST = /[\s.,:;、。]/;
/** What follows a folder's closing slash when the path is over there. */
const AFTER_FOLDER = /^(?:$|[^\p{L}\p{N}\x21-\x7e]|[)\]}>"'`,;:!?|*]|\.(?:\s|$))/u;
/** More of a name: `-old` after `app`, `.bak` after `a.md`. */
const NAME_GOES_ON = /^[-.+@~$%&=][A-Za-z0-9_]/;
const MAY_GO_ON = /^[-.+@~$%&=:\d]*$/;

function isAscii(char: string): boolean {
  return char.charCodeAt(0) < 0x80;
}

function mayEnd(text: string, end: number, separator: RegExp, growing: boolean): boolean {
  const last = text[end - 1] ?? "";
  const next = text[end] ?? "";
  const rest = text.slice(end, end + 16);
  if (NEVER_LAST.test(last) || separator.test(next)) return false;
  if (growing && MAY_GO_ON.test(rest) && end + rest.length === text.length) return false;
  if (separator.test(last)) return AFTER_FOLDER.test(rest);
  if (/[\p{M}\udc00-\udfff]/u.test(next) || /[\udc00-\udfff]/.test(next)) return false;
  if (WORD.test(last) && WORD.test(next)) return isAscii(last) !== isAscii(next);
  return !NAME_GOES_ON.test(rest) || /:\d+$/.test(text.slice(Math.max(0, end - 12), end));
}

/**
 * The absolute paths `text` may hold. Spaces and Japanese are part of a name
 * as well as of the sentence around it, so where each ends is left open, for
 * whoever can look at the files to say.
 */
export function writtenPaths(text: string, options: WrittenPathOptions = {}): WrittenPath[] {
  const { from = 0, to = text.length, growing = false } = options;
  if (!/[\\/]/.test(text)) return [];
  const urls = [...text.matchAll(URL)].map((m) => [m.index, m.index + m[0].length] as const);
  const starts: { at: number; inWord: boolean; separator: RegExp }[] = [];
  START.lastIndex = 0;
  for (let match = START.exec(text); match; match = START.exec(text)) {
    const at = match.index;
    const drive = match[0].length > 1;
    if (drive) START.lastIndex = at + 1;
    const before = text[at - 1] ?? "";
    const apart = before === "" || BEFORE_PATH.test(before);
    if (!apart && (isAscii(before) || /\p{Script=Latin}/u.test(before))) continue;
    const inUrl = urls.some(([start, end]) => start <= at && at < end);
    if (inUrl && (!apart || isAscii(before))) continue;
    if (drive) START.lastIndex = at + match[0].length;
    starts.push({ at, inWord: !apart, separator: drive ? /[\\/]/ : /\// });
  }
  const out: WrittenPath[] = [];
  starts.forEach(({ at, inWord, separator }, n) => {
    if (at < from || at >= to) return;
    const following = starts.slice(n + 1).find((s) => !s.inWord)?.at ?? text.length;
    const newline = text.indexOf("\n", at);
    const limit = Math.min(to, following, newline < 0 ? to : newline, at + PATH_MAX);
    const ends: WrittenPath["ends"] = [];
    let name = at + 1;
    for (let end = at + 2; end <= limit && end - name <= NAME_MAX; end++) {
      if (separator.test(text[end - 1] ?? "")) name = end;
      if (!mayEnd(text, end, separator, growing)) continue;
      const location = parseLocation(text.slice(at, end), null);
      if (location?.absolutePath) {
        ends.unshift({ end, location, absolutePath: location.absolutePath });
      }
    }
    if (ends.length === 0) return;
    const space = text.slice(at, limit).search(/\s/);
    out.push({ start: at, ends, inWord, wordEnd: space < 0 ? limit : at + space });
  });
  return out;
}

/** Of `paths`, each as far as the longest path that `exists`; those that name nothing are left out. */
export function linksAmong(
  paths: readonly WrittenPath[],
  exists: (path: string) => boolean,
): PathLink[] {
  const links: PathLink[] = [];
  let free = 0;
  let wordFree = 0;
  for (const { start, ends, inWord, wordEnd } of paths) {
    if (start < free || (inWord && start < wordFree)) continue;
    const at = ends.findIndex((e) => exists(e.absolutePath));
    const found = ends[at];
    if (found) {
      const longer = ends.slice(0, at).map((e) => e.absolutePath);
      links.push({ start, end: found.end, location: found.location, longer });
      free = found.end;
      wordFree = found.end;
    } else {
      wordFree = wordEnd;
    }
  }
  return links;
}
