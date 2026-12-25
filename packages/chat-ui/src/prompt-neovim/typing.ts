import { keyNotation, type Press } from "./keys.ts";

/** The key code a browser gives a key an input method takes. */
const COMPOSING_KEY_CODE = 229;

/**
 * How soon after a composition ends the key that confirmed it comes, in
 * milliseconds: WebKit sends it at once, a person presses the next key later.
 */
const CONFIRMING_KEY_MS = 100;

/** What a key down says of itself and of what took it before. */
export interface TypingKey extends Press {
  keyCode: number;
  isComposing: boolean;
  defaultPrevented?: boolean;
  /** When it was pressed, on the clock of `compositionend`'s. */
  timeStamp: number;
}

/** What is about to be put in the field. */
export interface TypingInput {
  inputType: string;
  data: string | null;
  isComposing: boolean;
}

/** Where what is typed goes. */
export interface TypingSink {
  /** Keys in Neovim's notation. */
  keys(keys: string): void;
  /** Text typed as it is. */
  text(text: string): void;
}

/**
 * Turns what the field hears into what Neovim is sent: a key that belongs
 * to an input method's composition never, and the text it commits once.
 */
export class Typing {
  readonly #field: { value: string };
  readonly #sink: TypingSink;
  /**
   * A composition ended and no key was let go since. WebKit tells the key
   * that confirmed it after it ended, not composing; that key is still its.
   */
  #justEnded = false;
  #endedAt = 0;

  constructor(field: { value: string }, sink: TypingSink) {
    this.#field = field;
    this.#sink = sink;
  }

  /** Whether the key was taken, and is the field's no more. */
  keydown(event: TypingKey): boolean {
    if (event.defaultPrevented || event.isComposing || event.keyCode === COMPOSING_KEY_CODE)
      return false;
    if (this.#justEnded) {
      this.#justEnded = false;
      // Taken and not sent, or the field would put a line break of its own in.
      if (event.key === "Enter" && event.timeStamp - this.#endedAt < CONFIRMING_KEY_MS) return true;
    }
    const keys = keyNotation(event);
    if (keys === undefined) return false;
    this.#sink.keys(keys);
    return true;
  }

  keyup(): void {
    this.#justEnded = false;
  }

  /** The field took focus again: a composition that ended without a key has no key left to come. */
  focus(): void {
    this.#justEnded = false;
  }

  /**
   * Whether the text was taken. Typed text is taken as it is typed, not read
   * back from the field, which an input method, or a test's typing, may still
   * hold more of.
   */
  beforeinput(event: TypingInput): boolean {
    if (event.isComposing || event.inputType !== "insertText" || !event.data) return false;
    this.#sink.text(event.data);
    return true;
  }

  input(isComposing: boolean, inputType?: string): void {
    if (isComposing) return;
    // The field's history brings back text that was sent already.
    if (inputType === "historyUndo" || inputType === "historyRedo") this.#field.value = "";
    else this.#flush();
  }

  compositionstart(): void {
    this.#justEnded = false;
  }

  /** `at` is the time stamp of the event that says so. */
  compositionend(at: number): void {
    this.#justEnded = true;
    this.#endedAt = at;
    this.#flush();
  }

  #flush(): void {
    const text = this.#field.value;
    this.#field.value = "";
    if (text) this.#sink.text(text);
  }
}
