import { collect } from "@adroit-app/chat-core";
import { describe, expect, test } from "vitest";
import { fileFinder, fileProvider } from "./files.ts";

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

describe("the fake file finder", () => {
  const finder = fileFinder(["src/server/session.ts", "src/auth/session.ts", "README.md"]);

  test("says which absolute paths are among its files, folders included", async () => {
    expect(
      await finder.existing([
        "/work/app/README.md",
        "/work/app/src",
        "/work/app/gone.ts",
        "README.md",
      ]),
    ).toEqual(["/work/app/README.md", "/work/app/src"]);
  });

  test("finds the files whose paths end with a path's whole segments", async () => {
    expect(await finder.find("session.ts")).toEqual([
      "/work/app/src/server/session.ts",
      "/work/app/src/auth/session.ts",
    ]);
    expect(await finder.find("auth/session.ts")).toEqual(["/work/app/src/auth/session.ts"]);
    expect(await finder.find("ession.ts")).toEqual([]);
  });
});
