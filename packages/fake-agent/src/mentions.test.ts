import { collect, completeAll, completionAsks } from "@adroit-app/chat-core";
import { describe, expect, test } from "vitest";
import { heldProviders } from "./mentions.ts";

const signal = () => new AbortController().signal;

describe("the fake held providers", () => {
  test("a kind prefix lists that kind alone, written with its prefix", async () => {
    const asks = completionAsks(heldProviders(), "#", "t:dev");
    const items = await completeAll(asks, signal());
    expect(items).toEqual([
      {
        label: "dev-server",
        insertText: "#t:dev-server",
        detail: "bun run dev",
        kind: "terminal",
        uri: "adroit://terminal/dev-server",
      },
    ]);
  });

  test("a bare # lists every kind, sessions first", async () => {
    const items = await completeAll(completionAsks(heldProviders(), "#", ""), signal());
    expect(items.map((i) => i.kind)).toEqual(["session", "session", "terminal", "terminal"]);
  });

  test("a stale query is dropped", async () => {
    const aborted = new AbortController();
    const [sessions] = heldProviders({ delay: 50 });
    const answer = collect(sessions?.complete("", { signal: aborted.signal }) ?? []);
    aborted.abort();
    await expect(answer).rejects.toBeDefined();
  });
});

describe("reading what a held item stands for", () => {
  const terminal = {
    label: "dev-server",
    insertText: "#t:dev-server",
    kind: "terminal",
    uri: "adroit://terminal/dev-server",
  };

  test("it is read into a resource with its text", async () => {
    const [, terminals] = heldProviders();
    expect(await terminals?.resolve?.(terminal, { signal: signal() })).toEqual({
      type: "resource",
      resource: {
        uri: "adroit://terminal/dev-server",
        mimeType: "text/plain",
        text: expect.stringContaining("Listening on http://localhost:3000"),
      },
    });
  });

  test("one that is gone fails with why", async () => {
    const [, terminals] = heldProviders({ gone: ["dev-server"] });
    await expect(
      Promise.resolve(terminals?.resolve?.(terminal, { signal: signal() })),
    ).rejects.toThrow("the terminal dev-server is gone");
  });

  test("a slow read is stopped through its signal", async () => {
    const stopping = new AbortController();
    const [, terminals] = heldProviders({ readDelay: 1_000 });
    const read = Promise.resolve(terminals?.resolve?.(terminal, { signal: stopping.signal }));
    stopping.abort();
    await expect(read).rejects.toBeDefined();
  });
});
