import { describe, expect, test } from "vitest";
import type { ContentBlock } from "./acp.ts";
import { type CompletionItem, type CompletionProvider, linkOf } from "./completion.ts";
import {
  linkMentions,
  Mentions,
  RESOLVE_TIMEOUT_MS,
  RESOLVED_MAX_BYTES,
  tokenEdit,
} from "./mentions.ts";

const file: CompletionItem = {
  label: "main.ts",
  insertText: "@src/main.ts",
  kind: "file",
  uri: "file:///w/src/main.ts",
};
const session: CompletionItem = {
  label: "fix-login",
  insertText: "#s:fix-login",
  kind: "session",
  uri: "adroit://session/fix-login",
};
const transcript = (item: CompletionItem): ContentBlock =>
  ({
    type: "resource",
    resource: { uri: item.uri, mimeType: "text/plain", text: `the ${item.label} transcript` },
  }) as ContentBlock;

const resolving = (resolve: CompletionProvider["resolve"], prefix = "s"): CompletionProvider => ({
  trigger: "#",
  prefix,
  complete: () => [],
  resolve,
});
const sessions = resolving((item) => transcript(item));
const files: CompletionProvider = { trigger: "@", complete: () => [] };
const never = () => new AbortController().signal;
const tick = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("Mentions without a resolver", () => {
  test("a path accepted and still written is sent as a resource_link labelled as written", async () => {
    const mentions = new Mentions();
    mentions.accept(file, files);
    expect(await mentions.resolve("look at @src/main.ts", never())).toEqual({
      type: "resolved",
      blocks: [
        {
          type: "resource_link",
          uri: "file:///w/src/main.ts",
          name: "src/main.ts",
          _meta: { adroitChat: { mention: "@src/main.ts" } },
        },
      ],
    });
  });

  test("an item taken out of the text again is not sent", async () => {
    const mentions = new Mentions();
    mentions.accept(file, files);
    expect(await mentions.resolve("never mind", never())).toEqual({ type: "resolved", blocks: [] });
  });

  test("an item with neither a uri nor a resolver is not kept", () => {
    const mentions = new Mentions();
    mentions.accept({ label: "/init", insertText: "/init", kind: "command" }, files);
    expect(mentions.needsResolving("/init")).toBe(false);
    expect(mentions.size).toBe(0);
  });

  test("needs no resolving, so a host can send at once", () => {
    const mentions = new Mentions();
    mentions.accept(file, files);
    expect(mentions.needsResolving("@src/main.ts")).toBe(false);
    expect(mentions.links("@src/main.ts")).toEqual([
      {
        type: "resource_link",
        uri: "file:///w/src/main.ts",
        name: "src/main.ts",
        _meta: { adroitChat: { mention: "@src/main.ts" } },
      },
    ]);
  });
});

describe("Mentions with a resolver", () => {
  test("an accepted item still written is sent as what its provider resolves it to", async () => {
    const mentions = new Mentions();
    mentions.accept(session, sessions);
    expect(mentions.needsResolving("see #s:fix-login")).toBe(true);
    expect(await mentions.resolve("see #s:fix-login", never())).toEqual({
      type: "resolved",
      blocks: [
        {
          type: "resource",
          resource: {
            uri: "adroit://session/fix-login",
            mimeType: "text/plain",
            text: "the fix-login transcript",
          },
          _meta: { adroitChat: { mention: "#s:fix-login" } },
        },
      ],
    });
  });

  test("the resolver is asked only when the prompt is sent, once per item written", async () => {
    let asked = 0;
    const mentions = new Mentions();
    const counting = resolving((item) => {
      asked += 1;
      return transcript(item);
    });
    mentions.accept(session, counting);
    mentions.accept(session, counting);
    expect(asked).toBe(0);
    await mentions.resolve("#s:fix-login and #s:fix-login", never());
    expect(asked).toBe(1);
  });

  test("a resolver may answer with several blocks, from a promise", async () => {
    const mentions = new Mentions();
    mentions.accept(
      session,
      resolving(async () => [
        { type: "text", text: "a" } as ContentBlock,
        { type: "text", text: "b" } as ContentBlock,
      ]),
    );
    const resolved = await mentions.resolve("#s:fix-login", never());
    expect(resolved).toEqual({
      type: "resolved",
      blocks: [
        { type: "text", text: "a" },
        { type: "text", text: "b" },
      ],
    });
  });

  test("items with and without a resolver keep the order they were accepted in", async () => {
    const mentions = new Mentions();
    mentions.accept(file, files);
    mentions.accept(session, sessions);
    const resolved = await mentions.resolve("@src/main.ts #s:fix-login", never());
    expect(resolved.type === "resolved" && resolved.blocks.map((b) => b.type)).toEqual([
      "resource_link",
      "resource",
    ]);
  });

  test("a resolve that fails refuses the prompt with why", async () => {
    const mentions = new Mentions();
    mentions.accept(
      session,
      resolving(async () => {
        throw new Error("the session is gone");
      }),
    );
    expect(await mentions.resolve("#s:fix-login", never())).toEqual({
      type: "refused",
      reasons: ["#s:fix-login could not be read: the session is gone"],
    });
  });

  test("a resolve that runs past the bound is aborted and refuses the prompt", async () => {
    let signal: AbortSignal | undefined;
    const mentions = new Mentions({ timeout: 100 });
    mentions.accept(
      session,
      resolving((_, context) => {
        signal = context.signal;
        return new Promise<ContentBlock>(() => {});
      }),
    );
    const resolved = await mentions.resolve("#s:fix-login", never());
    expect(resolved).toEqual({
      type: "refused",
      reasons: ["#s:fix-login took longer than 0.1s to read"],
    });
    expect(signal?.aborted).toBe(true);
  });

  test("what the resolves bring together is bounded; more refuses the prompt", async () => {
    const mentions = new Mentions({ maxBytes: 100 });
    mentions.accept(
      session,
      resolving(() => ({ type: "text", text: "x".repeat(200) }) as ContentBlock),
    );
    const resolved = await mentions.resolve("#s:fix-login", never());
    expect(resolved.type).toBe("refused");
    expect(resolved.type === "refused" && resolved.reasons[0]).toMatch(
      /^The mentions come to 2\d\d B, more than the 100 B a prompt can carry$/,
    );
  });

  test("aborting stops the resolves in flight, through their signal", async () => {
    let signal: AbortSignal | undefined;
    const mentions = new Mentions();
    mentions.accept(
      session,
      resolving((_, context) => {
        signal = context.signal;
        return new Promise<ContentBlock>(() => {});
      }),
    );
    const resolved = mentions.resolve("#s:fix-login", never());
    await tick(1);
    expect(mentions.resolving).toBe(true);
    mentions.abort();
    expect(await resolved).toEqual({ type: "stopped" });
    expect(signal?.aborted).toBe(true);
    expect(mentions.resolving).toBe(false);
  });

  test("the signal it is given, such as the session closing, stops them too", async () => {
    let signal: AbortSignal | undefined;
    const closing = new AbortController();
    const mentions = new Mentions();
    mentions.accept(
      session,
      resolving((_, context) => {
        signal = context.signal;
        return new Promise<ContentBlock>(() => {});
      }),
    );
    const resolved = mentions.resolve("#s:fix-login", closing.signal);
    closing.abort();
    expect(await resolved).toEqual({ type: "stopped" });
    expect(signal?.aborted).toBe(true);
  });

  test("forgets what was accepted once cleared", () => {
    const mentions = new Mentions();
    mentions.accept(session, sessions);
    mentions.clear();
    expect(mentions.needsResolving("#s:fix-login")).toBe(false);
  });
});

