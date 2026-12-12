import {
  type AvailableCommand,
  accept,
  argumentHint,
  Completer,
  type CompletionItem,
  type CompletionProvider,
  type CompletionRange,
  findTrigger,
  Mentions,
  tokenEdit,
} from "@adroit-app/chat-core";
import { filesOf } from "./attach.ts";
import { movedSelection } from "./composer.ts";
import { actionOf, type Keymap } from "./keymap.ts";
import {
  type PromptEditable,
  type PromptInput,
  type PromptState,
  selectionOf,
} from "./prompt-input.ts";
import { PromptRecall } from "./prompt-recall.ts";

/** A prompt input as the composer uses it: its element only to hear keys and pastes on. */
export type ComposedInput = Omit<PromptInput, "element" | "field" | "styles"> & {
  readonly element: EventTarget;
};

/** The completion the caret is in: where, what came, which is chosen. */
export interface Completion {
  range: CompletionRange;
  items: CompletionItem[];
  selected: number;
  loading: boolean;
  /** The list is the agent's `/` commands, the Chat's own provider. */
  commands: boolean;
  /** The list merges several providers' items: each shows its kind. */
  kinds: boolean;
}

/** What the composer asks of the Chat it composes for. */
export interface ComposerHost {
  providers(): CompletionProvider[];
  /** The Chat's own provider of the agent's commands, among `providers()`. */
  commandProvider(): CompletionProvider | null;
  commands(): AvailableCommand[];
  keymap(): Keymap;
  /** The prompts sent before, oldest first, to recall. */
  history(): readonly string[];
  attachmentCount(): number;
  removeLastAttachment(): void;
  attach(files: File[]): void;
  submit(delivery?: "steer"): void;
  /** Acts on the stop key, telling whether it did. */
  stopKey(e: KeyboardEvent): boolean;
  /** Stops reading the draft's mentions, since the draft is no longer the one being sent. */
  cancelResolution(): void;
  draftChanged(text: string): void;
  /** Something the composer draws changed: its completion. */
  changed(): void;
  /** The input it took the text from closed; the composer takes from none until given another. */
  inputClosed(): void;
}

function selected(state: PromptState): boolean {
  return state.caret !== state.anchor;
}

function isKey(e: Event): e is KeyboardEvent {
  return "key" in e;
}

function isPaste(e: Event): e is ClipboardEvent {
  return "clipboardData" in e;
}

/**
 * The Chat's part of a prompt — completion, mention tokens, recall, the keys
 * and pasted images — over the text of a `PromptInput`, which it reaches
 * only through that contract.
 */
export class Composer {
  readonly #host: ComposerHost;
  #input: ComposedInput | null = null;
  #draft = "";
  #completion: Completion | null = null;
  #recall = new PromptRecall();
  /** Items accepted in the draft, sent beside it while still written. */
  #mentions = new Mentions();
  #unrecalledMentions: Mentions | null = null;
  #completer: Completer;
  #view: { placeholder: string; editable: PromptEditable } | null = null;
  #told: { marks: string; hint: string | null; placeholder: string; editable: string } | null =
    null;

