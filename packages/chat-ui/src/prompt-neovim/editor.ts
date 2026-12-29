import type { MarkRange, PromptState } from "../prompt-input.ts";
import type { NeovimFrame } from "./frame.ts";
import type { NeovimBackground, NeovimLink, NeovimNotice, NeovimRequest } from "./protocol.ts";
import { NeovimRequests } from "./requests.ts";

/** What an editor tells the page that drew it. */
export interface NeovimEditorEvents {
  changed(state: PromptState): void;
  draw(frame: NeovimFrame): void;
  closed(): void;
}

/** What Neovim is opened with. */
export interface NeovimOpening {
  text: string;
  caret?: number;
  columns: number;
  rows: number;
  background?: NeovimBackground;
}

/** Requests that name no editor yet: the one asking fills it in. */
type Unnamed = NeovimRequest extends infer R
  ? R extends unknown
    ? Omit<R, "editor">
    : never
  : never;

/**
 * One Neovim editor as the page speaks to it over a `NeovimLink`: the
 * requests asked in order, and the notices for it, its state among them.
 * Nothing of it is drawn here.
 */
export class NeovimEditor {
  readonly name: string;
  /** Keys and pastes are sent only while this is set; the Chat's own edits always are. */
  writable = true;
  readonly #link: NeovimLink;
  readonly #requests: NeovimRequests;
  readonly #events: NeovimEditorEvents;
  #state: PromptState = { text: "", caret: 0, anchor: 0, inserting: true };
  #unlisten: (() => void) | null = null;
  #closed = false;

  constructor(link: NeovimLink, name: string, events: NeovimEditorEvents) {
    this.#link = link;
    this.name = name;
    this.#events = events;
    this.#requests = new NeovimRequests((request) => link.ask(request));
  }

  get state(): PromptState {
    return this.#state;
  }

  /** Neovim ended, or was closed: nothing more is sent to it. */
  get closed(): boolean {
    return this.#closed;
  }

  /** Opens Neovim; it fails, hearing nothing more, when the host cannot. */
  async open(opening: NeovimOpening): Promise<void> {
    const caret = opening.caret ?? opening.text.length;
    this.#state = { text: opening.text, caret, anchor: caret, inserting: true };
    // Listening first, so nothing it tells as it opens is missed.
    this.#unlisten = this.#link.listen(this.#hear);
    try {
      await this.#link.ask({ op: "open", editor: this.name, ...opening });
    } catch (error) {
      this.#stop();
      throw error;
    }
  }

  keys(keys: string): void {
    if (this.writable) this.#send({ op: "keys", keys });
  }

  paste(text: string): void {
    if (this.writable) this.#send({ op: "paste", text });
  }

  set(text: string, caret: number = text.length): void {
    if (this.#closed) return;
    this.#state = { ...this.#state, text, caret, anchor: caret };
    this.#send({ op: "set", text, caret });
  }

  replace(from: number, to: number, text: string): void {
    if (this.#closed) return;
    const held = this.#state.text;
    const caret = from + text.length;
    this.#state = {
      ...this.#state,
      text: held.slice(0, from) + text + held.slice(to),
      caret,
      anchor: caret,
    };
    this.#send({ op: "replace", from, to, text });
  }

  marks(ranges: readonly MarkRange[]): void {
    // What a range opens is the page's to know; the host takes the ranges alone.
    this.#send({ op: "marks", ranges: ranges.map(({ from, to }) => ({ from, to })) });
  }

  hint(text: string | null): void {
    this.#send({ op: "hint", text });
  }

  background(background: NeovimBackground): void {
    this.#send({ op: "background", background });
  }

  resize(columns: number, rows: number): void {
    this.#send({ op: "resize", columns, rows });
  }

  /** Closes Neovim, answering the text it held; one that closed already answers its last. */
  async close(): Promise<string> {
    if (this.#closed) return this.#state.text;
    this.#closed = true;
    try {
      return await this.#requests.close(this.name);
    } finally {
      this.#stop();
    }
  }

  #send(request: Unnamed): void {
    if (this.#closed) return;
    void this.#requests.send({ ...request, editor: this.name } as NeovimRequest);
  }

  #hear = (notice: NeovimNotice): void => {
    if (notice.editor !== this.name || this.#closed) return;
    switch (notice.notice) {
      case "changed": {
        const { text, caret, anchor, inserting } = notice;
        this.#state = { text, caret, anchor, inserting };
        this.#events.changed(this.#state);
        return;
      }
      case "draw": {
        const { notice: _, editor: __, ...frame } = notice;
        this.#events.draw(frame);
        return;
      }
      case "closed":
        this.#closed = true;
        this.#stop();
        this.#events.closed();
        return;
    }
  };

  #stop(): void {
    this.#unlisten?.();
    this.#unlisten = null;
  }
}
