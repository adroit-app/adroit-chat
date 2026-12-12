/** The name a rename to `title` gives the session going by `current`: none when blank or unchanged. */
export function renameTo(title: string, current: string): string | null {
  const name = title.trim();
  return name === "" || name === current ? null : name;
}

/**
 * The name the user gave, `local`, while it still names the session: until
 * the agent's title moves from `atRename`, the one it had at the rename.
 */
export function keptName(
  local: string | null,
  agent: string | null,
  atRename: string | null,
): string | null {
  return local !== null && agent === atRename ? local : null;
}

/** The title to tell the host by `title-change`: none when it was the last told. */
export function titleToTell(title: string, told: string | null): string | null {
  return title === told ? null : title;
}
