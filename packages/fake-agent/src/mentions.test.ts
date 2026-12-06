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