  constructor(host: ComposerHost) {
    this.#host = host;
    this.#completer = new Completer(80, (items) => {
      if (!this.#completion) return;
      this.#completion = { ...this.#completion, items, loading: false };
      this.#host.changed();
    });
  }

  get input(): ComposedInput | null {
    return this.#input;
  }

  get draft(): string {
    return this.#draft;
  }

  get completion(): Completion | null {
    return this.#completion;
  }

  /** The items accepted in the draft, read before it is sent. */
  get mentions(): Mentions {
    return this.#mentions;
  }

  /** Takes the text from `input` from now on, writing the draft into it; the one before is let go. */
  bind(input: ComposedInput): void {
    if (input === this.#input) return;
    this.#release();
    this.#input = input;
    this.#told = null;
    input.addEventListener("prompt-change", this.#onChange);
    input.addEventListener("prompt-closed", this.#onClosed);
    // Capturing on the element hears the keys before the input's own handlers on it.
    input.element.addEventListener("keydown", this.#onKey, { capture: true });
    input.element.addEventListener("paste", this.#onPaste, { capture: true });
    input.set(this.#draft);
    this.#tell();
  }

  /** Stops hearing the input it takes from, if any. */
  #release(): void {
    const old = this.#input;
    if (!old) return;
    old.removeEventListener("prompt-change", this.#onChange);
    old.removeEventListener("prompt-closed", this.#onClosed);
    old.element.removeEventListener("keydown", this.#onKey, { capture: true });
    old.element.removeEventListener("paste", this.#onPaste, { capture: true });
    this.#input = null;
  }

  #onClosed = (): void => {
    this.#release();
    this.closeCompletion();
    this.#host.inputClosed();
  };

  /** What the input shows that the Chat decides: its placeholder, and whether it can be written. */
  view(view: { placeholder: string; editable: PromptEditable }): void {
    this.#view = view;
    this.#tell();
  }

  /** Replaces the draft, as the host does: what was being completed, recalled or read is dropped. */
  setDraft(text: string): void {
    if (text === this.#draft) return;
    this.resetRecall();
    this.#host.cancelResolution();
    this.#mentions.clear();
    this.closeCompletion();
    this.#change(text, (input) => input.set(text));
  }

  /** Empties the draft once it is sent. */
  sent(): void {
    this.#mentions.clear();
    this.resetRecall();
    this.#change("", (input) => input.set(""));
  }

  closeCompletion(): void {
    this.#completer.close();
    if (this.#completion === null) return;
    this.#completion = null;
    this.#host.changed();
  }

  /** Writes `item` in the place of what the completion's word typed. */
  accept(item: CompletionItem): void {
    const completion = this.#completion;
    const input = this.#input;
    if (!completion || !input) return;
    const done = accept(this.#draft, completion.range, item);
    const inserted = done.text.slice(completion.range.start, done.caret);
    this.#mentions.accept(item, this.#completer.sourceOf(item));
    this.resetRecall();
    this.#change(done.text, (i) =>
      i.replace(completion.range.start, completion.range.end, inserted),
    );
    input.focus();
    if (done.again) this.#complete(done.text, done.caret);
    else this.closeCompletion();
  }

  dispose(): void {
    this.#completer.close();
    this.#mentions.abort();
  }

  #onChange = (): void => {
    const state = this.#input?.state;
    if (!state) return;
    if (state.text !== this.#draft) {
      this.resetRecall();
      this.#change(state.text);
    }
    if (state.inserting) this.#complete(state.text, state.caret);
    else this.closeCompletion();
  };

  /** Makes `text` the draft, `edit` writing it into the input first, and tells the host. */
  #change(text: string, edit?: (input: ComposedInput) => void): void {
    const changed = text !== this.#draft;
    this.#draft = text;
    if (this.#input && edit) edit(this.#input);
    this.#tell();
    if (changed) this.#host.draftChanged(text);
  }

  /** Gives the input what it draws for the Chat, when it has changed since last told. */
  #tell(): void {
    const input = this.#input;
    if (!input) return;
    const marks = this.#mentions
      .tokens(this.#draft)
      .map(({ start, end }) => ({ from: start, to: end }));
    const hint = argumentHint(this.#draft, this.#host.commands());
    const view = this.#view;
    const told = this.#told;
    const key = JSON.stringify(marks);
    if (told?.marks !== key) input.marks(marks);
    if (told?.hint !== hint || told === null) input.hint(hint);
    if (view && told?.placeholder !== view.placeholder) input.placeholder(view.placeholder);
    if (view && told?.editable !== view.editable) input.editable(view.editable);
    this.#told = {
      marks: key,
      hint,
      placeholder: view?.placeholder ?? "",
      editable: view?.editable ?? "",
    };
  }

  /** Forgets the prompts being recalled, as the conversation they came from has gone. */
  resetRecall(): void {
    this.#recall.reset();
    this.#unrecalledMentions = null;
  }

  /** Opens, follows or closes the completion the caret is in. */
  #complete(text: string, caret: number): void {
    const providers = this.#host.providers();
    const found = findTrigger(text, caret, providers);
    if (!found) {
      this.closeCompletion();
      return;
    }
    // Until the provider answers, what it gave before stays only where it still fits.
    const typed = text.slice(found.start, caret).toLowerCase();
    this.#completion = {
      range: { start: found.start, end: caret },
      items: (this.#completion?.items ?? []).filter((i) =>
        i.insertText.toLowerCase().startsWith(typed),
      ),
      selected: 0,
      loading: true,
      commands: found.provider === this.#host.commandProvider(),
      kinds: found.asks.length > 1,
    };
    this.#completer.update(found.asks);
    this.#host.changed();
  }

  #onKey = (e: Event): void => {
    const input = this.#input;
    if (!input || !isKey(e) || e.isComposing) return;
    const action = actionOf(e, this.#host.keymap());
    if (action === "stop") {
      // With text selected the key copies it, as Ctrl+C does everywhere else.
      if (selected(input.state)) return;
      if (!this.#host.stopKey(e)) return;
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    if (!input.state.inserting) {
      if (action === "send" || action === "steer") this.#submit(e, action);
      return;
    }
    // Backspace in an empty text takes the last image off, as it would a character.
    if (e.key === "Backspace" && input.state.text === "" && this.#host.attachmentCount() > 0) {
      e.preventDefault();
      this.#host.removeLastAttachment();
      return;
    }
    if (this.#tokenKey(e)) return;
    if (this.#completionKey(e)) return;
    switch (action) {
      case "previousPrompt":
      case "nextPrompt":
        e.preventDefault();
        this.#recallPrompt(action);
        return;
      case "send":
      case "steer":
        this.#submit(e, action);
        return;
      case "newline": {
        // The input writes Enter's new line itself; other keys bound to one need it written.
        if (e.key === "Enter") return;
        e.preventDefault();
        const { text } = input.state;
        const { from, to } = selectionOf(input.state);
        this.resetRecall();
        this.#change(`${text.slice(0, from)}\n${text.slice(to)}`, (i) => i.replace(from, to, "\n"));
        this.#complete(this.#draft, from + 1);
        return;
      }
    }
  };

  #submit(e: Event, action: "send" | "steer"): void {
    e.preventDefault();
    // The steer key steers whatever is chosen; the send key sends as chosen.
    this.#host.submit(action === "steer" ? "steer" : undefined);
  }

  #onPaste = (e: Event): void => {
    if (!isPaste(e)) return;
    const files = filesOf(e.clipboardData).filter((f) => f.type.startsWith("image/"));
    if (files.length === 0) return;
    e.preventDefault();
    this.#host.attach(files);
  };

  /** Backspace or Delete that reaches into a token takes the whole token out. */
  #tokenKey(e: KeyboardEvent): boolean {
    const input = this.#input;
    if (!input || (e.key !== "Backspace" && e.key !== "Delete")) return false;
    if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return false;
    if (selected(input.state)) return false;
    const { text, caret } = input.state;
    const edit = tokenEdit(text, caret, caret, e.key, this.#mentions.tokens(text));
    if (!edit) return false;
    e.preventDefault();
    const removed = text.length - edit.text.length;
    this.resetRecall();
    this.#change(edit.text, (i) => i.replace(edit.caret, edit.caret + removed, ""));
    this.#complete(edit.text, edit.caret);
    return true;
  }

  /** The keys of an open completion list: moving, accepting, closing. */
  #completionKey(e: KeyboardEvent): boolean {
    const completion = this.#completion;
    if (!completion) return false;
    const count = completion.items.length;
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      this.closeCompletion();
      return true;
    }
    if (count === 0) {
      if (
        e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        !e.shiftKey &&
        ["p", "n"].includes(e.key.toLowerCase())
      ) {
        e.preventDefault();
        return true;
      }
      return false;
    }
    const moved = movedSelection(completion.selected, count, e);
    if (moved !== null) {
      e.preventDefault();
      this.#completion = { ...completion, selected: moved };
      this.#host.changed();
      return true;
    }
    const plainEnter = e.key === "Enter" && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey;
    if (e.key === "Tab" || plainEnter) {
      e.preventDefault();
      const item = completion.items[completion.selected] ?? completion.items[0];
      if (item) this.accept(item);
      return true;
    }
    return false;
  }

  #recallPrompt(action: "previousPrompt" | "nextPrompt"): void {
    const recalling = this.#recall.active;
    const text =
      action === "previousPrompt"
        ? this.#recall.previous(this.#draft, this.#host.history())
        : this.#recall.next();
    if (text === undefined) return;
    this.#host.cancelResolution();
    if (!recalling) this.#unrecalledMentions = this.#mentions;
    if (this.#recall.active) this.#mentions = new Mentions();
    else {
      this.#mentions = this.#unrecalledMentions ?? new Mentions();
      this.#unrecalledMentions = null;
    }
    this.closeCompletion();
    this.#change(text, (input) => input.set(text));
  }
}
