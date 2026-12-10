/** What a key in the composer does. */
type ComposerAction = "send" | "newline" | "steer" | "stop";
type RecallAction = "previousPrompt" | "nextPrompt";
export type KeyAction = ComposerAction | RecallAction;

/**
 * The keys of each action, as chords such as `Ctrl+Enter`: modifiers
 * (`Ctrl`, `Shift`, `Alt`, `Meta` or `Cmd`) joined by `+` to a key as
 * `KeyboardEvent.key` names it. `keymapOf` also reads `Mod`: Cmd on macOS,
 * Ctrl elsewhere.
 */
export type Keymap = Record<ComposerAction, string[]> & Partial<Record<RecallAction, string[]>>;

/** What a keymap is matched against: a keydown's key and modifiers. */
export interface KeyLike {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}

/** Whether the platform is Apple's, where Cmd takes Ctrl's place. */
export const isMac: boolean =
  typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);

/** Enter writes a new line, Ctrl+Enter sends, Ctrl+Shift+Enter sends now, Ctrl+C stops; Cmd too on macOS for sending. */
export function defaultKeymap(mac: boolean = isMac): Keymap {
  return {
    send: mac ? ["Meta+Enter", "Ctrl+Enter"] : ["Ctrl+Enter"],
    newline: ["Enter", "Shift+Enter"],
    steer: mac ? ["Meta+Shift+Enter", "Ctrl+Shift+Enter"] : ["Ctrl+Shift+Enter"],
    stop: ["Ctrl+c"],
    previousPrompt: ["Ctrl+p"],
    nextPrompt: ["Ctrl+n"],
  };
}

/** `chosen` over the default keymap: each action it names takes its keys from it. */
export function keymapOf(chosen: Partial<Keymap> | null | undefined, mac: boolean = isMac): Keymap {
  const keymap = { ...defaultKeymap(mac), ...chosen };
  const own = (chord: string) => chord.replace(/\bmod\+/gi, mac ? "Meta+" : "Ctrl+");
  return {
    send: keymap.send.map(own),
    newline: keymap.newline.map(own),
    steer: keymap.steer.map(own),
    stop: keymap.stop.map(own),
    previousPrompt: keymap.previousPrompt?.map(own) ?? [],
    nextPrompt: keymap.nextPrompt?.map(own) ?? [],
  };
}

interface Chord {
  key: string;
  ctrl: boolean;
  meta: boolean;
  shift: boolean;
  alt: boolean;
}

function parse(chord: string): Chord {
  const parts = chord.split("+").map((p) => p.trim());
  // A chord ending in "+" names the plus key: "Ctrl++".
  const key = chord.endsWith("++") ? "+" : (parts.pop() ?? "");
  const mods = new Set(parts.filter((p) => p !== "").map((p) => p.toLowerCase()));
  return {
    key: key.toLowerCase(),
    ctrl: mods.has("ctrl") || mods.has("control"),
    meta: mods.has("meta") || mods.has("cmd") || mods.has("command"),
    shift: mods.has("shift"),
    alt: mods.has("alt") || mods.has("option"),
  };
}

function matches(e: KeyLike, chord: Chord): boolean {
  return (
    e.key.toLowerCase() === chord.key &&
    e.ctrlKey === chord.ctrl &&
    e.metaKey === chord.meta &&
    e.shiftKey === chord.shift &&
    e.altKey === chord.alt
  );
}

const ORDER: KeyAction[] = ["steer", "send", "stop", "newline", "previousPrompt", "nextPrompt"];

/** The action `e` is bound to in `keymap`; none when it is bound to nothing. */
export function actionOf(e: KeyLike, keymap: Keymap): KeyAction | null {
  return ORDER.find((action) => keymap[action]?.some((c) => matches(e, parse(c)))) ?? null;
}

/** How `chord` is written in a hint: every key a word, joined by `+`; Meta is Cmd on macOS. */
export function chordLabel(chord: string, mac: boolean = isMac): string {
  const c = parse(chord);
  const original = chord.endsWith("++") ? "+" : (chord.split("+").pop()?.trim() ?? "");
  const key =
    c.key === "escape" ? "Esc" : original.length === 1 ? original.toUpperCase() : original;
  const mods = [
    c.ctrl && "Ctrl",
    c.meta && (mac ? "Cmd" : "Meta"),
    c.alt && "Alt",
    c.shift && "Shift",
  ];
  return [...mods.filter((m): m is string => typeof m === "string"), key].join("+");
}

const MODIFIERS = new Set(["Control", "Shift", "Alt", "Meta", "OS", "AltGraph", "CapsLock"]);

/** The chord `e` is, as a keymap is written: what a key field records. None for a modifier alone. */
export function chordOf(e: KeyLike): string | null {
  if (MODIFIERS.has(e.key) || e.key === "Dead" || e.key === "Unidentified") return null;
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  const mods = [e.ctrlKey && "Ctrl", e.metaKey && "Meta", e.altKey && "Alt", e.shiftKey && "Shift"];
  return [...mods.filter((m): m is string => typeof m === "string"), key].join("+");
}
