import type {
  NeovimFrame,
  NeovimLine,
  NeovimLink,
  NeovimNotice,
  NeovimRequest,
  NeovimStyle,
} from "@adroit-app/chat-ui/prompt-neovim";

const TOKEN: NeovimStyle = { bg: "#3e5f7a", fg: "#e6edf3" };
const HINT: NeovimStyle = { fg: "#8a9099", italic: true };

/** The cells `text` fills, as Neovim fills them: a wide character's second cell empty. */
function filled(text: string): string[] {
  return [...text].flatMap((char) => ((char.codePointAt(0) ?? 0) >= 0x1100 ? [char, ""] : [char]));
}

/** The cells `text` takes. */
function cells(text: string): number {
  return filled(text).length;
}

/**
 * A host running a tiny stand-in for Neovim: it keeps the text, the caret
 * and whether it is inserting, takes a few keys (`<Esc>`, `i`, `a`, `<BS>`,
 * `<CR>`, `<Left>`, `<Right>`, `:q<CR>`), and draws the lines with the
 * tokens and the hint as Neovim would, each notice a moment later.
 */
export class FakeNeovim implements NeovimLink {
  readonly asked: NeovimRequest[] = [];
  #handlers = new Set<(notice: NeovimNotice) => void>();
  #editor = "";
  #text = "";
  #caret = 0;
  #inserting = true;
  #marks: Array<{ from: number; to: number }> = [];
  #hint: string | null = null;
  #command: string | null = null;

  async ask(request: NeovimRequest): Promise<unknown> {
    this.asked.push(request);
    switch (request.op) {
      case "open":
        this.#editor = request.editor;
        this.#text = request.text;
        this.#caret = request.caret ?? request.text.length;
        this.#changed();
        return null;
      case "keys":
        this.#keys(request.keys);
        return null;
      case "paste":
        this.#insert(request.text);
        this.#changed();
        return null;
      case "set":
        this.#text = request.text;
        this.#caret = request.caret ?? request.text.length;
        this.#changed();
        return null;
      case "replace":
        this.#text =
          this.#text.slice(0, request.from) + request.text + this.#text.slice(request.to);
        this.#caret = request.from + request.text.length;
        this.#changed();
        return null;
      case "marks":
        this.#marks = [...request.ranges];
        this.#draw();
        return null;
      case "hint":
        this.#hint = request.text;
        this.#draw();
        return null;
      case "close":
        return { text: this.#text };
      default:
        return null;
    }
  }

  listen(handler: (notice: NeovimNotice) => void): () => void {
    this.#handlers.add(handler);
    return () => this.#handlers.delete(handler);
  }

  #tell(notice: NeovimNotice): void {
    setTimeout(() => {
      for (const handler of this.#handlers) handler(notice);
    }, 0);
  }

  #keys(keys: string): void {
    for (const key of keys.match(/<[^<>]+>|[^<]/gu) ?? []) this.#key(key);
    this.#changed();
  }

  #key(key: string): void {
    if (this.#command !== null) {
      if (key === "<CR>") {
        const command = this.#command;
        this.#command = null;
        if (command === "q") this.#tell({ notice: "closed", editor: this.#editor });
      } else if (key === "<Esc>") this.#command = null;
      else this.#command += key;
      return;
    }
    switch (key) {
      case "<Esc>":
        this.#inserting = false;
        this.#caret = Math.max(0, this.#caret - 1);
        return;
      case "<Left>":
        this.#caret = Math.max(0, this.#caret - 1);
        return;
      case "<Right>":
        this.#caret = Math.min(this.#text.length, this.#caret + 1);
        return;
      case "<BS>":
        if (!this.#inserting || this.#caret === 0) return;
        this.#text = this.#text.slice(0, this.#caret - 1) + this.#text.slice(this.#caret);
        this.#caret -= 1;
        return;
      case "<CR>":
        if (this.#inserting) this.#insert("\n");
        return;
      case "<lt>":
        if (this.#inserting) this.#insert("<");
        return;
    }
    if (key.startsWith("<")) return;
    if (this.#inserting) this.#insert(key);
    else if (key === "i") this.#inserting = true;
    else if (key === "a") {
      this.#inserting = true;
      this.#caret = Math.min(this.#text.length, this.#caret + 1);
    } else if (key === ":") this.#command = "";
  }

  #insert(text: string): void {
    this.#text = this.#text.slice(0, this.#caret) + text + this.#text.slice(this.#caret);
    this.#caret += text.length;
  }

  #changed(): void {
    this.#tell({
      notice: "changed",
      editor: this.#editor,
      text: this.#text,
      caret: this.#caret,
      anchor: this.#caret,
      inserting: this.#inserting,
    });
    this.#draw();
  }

  #draw(): void {
    const lines: NeovimLine[] = [];
    let start = 0;
    let cursor = { line: 0, column: 0 };
    for (const [at, text] of this.#text.split("\n").entries()) {
      const end = start + text.length;
      const runs = this.#marks.flatMap(({ from, to }) =>
        from >= start && to <= end
          ? [
              {
                from: cells(text.slice(0, from - start)),
                to: cells(text.slice(0, to - start)),
                style: TOKEN,
              },
            ]
          : [],
      );
      if (this.#caret >= start && this.#caret <= end) {
        cursor = { line: at, column: cells(text.slice(0, this.#caret - start)) };
      }
      lines.push({ text, cells: filled(text), runs });
      start = end + 1;
    }
    const last = lines.at(-1);
    if (last && this.#hint !== null) {
      const from = cells(last.text);
      last.text += this.#hint;
      last.cells = [...last.cells, ...filled(this.#hint)];
      last.runs = [...(last.runs ?? []), { from, to: from + cells(this.#hint), style: HINT }];
    }
    const frame: NeovimFrame = {
      lines,
      cursor,
      mode: this.#command !== null ? "cmdline" : this.#inserting ? "insert" : "normal",
      popup: null,
      cmdline:
        this.#command !== null
          ? { text: `:${this.#command}`, cursor: this.#command.length + 1 }
          : null,
      message: null,
    };
    this.#tell({ notice: "draw", editor: this.#editor, ...frame });
  }
}
