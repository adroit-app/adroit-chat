import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { PathLookup } from "./path-lookup.ts";
import type { FileFinder } from "./resolve.ts";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

function disk(there: Set<string>) {
  const asked: string[][] = [];
  const finder: FileFinder = {
    existing: async (paths) => {
      asked.push(paths);
      return paths.filter((p) => there.has(p));
    },
    find: async () => [],
  };
  return { asked, lookup: new PathLookup(finder) };
}

test("paths asked for together go to the host in one request", async () => {
  const { asked, lookup } = disk(new Set(["/a"]));
  const answers = [lookup.ask(["/a", "/b"]), lookup.ask(["/b", "/c"])];
  await vi.runAllTimersAsync();
  await Promise.all(answers);
  expect(asked).toEqual([["/a", "/b", "/c"]]);
  expect(["/a", "/b", "/c"].filter((p) => lookup.exists(p))).toEqual(["/a"]);
});

test("a path answered is not asked for again", async () => {
  const { asked, lookup } = disk(new Set(["/a"]));
  void lookup.ask(["/a", "/b"]);
  await vi.runAllTimersAsync();
  expect(lookup.ask(["/a", "/b"])).toBeNull();
  await vi.runAllTimersAsync();
  expect(asked).toHaveLength(1);
});

test("a reply streaming in asks a few times a second, not at every word", async () => {
  const { asked, lookup } = disk(new Set());
  for (let word = 0; word < 100; word++) {
    void lookup.ask([`/a ${word}`]);
    await vi.advanceTimersByTimeAsync(10);
  }
  await vi.runAllTimersAsync();
  expect(asked.flat()).toHaveLength(100);
  expect(asked.length).toBeLessThanOrEqual(11);
});

test("paths that were not there are asked for again after recheck, those there are not", async () => {
  const there = new Set(["/a"]);
  const { asked, lookup } = disk(there);
  void lookup.ask(["/a", "/b"]);
  await vi.runAllTimersAsync();
  there.add("/b");
  lookup.recheck();
  void lookup.ask(["/a", "/b"]);
  await vi.runAllTimersAsync();
  expect(asked.at(-1)).toEqual(["/b"]);
  expect(lookup.exists("/b")).toBe(true);
});

test("a request that fails finds nothing, and is made again only after recheck", async () => {
  let fails = true;
  const existing = vi.fn(async (paths: string[]) => {
    if (fails) throw new Error("gone");
    return paths;
  });
  const lookup = new PathLookup({ existing, find: async () => [] });
  const answer = lookup.ask(["/a"]);
  await vi.runAllTimersAsync();
  await answer;
  expect(lookup.exists("/a")).toBe(false);
  expect(lookup.ask(["/a"])).toBeNull();
  fails = false;
  lookup.recheck();
  void lookup.ask(["/a"]);
  await vi.runAllTimersAsync();
  expect(lookup.exists("/a")).toBe(true);
});

test("a request that never answers holds up no later one", async () => {
  const existing = vi
    .fn<FileFinder["existing"]>()
    .mockReturnValueOnce(new Promise(() => {}))
    .mockImplementation(async (paths) => paths);
  const lookup = new PathLookup({ existing, find: async () => [] });
  void lookup.ask(["/a"]);
  await vi.runAllTimersAsync();
  void lookup.ask(["/b"]);
  await vi.runAllTimersAsync();
  expect(lookup.exists("/b")).toBe(true);
});

test("recheck asks again for a path whose answer from before it is still to come", async () => {
  const answers: ((there: string[]) => void)[] = [];
  const existing = () => new Promise<string[]>((resolve) => void answers.push(resolve));
  const lookup = new PathLookup({ existing, find: async () => [] });
  void lookup.ask(["/a"]);
  await vi.runAllTimersAsync();
  lookup.recheck();
  const again = lookup.ask(["/a"]);
  await vi.runAllTimersAsync();
  answers[0]?.([]);
  await vi.runAllTimersAsync();
  answers[1]?.(["/a"]);
  await again;
  expect(lookup.exists("/a")).toBe(true);
});
