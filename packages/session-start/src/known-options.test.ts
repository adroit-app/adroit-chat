import type { SessionConfigOption } from "@adroit-app/chat-core";
import { describe, expect, test } from "vitest";
import { KnownOptions } from "./known-options.ts";

const model = (value: string): SessionConfigOption => ({
  configId: "model",
  name: "Model",
  type: "select",
  currentValue: value,
  options: [{ value, name: value }],
});

function storage() {
  const held = new Map<string, string>();
  return {
    held,
    getItem: (key: string) => held.get(key) ?? null,
    setItem: (key: string, value: string) => void held.set(key, value),
  };
}

describe("KnownOptions", () => {
  test("gives what an agent last offered in a folder, also after the window is opened again", () => {
    const kept = storage();
    const known = new KnownOptions(kept);
    expect(known.get("claude", "/a")).toEqual([]);
    known.put("claude", "/a", [model("small")]);
    known.put("claude", "/b", [model("large")]);
    known.put("claude", "/a", [model("medium")]);
    expect(new KnownOptions(kept).get("claude", "/a")).toEqual([model("medium")]);
    expect(new KnownOptions(kept).get("claude", "/b")).toEqual([model("large")]);
    expect(new KnownOptions(kept).get("codex", "/a")).toEqual([]);
  });

  test("gives what the agent offered last elsewhere for a folder it was not asked in", () => {
    const known = new KnownOptions(storage());
    known.put("claude", "/a", [model("small")]);
    known.put("claude", "", [model("large")]);
    expect(known.get("claude", "/new")).toEqual([model("large")]);
  });

  test("does not grow with every folder", () => {
    const kept = storage();
    const known = new KnownOptions(kept);
    known.put("claude", "/first", [model("first")]);
    for (let at = 0; at < 50; at++) known.put("claude", `/${at}`, [model("later")]);
    expect(known.get("claude", "/first")).toEqual([model("later")]);
    expect([...kept.held.values()].join("").length).toBeLessThan(20_000);
  });

  test("gives nothing where the storage keeps nothing, or text of another shape", () => {
    const full = new KnownOptions({
      getItem: () => "not JSON",
      setItem: () => {
        throw new Error("full");
      },
    });
    full.put("claude", "/a", [model("small")]);
    expect(full.get("claude", "/a")).toEqual([]);
    for (const text of [
      "null",
      "{}",
      "[null, 1, {}]",
      '[{"folder":1,"options":[]}]',
      '[{"folder":"/a","options":[null]}]',
    ]) {
      const known = new KnownOptions({ getItem: () => text, setItem: () => {} });
      expect(known.get("claude", "/a")).toEqual([]);
    }
  });
});
