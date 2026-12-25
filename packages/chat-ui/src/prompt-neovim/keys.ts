/** What a key press says of itself. */
export interface Press {
  key: string;
  ctrlKey: boolean;
  altKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
}

const NAMED: Record<string, string> = {
  Enter: "CR",
  Escape: "Esc",
  Backspace: "BS",
  Tab: "Tab",
  Delete: "Del",
  Insert: "Insert",
  ArrowUp: "Up",
  ArrowDown: "Down",
  ArrowLeft: "Left",
  ArrowRight: "Right",
  Home: "Home",
  End: "End",
  PageUp: "PageUp",
  PageDown: "PageDown",
  " ": "Space",
  "<": "lt",
};

const MODIFIERS = new Set(["Control", "Alt", "Meta", "Shift", "CapsLock", "Dead", "Process"]);

/**
 * The press in Neovim's key notation, or `undefined` for one it is not sent: a
 * character typed with no modifier but Shift, which arrives as text, or one
 * pressed with Command, which is the host's.
 */
export function keyNotation(press: Press): string | undefined {
  if (MODIFIERS.has(press.key)) return undefined;
  // Command and a character is the menu's or the system's key, Command and V
  // among them: a key taken here never reaches either, and Neovim writes one
  // that nothing maps into the text by its name, `<D-=>`.
  if (press.metaKey && [...press.key].length === 1) return undefined;
  const chord = press.ctrlKey || press.altKey || press.metaKey;
  const named = NAMED[press.key] ?? (/^F\d{1,2}$/.test(press.key) ? press.key : undefined);
  if (chord) {
    if (named === undefined && [...press.key].length !== 1) return undefined;
  } else if (named === undefined || press.key === " " || press.key === "<") {
    return undefined;
  }
  const mods =
    (press.ctrlKey ? "C-" : "") +
    (press.altKey ? "M-" : "") +
    (press.metaKey ? "D-" : "") +
    (press.shiftKey ? "S-" : "");
  return `<${mods}${named ?? press.key.toLowerCase()}>`;
}

/** `text` typed as it is: a `<` is not read as the start of a key's name. */
export function typedKeys(text: string): string {
  return text.replaceAll("<", "<lt>");
}
