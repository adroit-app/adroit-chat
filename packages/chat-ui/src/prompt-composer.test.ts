import type {
  AvailableCommand,
  CompletionItem,
  CompletionProvider,
  TextReferences,
} from "@adroit-app/chat-core";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { type Keymap, keymapOf } from "./keymap.ts";
import { type ComposedInput, Composer, type ComposerHost } from "./prompt-composer.ts";
import {
  type MarkRange,
  PromptChangeEvent,
  PromptOpenEvent,
  type PromptState,
} from "./prompt-input.ts";

/** An input that keeps what the composer asks of it, and changes as a user would. */
class FakeInput extends EventTarget implements ComposedInput {
  readonly element = new EventTarget();
  state: PromptState = { text: "", caret: 0, anchor: 0, inserting: true };
  readonly calls: Array<[string, ...unknown[]]> = [];
  marked: readonly MarkRange[] = [];
  hinted: string | null = null;
  placeheld = "";

  set(text: string, caret = text.length): void {
    this.calls.push(["set", text, caret]);
    this.state = { ...this.state, text, caret, anchor: caret };
  }

  replace(from: number, to: number, text: string): void {
    this.calls.push(["replace", from, to, text]);
    const next = this.state.text.slice(0, from) + text + this.state.text.slice(to);
    this.state = {
      ...this.state,
      text: next,
      caret: from + text.length,
      anchor: from + text.length,
    };
  }

  marks(ranges: readonly MarkRange[]): void {
    this.marked = ranges;
  }

  hint(text: string | null): void {
    this.hinted = text;
  }

  placeholder(text: string): void {
    this.placeheld = text;
  }

  editable(): void {}
  focus(): void {}

  /** The user writes `text`, the caret at `caret` or at its end. */
  type(text: string, caret = text.length, anchor = caret): void {
    this.state = { ...this.state, text, caret, anchor };
    this.dispatchEvent(new PromptChangeEvent(this.state));
  }

  /** A key pressed in the input, as the input's element sees it. */
  press(key: string, mods: Partial<KeyboardEventInit> = {}): Event {
    const e = Object.assign(new Event("keydown", { cancelable: true }), {
      key,
      ctrlKey: false,
      metaKey: false,
      shiftKey: false,
      altKey: false,
      isComposing: false,
      ...mods,
    });
    this.element.dispatchEvent(e);
    return e;
  }

  paste(files: File[]): Event {
    const e = Object.assign(new Event("paste", { cancelable: true }), {
      clipboardData: { files, types: files.length > 0 ? ["Files"] : ["text/plain"] },
    });
    this.element.dispatchEvent(e);
    return e;
  }
}

const SRC: CompletionItem = {
  label: "src/main.ts",
  insertText: "@src/main.ts",
  kind: "file",
  uri: "file:///w/src/main.ts",
};

function files(): CompletionProvider & { queries: string[] } {
  const queries: string[] = [];
  return {
    trigger: "@",
    queries,
    complete: (query) => {
      queries.push(query);
      return [SRC];
    },
  };
}

interface Host extends ComposerHost {
  drafts: string[];
  submitted: number;
  attached: File[][];
  stopped: number;
  closed: number;
}

function host(
  options: {
    providers?: CompletionProvider[];
    keymap?: Keymap;
    history?: string[];
    commands?: AvailableCommand[];
    stops?: boolean;
    references?: TextReferences;
  } = {},
): Host {
  const h: Host = {
    drafts: [],
    submitted: 0,
    attached: [],
    stopped: 0,
    closed: 0,
    providers: () => options.providers ?? [],
    commandProvider: () => null,
    commands: () => options.commands ?? [],
    keymap: () => options.keymap ?? keymapOf(null, false),
    references: () => options.references ?? null,
    history: () => options.history ?? [],
    attach: (f) => h.attached.push(f),
    submit: () => h.submitted++,
    stopKey: () => {
      if (!options.stops) return false;
      h.stopped++;
      return true;
    },
    cancelResolution: () => {},
    draftChanged: (text) => h.drafts.push(text),
    changed: () => {},
    inputClosed: () => {
      h.closed++;
    },
  };
  return h;
}

