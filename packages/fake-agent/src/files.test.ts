import { collect } from "@adroit-app/chat-core";
import { describe, expect, test } from "vitest";
import { fileProvider } from "./files.ts";

const signal = () => new AbortController().signal;
const labels = async (query: string) =>
  (await collect(fileProvider().complete(query, { signal: signal() }))).map((i) => i.label);

describe("the fake file provider", () => {
  test("lists the top folder, folders first", async () => {
    expect(await labels("")).toEqual(["src/", "tests/", "package.json", "README.md"]);
  });

  test("lists inside a folder, filtered by what follows it", async () => {
    expect(await labels("src/server/s")).toEqual(["session.ts"]);
  });

  test("a file is inserted as @path and links to its file", async () => {
    const [item] = await collect(fileProvider().complete("src/ma", { signal: signal() }));
    expect(item).toMatchObject({
      insertText: "@src/main.ts",
      kind: "file",
      uri: "file:///work/app/src/main.ts",
    });
  });

  test("nothing matching is no items", async () => {
    expect(await labels("nothing")).toEqual([]);
  });

  test("a stale query is dropped", async () => {
    const aborted = new AbortController();
    const answer = fileProvider(undefined, { delay: 50 }).complete("", { signal: aborted.signal });
    aborted.abort();
    await expect(answer).rejects.toBeDefined();
  });
});
