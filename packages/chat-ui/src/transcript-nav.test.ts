import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { TranscriptNavigator } from "./transcript-nav.ts";

/** A Chat with nothing drawn, for what the navigator does without a transcript. */
const HOST = {
  scroller: () => null,
  settle: () => {},
  copiedText: () => null,
  copy: async () => {},
  focusInput: () => {},
  toEnd: () => {},
  drawAll: async () => {},
  toStart: async () => {},
  openSearch: () => {},
  changed: () => {},
};

describe("the highlights a search draws its matches with", () => {
  const registered = new Map<string, unknown>();

  beforeEach(() => {
    registered.clear();
    vi.stubGlobal("CSS", { highlights: registered });
    vi.stubGlobal("Highlight", class {});
  });
  afterEach(() => vi.unstubAllGlobals());

  test("a search cleared leaves none registered", () => {
    const nav = new TranscriptNavigator(HOST, { all: "all", current: "current" });
    registered.set("all", {});
    registered.set("current", {});
    nav.clearSearch();
    expect([...registered.keys()]).toEqual([]);
  });

  test("a search that finds nothing registers none", async () => {
    const nav = new TranscriptNavigator(HOST, { all: "all", current: "current" });
    expect(await nav.search("absent")).toBe(0);
    expect([...registered.keys()]).toEqual([]);
  });
});
