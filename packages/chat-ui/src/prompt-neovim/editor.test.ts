import { describe, expect, test } from "vitest";
import type { PromptState } from "../prompt-input.ts";
import { NeovimEditor } from "./editor.ts";
import type { NeovimFrame } from "./frame.ts";
import type { NeovimLink, NeovimNotice, NeovimRequest } from "./protocol.ts";

/** A link to a host that answers every request at once, and tells what it is given to tell. */
class FakeLink implements NeovimLink {
  readonly asked: NeovimRequest[] = [];
  #handlers = new Set<(notice: NeovimNotice) => void>();
  refuse: ((request: NeovimRequest) => boolean) | null = null;
  held = "";

  async ask(request: NeovimRequest): Promise<unknown> {
    this.asked.push(request);
    if (this.refuse?.(request)) throw new Error(`refused ${request.op}`);
    return request.op === "close" ? { text: this.held } : null;
  }

  listen(handler: (notice: NeovimNotice) => void): () => void {
    this.#handlers.add(handler);
    return () => this.#handlers.delete(handler);
  }

  get listening(): number {
    return this.#handlers.size;
  }

  tell(notice: NeovimNotice): void {
    for (const handler of this.#handlers) handler(notice);
  }

  ops(): string[] {
    return this.asked.map((r) => r.op);
  }
}

const FRAME: NeovimFrame = {
  lines: [{ text: "hi", cells: ["h", "i"] }],
  cursor: { line: 0, column: 2 },
  mode: "insert",
  popup: null,
  cmdline: null,
  message: null,
};

function editorOver(link: FakeLink) {
  const told = {
    states: [] as PromptState[],
    frames: [] as NeovimFrame[],
    closed: 0,
  };
  const editor = new NeovimEditor(link, "e1", {
    changed: (state) => told.states.push(state),
    draw: (frame) => told.frames.push(frame),
    closed: () => told.closed++,
  });
  return { editor, told };
}

async function opened(link = new FakeLink()) {
  const made = editorOver(link);
  await made.editor.open({ text: "", columns: 60, rows: 12, background: "dark" });
  link.asked.length = 0;
  return { link, ...made };
}

/** Lets the requests queued so far be asked. */
const settled = () => new Promise((done) => setTimeout(done, 0));

describe("opening Neovim", () => {
  test("asks to open it under the editor's name with the text and the size it is given", async () => {
    const link = new FakeLink();
    const { editor } = editorOver(link);

    await editor.open({ text: "draft", columns: 60, rows: 12, background: "light" });

    expect(link.asked).toEqual([
      { op: "open", editor: "e1", text: "draft", columns: 60, rows: 12, background: "light" },
    ]);
  });

  test("fails as the host refuses it, and hears no more", async () => {
    const link = new FakeLink();
    link.refuse = (r) => r.op === "open";
    const { editor } = editorOver(link);

    await expect(editor.open({ text: "", columns: 60, rows: 12 })).rejects.toThrow("refused open");

    expect(link.listening).toBe(0);
  });
});

describe("what Neovim tells", () => {
  test("its changed text, caret, anchor and mode are the state, and are told", async () => {
    const { link, editor, told } = await opened();

    link.tell({
      notice: "changed",
      editor: "e1",
      text: "日本",
      caret: 2,
      anchor: 0,
      inserting: false,
    });

    const state = { text: "日本", caret: 2, anchor: 0, inserting: false };
    expect(editor.state).toEqual(state);
    expect(told.states).toEqual([state]);
  });

  test("what it draws is drawn", async () => {
    const { link, told } = await opened();

    link.tell({ notice: "draw", editor: "e1", ...FRAME });

    expect(told.frames).toEqual([FRAME]);
  });

  test("what another editor tells is not this one's", async () => {
    const { link, editor, told } = await opened();

    link.tell({ notice: "changed", editor: "e2", text: "x", caret: 1, anchor: 1, inserting: true });
    link.tell({ notice: "closed", editor: "e2" });

    expect(editor.state.text).toBe("");
    expect(told.states).toEqual([]);
    expect(told.closed).toBe(0);
  });

  test("that it closed is told once, and then nothing is sent or heard", async () => {
    const { link, editor, told } = await opened();

    link.tell({ notice: "closed", editor: "e1" });
    editor.keys("a");
    editor.set("late");
    await settled();

    expect(told.closed).toBe(1);
    expect(editor.closed).toBe(true);
    expect(link.asked).toEqual([]);
    expect(link.listening).toBe(0);
  });
});

describe("what is sent to Neovim", () => {
  test("the Chat's edits are asked in order, and are the state at once", async () => {
    const { link, editor } = await opened();

    editor.set("@sr", 3);
    editor.replace(0, 3, "@src/main.ts ");
    editor.marks([{ from: 0, to: 12, opens: "Fix the login" }]);
    editor.hint(null);
    await settled();

    expect(editor.state).toEqual({ text: "@src/main.ts ", caret: 13, anchor: 13, inserting: true });
    expect(link.asked).toEqual([
      { op: "set", editor: "e1", text: "@sr", caret: 3 },
      { op: "replace", editor: "e1", from: 0, to: 3, text: "@src/main.ts " },
      { op: "marks", editor: "e1", ranges: [{ from: 0, to: 12 }] },
      { op: "hint", editor: "e1", text: null },
    ]);
  });

  test("keys and pastes are sent while the text can be written", async () => {
    const { link, editor } = await opened();

    editor.keys("<CR>");
    editor.paste("pasted");
    await settled();

    expect(link.asked).toEqual([
      { op: "keys", editor: "e1", keys: "<CR>" },
      { op: "paste", editor: "e1", text: "pasted" },
    ]);
  });

  test("keys and pastes are not sent while the text cannot be written", async () => {
    const { link, editor } = await opened();
    editor.writable = false;

    editor.keys("a");
    editor.paste("pasted");
    await settled();

    expect(link.asked).toEqual([]);
  });

  test("closing asks Neovim to close and answers the text it held, then hears no more", async () => {
    const { link, editor } = await opened();
    link.held = "kept";

    expect(await editor.close()).toBe("kept");
    expect(link.ops()).toEqual(["close"]);
    expect(link.listening).toBe(0);
  });

  test("closing one that already closed asks nothing and answers its last text", async () => {
    const { link, editor } = await opened();
    link.tell({
      notice: "changed",
      editor: "e1",
      text: "last",
      caret: 4,
      anchor: 4,
      inserting: true,
    });
    link.tell({ notice: "closed", editor: "e1" });

    expect(await editor.close()).toBe("last");
    expect(link.asked).toEqual([]);
  });
});
