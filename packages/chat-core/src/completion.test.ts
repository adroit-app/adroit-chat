import { describe, expect, test } from "vitest";
import {
  accept,
  argumentHint,
  Completer,
  type CompletionItem,
  type CompletionProvider,
  collect,
  commandProvider,
  completeAll,
  completionAsks,
  findTrigger,
  hostCommandOf,
  mergeCompletions,
  resourceLinks,
  withHostCommands,
} from "./completion.ts";

const slash: CompletionProvider = { trigger: "/", complete: async () => [] };
const at: CompletionProvider = { trigger: "@", complete: async () => [] };

describe("findTrigger", () => {
  test("a trigger at the start of a line starts a completion of what follows it", () => {
    expect(findTrigger("/ini", 4, [slash, at])).toEqual({
      provider: slash,
      asks: [{ provider: slash, query: "ini" }],
      start: 0,
      query: "ini",
    });
  });

  test("a trigger after whitespace starts one too", () => {
    expect(findTrigger("look at @src/ma", 15, [slash, at])).toMatchObject({
      provider: at,
      start: 8,
      query: "src/ma",
    });
    expect(findTrigger("first line\n/re", 14, [slash])).toMatchObject({ start: 11, query: "re" });
  });

  test("a trigger inside a word is just text", () => {
    expect(findTrigger("a/b", 3, [slash])).toBeNull();
    expect(findTrigger("me@example.com", 14, [at])).toBeNull();
  });

  test("whitespace after the query ends the completion", () => {
    expect(findTrigger("/init now", 9, [slash])).toBeNull();
  });

  test("only the text before the caret counts", () => {
    expect(findTrigger("/init now", 3, [slash])).toMatchObject({ query: "in" });
  });

  test("a provider's trigger may be a pattern", () => {
    const hash: CompletionProvider = { trigger: /#/, complete: async () => [] };
    expect(findTrigger("see #12", 7, [hash])).toMatchObject({ provider: hash, query: "12" });
  });
});

describe("findTrigger with providers that share a trigger", () => {
  const sessions: CompletionProvider = { trigger: "#", prefix: "s", complete: async () => [] };
  const terminals: CompletionProvider = { trigger: "#", prefix: "t", complete: async () => [] };
  const issues: CompletionProvider = { trigger: "#", complete: async () => [] };

  test("a bare trigger asks every provider of it, each with what follows it", () => {
    expect(findTrigger("see #fix", 8, [slash, sessions, terminals])?.asks).toEqual([
      { provider: sessions, query: "fix" },
      { provider: terminals, query: "fix" },
    ]);
  });

  test("a kind prefix asks only the provider that answers it, with what follows the prefix", () => {
    expect(findTrigger("see #s:fix", 10, [sessions, terminals])).toMatchObject({
      provider: sessions,
      start: 4,
      query: "s:fix",
      asks: [{ provider: sessions, query: "fix" }],
    });
  });

  test("a prefix no provider answers is asked of them all as written", () => {
    expect(findTrigger("#x:1", 4, [sessions, issues])?.asks).toEqual([
      { provider: sessions, query: "x:1" },
      { provider: issues, query: "x:1" },
    ]);
  });

  test("a single provider is asked as before", () => {
    expect(findTrigger("@src", 4, [at])?.asks).toEqual([{ provider: at, query: "src" }]);
  });
});

describe("completionAsks", () => {
  test("what a host's own input asks: the providers of the trigger, as the composer would", () => {
    const sessions: CompletionProvider = { trigger: "#", prefix: "s", complete: async () => [] };
    const pattern: CompletionProvider = { trigger: /[#!]/, complete: async () => [] };
    expect(completionAsks([slash, sessions, pattern], "#", "s:a")).toEqual([
      { provider: sessions, query: "a" },
    ]);
    expect(completionAsks([slash, sessions, pattern], "#", "a")).toHaveLength(2);
    expect(completionAsks([slash, sessions], "?", "a")).toEqual([]);
  });
});

describe("mergeCompletions", () => {
  const item = (label: string, kind: string): CompletionItem => ({
    label,
    insertText: label,
    kind,
  });

  test("the lists of several providers are joined, grouped by kind in the order kinds come", () => {
    expect(
      mergeCompletions([
        [item("fix-login", "session"), item("dev", "terminal")],
        [item("logs", "terminal"), item("review", "session"), item("note", "memo")],
      ]).map((i) => i.label),
    ).toEqual(["fix-login", "review", "dev", "logs", "note"]);
  });

  test("one provider's list stays in its own order", () => {
    const list = [item("a.ts", "file"), item("lib/", "directory"), item("b.ts", "file")];
    expect(mergeCompletions([list])).toEqual(list);
  });
});

describe("completeAll", () => {
  test("asks every provider and merges what they answer, streamed or not", async () => {
    const asks = [
      {
        provider: {
          trigger: "#",
          prefix: "s",
          complete: (q: string) => [{ label: `s-${q}`, insertText: `#s:${q}`, kind: "session" }],
        },
        query: "a",
      },
      {
        provider: {
          trigger: "#",
          prefix: "t",
          async *complete(q: string) {
            yield [{ label: `t-${q}`, insertText: `#t:${q}`, kind: "terminal" }];
          },
        },
        query: "a",
      },
    ];
    const items = await completeAll(asks, new AbortController().signal);
    expect(items.map((i) => i.label)).toEqual(["s-a", "t-a"]);
  });
});

describe("accept", () => {
  const file: CompletionItem = { label: "main.ts", insertText: "@src/main.ts", kind: "file" };
  const dir: CompletionItem = { label: "lib/", insertText: "@src/lib/", kind: "directory" };

  test("an item replaces the trigger and its query, followed by a space", () => {
    expect(accept("see @src/ma and", { start: 4, end: 11 }, file)).toEqual({
      text: "see @src/main.ts  and",
      caret: 17,
      again: false,
    });
  });

  test("a directory keeps the completion going inside it", () => {
    expect(accept("@sr", { start: 0, end: 3 }, dir)).toEqual({
      text: "@src/lib/",
      caret: 9,
      again: true,
    });
  });
});

describe("commandProvider", () => {
  const commands = [
    { name: "init", description: "Write CLAUDE.md" },
    { name: "review", description: "Review a PR", input: { hint: "<pr>" } },
    // A skill comes from acp-adapter as a command like any other, described.
    { name: "pdf", description: "Read and fill PDF forms", input: { hint: "<file>" } },
  ];

  test("lists the agent's commands whose names start with the query", async () => {
    const provider = commandProvider(() => commands as never);
    const items = await collect(provider.complete("re", { signal: new AbortController().signal }));
    expect(items).toEqual([
      {
        label: "/review",
        insertText: "/review",
        detail: "Review a PR",
        kind: "command",
        hint: "<pr>",
      },
    ]);
  });

  test("reads ACP v2's command shape: its type and its text input's hint", async () => {
    const v2 = [
      {
        type: "command",
        name: "review",
        description: "Review a PR",
        input: { type: "text", hint: "<pr>" },
      },
      { type: "_skill", name: "pdf", description: "Read PDFs" },
    ];
    const provider = commandProvider(() => v2 as never);
    const items = await collect(provider.complete("", { signal: new AbortController().signal }));
    expect(items.map((i) => [i.label, i.insertText])).toEqual([
      ["/review", "/review"],
      ["/pdf", "/pdf"],
    ]);
  });

  test("a skill is listed as acp-adapter sends it: a command with its description and hint", async () => {
    const provider = commandProvider(() => commands as never);
    const items = await collect(provider.complete("p", { signal: new AbortController().signal }));
    expect(items[0]).toEqual({
      label: "/pdf",
      insertText: "/pdf",
      detail: "Read and fill PDF forms",
      kind: "command",
      hint: "<file>",
    });
  });
});

describe("withHostCommands", () => {
  const agent = [
    { name: "init", description: "Write CLAUDE.md" },
    { name: "resume", description: "The agent's own resume" },
  ];
  const host = [{ name: "resume", description: "Continue another session here" }];

  test("lists the host's commands first, over the agent's of the same name", () => {
    expect(withHostCommands(agent as never, host as never)).toEqual([
      { name: "resume", description: "Continue another session here" },
      { name: "init", description: "Write CLAUDE.md" },
    ]);
  });

  test("leaves the agent's commands as they are when the host has none", () => {
    expect(withHostCommands(agent as never, [])).toBe(agent);
  });
});

describe("hostCommandOf", () => {
  const host = [{ name: "resume", description: "Continue another session here" }];

  test("names the host's command a prompt is, with what is written after it", () => {
    expect(hostCommandOf("/resume", host as never)).toEqual({ name: "resume", input: "" });
    expect(hostCommandOf("  /resume  fix login \n", host as never)).toEqual({
      name: "resume",
      input: "fix login",
    });
  });

  test("leaves a prompt that only starts like one, or names another command, to the agent", () => {
    expect(hostCommandOf("/resumed", host as never)).toBeNull();
    expect(hostCommandOf("/init", host as never)).toBeNull();
    expect(hostCommandOf("please /resume", host as never)).toBeNull();
    expect(hostCommandOf("/resume", [])).toBeNull();
  });
});

describe("Completer", () => {
  const tick = (ms: number) => new Promise((r) => setTimeout(r, ms));

  test("asks the provider once the typing settles, with the latest query", async () => {
    const asked: string[] = [];
    const provider: CompletionProvider = {
      trigger: "@",
      async complete(query) {
        asked.push(query);
        return [{ label: query, insertText: query, kind: "file" }];
      },
    };
    const shown: string[][] = [];
    const completer = new Completer(10, (items) => shown.push(items.map((i) => i.label)));
    completer.update(provider, "s");
    completer.update(provider, "sr");
    completer.update(provider, "src");
    await tick(40);
    expect(asked).toEqual(["src"]);
    expect(shown.at(-1)).toEqual(["src"]);
  });

  test("a stale query is aborted and its answer never shown", async () => {
    const signals: AbortSignal[] = [];
    const provider: CompletionProvider = {
      trigger: "@",
      async complete(query, { signal }) {
        signals.push(signal);
        await tick(query === "slow" ? 50 : 1);
        return [{ label: query, insertText: query, kind: "file" }];
      },
    };
    const shown: string[][] = [];
    const completer = new Completer(0, (items) => shown.push(items.map((i) => i.label)));
    completer.update(provider, "slow");
    await tick(5);
    completer.update(provider, "fast");
    await tick(80);
    expect(signals[0]?.aborted).toBe(true);
    expect(shown.flat()).not.toContain("slow");
    expect(shown.at(-1)).toEqual(["fast"]);
  });

  test("items a provider streams are shown as they come", async () => {
    const provider: CompletionProvider = {
      trigger: "@",
      async *complete() {
        yield [{ label: "a", insertText: "a", kind: "file" as const }];
        yield [{ label: "b", insertText: "b", kind: "file" as const }];
      },
    };
    const shown: string[][] = [];
    const completer = new Completer(0, (items) => shown.push(items.map((i) => i.label)));
    completer.update(provider, "");
    await tick(10);
    expect(shown.at(-1)).toEqual(["a", "b"]);
  });

  test("several providers are asked at once, their lists merged as each answers", async () => {
    let release: () => void = () => {};
    const slow = new Promise<void>((r) => {
      release = r;
    });
    const sessions: CompletionProvider = {
      trigger: "#",
      prefix: "s",
      async complete() {
        await slow;
        return [{ label: "fix-login", insertText: "#s:fix-login", kind: "session" }];
      },
    };
    const terminals: CompletionProvider = {
      trigger: "#",
      prefix: "t",
      complete: () => [{ label: "dev", insertText: "#t:dev", kind: "terminal" }],
    };
    const shown: string[][] = [];
    const completer = new Completer(0, (items) => shown.push(items.map((i) => i.label)));
    completer.update([
      { provider: sessions, query: "" },
      { provider: terminals, query: "" },
    ]);
    await tick(10);
    expect(shown.at(-1)).toEqual(["dev"]);
    release();
    await tick(10);
    expect(shown.at(-1)).toEqual(["fix-login", "dev"]);
  });

  test("remembers which provider listed each item, to resolve it by", async () => {
    const sessions: CompletionProvider = {
      trigger: "#",
      prefix: "s",
      complete: () => [{ label: "a", insertText: "#s:a", kind: "session" }],
    };
    const terminals: CompletionProvider = {
      trigger: "#",
      prefix: "t",
      complete: () => [{ label: "b", insertText: "#t:b", kind: "terminal" }],
    };
    let shown: CompletionItem[] = [];
    const completer = new Completer(0, (items) => {
      shown = items;
    });
    completer.update([
      { provider: sessions, query: "" },
      { provider: terminals, query: "" },
    ]);
    await tick(10);
    expect(shown.map((i) => completer.sourceOf(i))).toEqual([sessions, terminals]);
    expect(completer.sourceOf({ label: "x", insertText: "x", kind: "file" })).toBeNull();
  });

  test("closing aborts what is in flight", async () => {
    let signal: AbortSignal | undefined;
    const provider: CompletionProvider = {
      trigger: "@",
      async complete(_, context) {
        signal = context.signal;
        await tick(20);
        return [];
      },
    };
    const completer = new Completer(0, () => {});
    completer.update(provider, "x");
    await tick(2);
    completer.close();
    expect(signal?.aborted).toBe(true);
  });
});

describe("resourceLinks", () => {
  test("paths accepted and still written as @path become resource links", () => {
    const accepted = [
      {
        label: "main.ts",
        insertText: "@src/main.ts",
        kind: "file" as const,
        uri: "file:///w/src/main.ts",
      },
      { label: "gone.ts", insertText: "@gone.ts", kind: "file" as const, uri: "file:///w/gone.ts" },
    ];
    expect(resourceLinks("look at @src/main.ts please", accepted)).toEqual([
      {
        type: "resource_link",
        uri: "file:///w/src/main.ts",
        name: "src/main.ts",
        _meta: { adroitChat: { mention: "@src/main.ts" } },
      },
    ]);
  });

  test.each([
    ["shot.png", "image/png"],
    ["photo.jpg", "image/jpeg"],
    ["photo.JPEG", "image/jpeg"],
    ["spin.gif", "image/gif"],
    ["Pic.WebP", "image/webp"],
  ])("a path to an image file, %s, is linked with its image type", (file, mimeType) => {
    const accepted = [
      { label: file, insertText: `@${file}`, kind: "file" as const, uri: `file:///w/${file}` },
    ];
    expect(resourceLinks(`see @${file}`, accepted)).toEqual([
      {
        type: "resource_link",
        uri: `file:///w/${file}`,
        name: file,
        mimeType,
        _meta: { adroitChat: { mention: `@${file}` } },
      },
    ]);
  });

  test("a path to any other file, or one only named like an image, has no type", () => {
    const accepted = ["icon.svg", "notes.png.md", "png", "a.png/b"].map((file) => ({
      label: file,
      insertText: `@${file}`,
      kind: "file" as const,
      uri: `file:///w/${file}`,
    }));
    const links = resourceLinks(accepted.map((a) => a.insertText).join(" "), accepted);
    expect(links.map((l) => "mimeType" in l)).toEqual([false, false, false, false]);
  });
});

describe("argumentHint", () => {
  const commands = [
    { name: "review", description: "Review a PR", input: { hint: "<pr>" } },
    { name: "compact", description: "Compact the context" },
  ];

  test("a command written with nothing after it yet shows what it takes", () => {
    expect(argumentHint("/review ", commands as never)).toBe("<pr>");
  });

  test("the hint goes once the argument is begun, or for a command that takes none", () => {
    expect(argumentHint("/review 12", commands as never)).toBeNull();
    expect(argumentHint("/review", commands as never)).toBeNull();
    expect(argumentHint("/compact ", commands as never)).toBeNull();
    expect(argumentHint("/unknown ", commands as never)).toBeNull();
    expect(argumentHint("see /review ", commands as never)).toBeNull();
  });
});
