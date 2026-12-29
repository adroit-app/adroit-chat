import type { MarkRange, PromptState } from "../prompt-input.ts";
import type { NeovimFrame } from "./frame.ts";

export type NeovimBackground = "light" | "dark";

/** A request the page makes of one editor, by its `op`; offsets are UTF-16 code units. */
export type NeovimRequest =
  | {
      op: "open";
      editor: string;
      text: string;
      caret?: number;
      columns: number;
      rows: number;
      background?: NeovimBackground;
    }
  | { op: "keys"; editor: string; keys: string }
  | { op: "paste"; editor: string; text: string }
  | { op: "resize"; editor: string; columns: number; rows: number }
  | { op: "set"; editor: string; text: string; caret?: number }
  | { op: "replace"; editor: string; from: number; to: number; text: string }
  | { op: "marks"; editor: string; ranges: ReadonlyArray<Pick<MarkRange, "from" | "to">> }
  | { op: "hint"; editor: string; text: string | null }
  | { op: "background"; editor: string; background: NeovimBackground }
  | { op: "close"; editor: string };

/** What the host relays of one editor, by its `notice`. */
export type NeovimNotice =
  | ({ notice: "draw"; editor: string } & NeovimFrame)
  | ({ notice: "changed"; editor: string } & PromptState)
  | { notice: "closed"; editor: string };

/** What a host carries between the page and the Neovim it runs, over Tauri or anything else. */
export interface NeovimLink {
  /** Asks the host; the answer is the request's, `{ text }` for `close`. */
  ask(request: NeovimRequest): Promise<unknown>;
  /** Hears the notices for this page, of every editor it opened, until the returned function is called. */
  listen(handler: (notice: NeovimNotice) => void): () => void;
}