describe("the bounds", () => {
  test("are a few seconds and comfortably under what a host takes for one message", () => {
    expect(RESOLVE_TIMEOUT_MS).toBeGreaterThanOrEqual(5_000);
    expect(RESOLVED_MAX_BYTES).toBeLessThan(32 * 1024 * 1024);
  });
});

describe("Mentions as tokens", () => {
  test("each accepted item written in the text is a token, wherever it is written", () => {
    const mentions = new Mentions();
    mentions.accept(file, files);
    mentions.accept(session, sessions);
    expect(mentions.tokens("#s:fix-login and @src/main.ts, #s:fix-login")).toEqual([
      { start: 0, end: 12 },
      { start: 17, end: 29 },
      { start: 31, end: 43 },
    ]);
  });

  test("text that only begins like an accepted item is no token", () => {
    const mentions = new Mentions();
    mentions.accept(session, sessions);
    expect(mentions.tokens("#s:fix-login2 x#s:fix-login")).toEqual([]);
  });
});

describe("tokenEdit", () => {
  const text = "see #s:fix-login now";
  const tokens = [{ start: 4, end: 16 }];

  test("Backspace at a token's end takes the whole token out", () => {
    expect(tokenEdit(text, 16, 16, "Backspace", tokens)).toEqual({
      text: "see  now",
      caret: 4,
    });
  });

  test("Backspace inside a token takes it out too", () => {
    expect(tokenEdit(text, 9, 9, "Backspace", tokens)).toEqual({ text: "see  now", caret: 4 });
  });

  test("Delete at a token's start takes it out", () => {
    expect(tokenEdit(text, 4, 4, "Delete", tokens)).toEqual({ text: "see  now", caret: 4 });
  });

  test("next to a token but not into it, the key does what it always does", () => {
    expect(tokenEdit(text, 4, 4, "Backspace", tokens)).toBeNull();
    expect(tokenEdit(text, 16, 16, "Delete", tokens)).toBeNull();
    expect(tokenEdit(text, 18, 18, "Backspace", tokens)).toBeNull();
  });

  test("a selection is deleted as selected", () => {
    expect(tokenEdit(text, 2, 10, "Backspace", tokens)).toBeNull();
  });
});

describe("linkMentions", () => {
  const CWD = "/work/app";
  const text = (written: string): ContentBlock => ({ type: "text", text: written });

  test("a path under the folder, or a folder, is a link to it as written", () => {
    expect(linkMentions([text("See @src/a.ts and @src/ now")], CWD)).toBe(
      "See [@src/a.ts](<src/a.ts>) and [@src/](<src/>) now",
    );
  });

  test("a path above the folder is a link too", () => {
    expect(linkMentions([text("See @../lib/a.ts")], CWD)).toBe("See [@../lib/a.ts](<../lib/a.ts>)");
  });

  test("a path above the folder links to the file it was sent with", () => {
    const uri = "file:///real/<b>/lib/Makefile.in";
    const item = { label: "Makefile.in", insertText: "@../lib/Makefile.in", kind: "file", uri };
    expect(linkMentions([text("See @../lib/Makefile.in"), linkOf(item, uri)], CWD)).toBe(
      "See [@../lib/Makefile.in](<file:///real/%3Cb%3E/lib/Makefile.in>)",
    );
  });

  test("what names no file, or an absolute path outside the folder, stays text", () => {
    for (const written of ["Ask @types/node", "Ask @someone", "See @/etc/hosts.conf"]) {
      expect(linkMentions([text(written)], CWD)).toBe(written);
    }
  });
});