function composerOver(h: Host): { composer: Composer; input: FakeInput } {
  const composer = new Composer(h);
  const input = new FakeInput();
  composer.bind(input);
  return { composer, input };
}

/** A composer over an input with `@src/main.ts ` accepted from `@sr`. */
async function accepted(): Promise<{ composer: Composer; input: FakeInput; h: Host }> {
  const h = host({ providers: [files()] });
  const { composer, input } = composerOver(h);
  input.type("@sr");
  await vi.runAllTimersAsync();
  composer.accept(SRC);
  return { composer, input, h };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("completion through a prompt input", () => {
  test("opens for the word the caret ends, asking the trigger's providers what follows it", async () => {
    const provider = files();
    const { composer, input } = composerOver(host({ providers: [provider] }));

    input.type("@sr");
    await vi.runAllTimersAsync();

    expect(composer.completion?.range).toEqual({ start: 0, end: 3 });
    expect(provider.queries).toEqual(["sr"]);
    expect(composer.completion?.items).toEqual([SRC]);
  });

  test("stays closed while the input is not inserting text", () => {
    const { composer, input } = composerOver(host({ providers: [files()] }));
    input.state = { ...input.state, inserting: false };

    input.type("@sr");

    expect(composer.completion).toBeNull();
  });

  test("accepting an item replaces the word typed through the input, a space after it", async () => {
    const { composer, input } = await accepted();

    expect(input.calls).toContainEqual(["replace", 0, 3, "@src/main.ts "]);
    expect(composer.draft).toBe("@src/main.ts ");
    expect(composer.completion).toBeNull();
  });

  test("Tab accepts the chosen item, and is kept from the input", async () => {
    const { input } = composerOver(host({ providers: [files()] }));
    input.type("@sr");
    await vi.runAllTimersAsync();

    const tab = input.press("Tab");

    expect(tab.defaultPrevented).toBe(true);
    expect(input.state.text).toBe("@src/main.ts ");
  });
});

describe("mention tokens through a prompt input", () => {
  test("an accepted mention is drawn as a mark over where it is written", async () => {
    const { input } = await accepted();

    expect(input.marked).toEqual([{ from: 0, to: 12 }]);
  });

  test("what the host opens by its name is marked as it is typed, and opened when clicked", () => {
    const opened: string[] = [];
    const references: TextReferences = {
      find: (text) => {
        const at = text.indexOf("#k2m4");
        return at < 0 ? [] : [{ from: at, to: at + 5, title: "Fix the login" }];
      },
      open: (reference) => opened.push(reference),
    };
    const { input } = composerOver(host({ references }));

    input.type("ask #k2m");
    expect(input.marked).toEqual([]);
    input.type("ask #k2m4");
    expect(input.marked).toEqual([{ from: 4, to: 9, opens: "Fix the login" }]);

    input.dispatchEvent(new PromptOpenEvent("#k2m4"));
    expect(opened).toEqual(["#k2m4"]);
    expect(input.state.text).toBe("ask #k2m4");
  });

  test("clicking a name leaves no completion open on it", async () => {
    const references: TextReferences = {
      find: () => [{ from: 0, to: 3 }],
      open: () => {},
    };
    const { composer, input } = composerOver(host({ providers: [files()], references }));
    input.type("@sr", 2);
    await vi.runAllTimersAsync();
    expect(composer.completion).not.toBeNull();

    input.dispatchEvent(new PromptOpenEvent("@sr"));
    await vi.runAllTimersAsync();

    expect(composer.completion).toBeNull();
  });

  test("text put in the place of another is marked anew, alike as its marks may be", () => {
    const references: TextReferences = {
      find: () => [{ from: 0, to: 5, title: "Claude" }],
      open: () => {},
    };
    const { composer, input } = composerOver(host({ references }));
    composer.setDraft("#k2m4 a");
    input.marked = [];

    composer.setDraft("#p7q9 a");

    expect(input.marked).toEqual([{ from: 0, to: 5, opens: "Claude" }]);
  });

  test("a name the host comes to know is marked in the draft written before", () => {
    const h = host();
    const { composer, input } = composerOver(h);
    input.type("#k2m4");
    expect(input.marked).toEqual([]);

    h.references = () => ({ find: () => [{ from: 0, to: 5 }], open: () => {} });
    composer.referencesChanged();

    expect(input.marked).toEqual([{ from: 0, to: 5, opens: "#k2m4" }]);
  });

  test("a mention edited inside is no longer marked", async () => {
    const { input } = await accepted();

    input.type("@src/mainx.ts ");

    expect(input.marked).toEqual([]);
  });

  test("Backspace that reaches into a token takes the whole token out through replace", async () => {
    const { composer, input } = await accepted();
    input.type("@src/main.ts", 12);

    const backspace = input.press("Backspace");

    expect(backspace.defaultPrevented).toBe(true);
    expect(input.calls).toContainEqual(["replace", 0, 12, ""]);
    expect(composer.draft).toBe("");
  });

  test("Backspace with text selected is left to the input", async () => {
    const { input } = await accepted();
    input.type("@src/main.ts", 12, 4);

    expect(input.press("Backspace").defaultPrevented).toBe(false);
    expect(input.press("Delete").defaultPrevented).toBe(false);
  });
});

describe("recall through a prompt input", () => {
  test("the previous-prompt key writes the earlier prompt with set, the caret at its end", () => {
    const { composer, input } = composerOver(host({ history: ["first", "second"] }));
    input.type("unfinished");

    const key = input.press("p", { ctrlKey: true });

    expect(key.defaultPrevented).toBe(true);
    expect(input.calls.at(-1)).toEqual(["set", "second", 6]);
    expect(composer.draft).toBe("second");
  });

  test("going past the latest writes the unfinished text back", () => {
    const { composer, input } = composerOver(host({ history: ["first"] }));
    input.type("unfinished");
    input.press("p", { ctrlKey: true });

    input.press("n", { ctrlKey: true });

    expect(composer.draft).toBe("unfinished");
  });
});

describe("the keys the composer takes from a prompt input", () => {
  test("the send key is prevented and sends", () => {
    const h = host();
    const { input } = composerOver(h);
    input.type("hello");

    const send = input.press("Enter", { ctrlKey: true });

    expect(send.defaultPrevented).toBe(true);
    expect(h.submitted).toBe(1);
  });

  test("a key the composer does not act on is left to the input", () => {
    const { input } = composerOver(host());

    expect(input.press("a").defaultPrevented).toBe(false);
  });

  test("a literal Enter bound to a new line is left to the input to write", () => {
    const { input } = composerOver(host());

    expect(input.press("Enter").defaultPrevented).toBe(false);
    expect(input.calls.filter(([name]) => name === "replace")).toEqual([]);
  });

  test("another key bound to a new line writes it through replace at the caret", () => {
    const { composer, input } = composerOver(
      host({ keymap: keymapOf({ newline: ["Ctrl+j"] }, false) }),
    );
    input.type("ab", 1);

    const key = input.press("j", { ctrlKey: true });

    expect(key.defaultPrevented).toBe(true);
    expect(input.calls.at(-1)).toEqual(["replace", 1, 1, "\n"]);
    expect(composer.draft).toBe("a\nb");
  });

  test("another key bound to a new line writes it in place of the selected text", () => {
    const { composer, input } = composerOver(
      host({ keymap: keymapOf({ newline: ["Ctrl+j"] }, false) }),
    );
    input.type("abcd", 1, 3);

    input.press("j", { ctrlKey: true });

    expect(input.calls.at(-1)).toEqual(["replace", 1, 3, "\n"]);
    expect(composer.draft).toBe("a\nd");
  });

  test("a key typed while composing text is left to the input", () => {
    const h = host();
    const { input } = composerOver(h);

    const send = input.press("Enter", { ctrlKey: true, isComposing: true });

    expect(send.defaultPrevented).toBe(false);
    expect(h.submitted).toBe(0);
  });

  test("the stop key the host acts on is prevented", () => {
    const h = host({ stops: true });
    const { input } = composerOver(h);

    expect(input.press("c", { ctrlKey: true }).defaultPrevented).toBe(true);
    expect(h.stopped).toBe(1);
  });

  test("the stop key with text selected in the input is left to it, to copy", () => {
    const h = host({ stops: true });
    const { input } = composerOver(h);
    input.type("copy me", 0, 4);

    expect(input.press("c", { ctrlKey: true }).defaultPrevented).toBe(false);
    expect(h.stopped).toBe(0);
  });

  test("while the input is not inserting text only the send and stop keys act", async () => {
    const h = host({ history: ["first"], stops: true });
    const { composer, input } = composerOver(h);
    input.state = { text: "", caret: 0, anchor: 0, inserting: false };

    expect(input.press("p", { ctrlKey: true }).defaultPrevented).toBe(false);
    expect(composer.draft).toBe("");
    expect(input.press("Enter", { ctrlKey: true }).defaultPrevented).toBe(true);
    expect(input.press("c", { ctrlKey: true }).defaultPrevented).toBe(true);
    expect(h.submitted).toBe(1);
    expect(h.stopped).toBe(1);
  });

  test("Backspace in an empty text is left to the input", () => {
    const { input } = composerOver(host());

    expect(input.press("Backspace").defaultPrevented).toBe(false);
  });
});

describe("pasting into a prompt input", () => {
  test("pasted images are attached and kept from the input", () => {
    const h = host();
    const { input } = composerOver(h);
    const image = new File([new Uint8Array([1])], "shot.png", { type: "image/png" });

    const paste = input.paste([image]);

    expect(paste.defaultPrevented).toBe(true);
    expect(h.attached).toEqual([[image]]);
  });

  test("pasted text is left to the input", () => {
    const h = host();
    const { input } = composerOver(h);

    expect(input.paste([]).defaultPrevented).toBe(false);
    expect(h.attached).toEqual([]);
  });
});

describe("the draft and a prompt input", () => {
  test("the input's change is the draft, told to the host once", () => {
    const h = host();
    const { composer, input } = composerOver(h);

    input.type("hi");
    input.type("hi", 0);

    expect(composer.draft).toBe("hi");
    expect(h.drafts).toEqual(["hi"]);
  });

  test("a draft the host sets reaches the input with set", () => {
    const h = host();
    const { composer, input } = composerOver(h);

    composer.setDraft("from the host");

    expect(input.calls.at(-1)).toEqual(["set", "from the host", 13]);
    expect(h.drafts).toEqual(["from the host"]);
  });

  test("an echo of the composer's own edit tells the host nothing more", async () => {
    const { input, h } = await accepted();
    const told = h.drafts.length;

    input.type(input.state.text, input.state.caret);

    expect(h.drafts).toHaveLength(told);
  });

  test("an input it is given starts with its draft, and the one before is no longer heard", () => {
    const h = host();
    const { composer, input } = composerOver(h);
    input.type("kept");
    const next = new FakeInput();

    composer.bind(next);
    input.type("old");

    expect(next.calls).toContainEqual(["set", "kept", 4]);
    expect(composer.draft).toBe("kept");
  });

  test("a command's argument hint is given to the input while nothing follows it", () => {
    const commands: AvailableCommand[] = [
      {
        type: "command",
        name: "review",
        description: "",
        input: { type: "text", hint: "PR number" },
      },
    ];
    const { input } = composerOver(host({ commands }));

    input.type("/review ");
    expect(input.hinted).toBe("PR number");

    input.type("/review 1");
    expect(input.hinted).toBeNull();
  });
});

describe("an input that closes", () => {
  test("is told to the host, which is then given the draft it last held", () => {
    const h = host();
    const { composer, input } = composerOver(h);
    input.type("unsent");

    input.dispatchEvent(new Event("prompt-closed"));

    expect(h.closed).toBe(1);
    expect(composer.draft).toBe("unsent");
  });

  test("is no longer heard", () => {
    const h = host();
    const { composer, input } = composerOver(h);
    input.dispatchEvent(new Event("prompt-closed"));

    input.type("late");

    expect(composer.draft).toBe("");
    expect(composer.input).toBeNull();
  });

  test("closing one the composer no longer takes from is not told", () => {
    const h = host();
    const { composer, input } = composerOver(h);
    composer.bind(new FakeInput());

    input.dispatchEvent(new Event("prompt-closed"));

    expect(h.closed).toBe(0);
  });
});

describe("the prompt the agent suggests next", () => {
  const PLACEHOLDER = "Ask anything";

  function suggesting(suggestion: string | null = "run the tests") {
    const h = host();
    const { composer, input } = composerOver(h);
    composer.view({ placeholder: PLACEHOLDER, editable: "editable", suggestion });
    return { composer, input, h };
  }

  test("is drawn faintly in an empty draft, in place of the placeholder", () => {
    const { input } = suggesting();

    expect(input.hinted).toBe("run the tests");
    expect(input.placeheld).toBe("");
  });

  test("leaves once the user writes, and the placeholder with it comes back once the draft is empty", () => {
    const { input } = suggesting();

    input.type("f");
    expect(input.hinted).toBeNull();

    input.type("");
    expect(input.hinted).toBe("run the tests");
  });

  test("without one, the placeholder is shown", () => {
    const { input } = suggesting(null);

    expect(input.hinted).toBeNull();
    expect(input.placeheld).toBe(PLACEHOLDER);
  });

  test("Tab writes it as the draft, the caret at its end, and is kept from the input", () => {
    const { composer, input, h } = suggesting();

    const e = input.press("Tab");

    expect(e.defaultPrevented).toBe(true);
    expect(composer.draft).toBe("run the tests");
    expect(input.calls).toContainEqual(["set", "run the tests", 13]);
    expect(h.drafts).toEqual(["run the tests"]);
    expect(input.hinted).toBeNull();
  });

  test("the right arrow writes it too, as the caret of an empty draft is at its end", () => {
    const { composer, input } = suggesting();

    expect(input.press("ArrowRight").defaultPrevented).toBe(true);
    expect(composer.draft).toBe("run the tests");
  });

  test("the send key does not send it: an empty draft sends nothing", () => {
    const { input, h } = suggesting();

    input.press("Enter", { ctrlKey: true });

    expect(h.submitted).toBe(1);
    expect(input.state.text).toBe("");
  });

  test("Tab with modifiers, or with no suggestion, is left to the input", () => {
    expect(suggesting().input.press("Tab", { shiftKey: true }).defaultPrevented).toBe(false);
    expect(suggesting(null).input.press("Tab").defaultPrevented).toBe(false);
  });

  test("Tab in a draft that is not empty is left to the input", () => {
    const { input } = suggesting();
    input.type("f");

    expect(input.press("Tab").defaultPrevented).toBe(false);
  });

  test("is not offered while the draft cannot be written", () => {
    const h = host();
    const { composer, input } = composerOver(h);
    composer.view({ placeholder: PLACEHOLDER, editable: "readonly", suggestion: "run the tests" });

    expect(input.hinted).toBeNull();
    expect(input.press("Tab").defaultPrevented).toBe(false);
  });

  test("is not taken while the input does not insert text, as in Neovim's normal mode", () => {
    const { composer, input } = suggesting();
    input.state = { ...input.state, inserting: false };

    input.press("Tab");

    expect(composer.draft).toBe("");
  });
});

describe("the suggestion the composer offers", () => {
  test("is told while it is drawn, for the Chat to describe to a screen reader", () => {
    const h = host();
    const { composer, input } = composerOver(h);
    composer.view({ placeholder: "", editable: "editable", suggestion: "run the tests" });

    expect(composer.suggested).toBe("run the tests");

    input.type("f");
    expect(composer.suggested).toBeNull();
  });
});
