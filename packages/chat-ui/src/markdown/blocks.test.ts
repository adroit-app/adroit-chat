import { describe, expect, test } from "vitest";
import { blockKey, kept } from "./blocks.ts";

const shown = (...keys: string[]) => keys.map((key) => ({ key, node: { drawn: key } }));

describe("a rendering that follows another", () => {
  test("keeps the drawn node of each block whose source is unchanged", () => {
    const before = shown("diagram A", "code B");

    const nodes = kept(before, ["diagram A", "code B", "code C"]);

    expect(nodes[0]).toBe(before[0]?.node);
    expect(nodes[1]).toBe(before[1]?.node);
    expect(nodes[2]).toBeUndefined();
  });

  test("draws a block whose source changed afresh", () => {
    expect(kept(shown("code B"), ["code B, longer"])).toEqual([undefined]);
  });

  test("gives each node to one block only, in order, when two blocks hold the same source", () => {
    const before = shown("code", "code");

    const nodes = kept(before, ["code", "code", "code"]);

    expect(nodes[0]).toBe(before[0]?.node);
    expect(nodes[1]).toBe(before[1]?.node);
    expect(nodes[2]).toBeUndefined();
  });

  test("keeps a block that moved, as an earlier one went away", () => {
    const before = shown("a", "b");

    expect(kept(before, ["b"])[0]).toBe(before[1]?.node);
  });
});

describe("the key a block is kept by", () => {
  const settings = { theme: "dark" as const, highlight: "common" as const, mermaid: true };

  test("is the same for the same source under the same theme and policy", () => {
    expect(blockKey("<pre>x</pre>", settings)).toBe(blockKey("<pre>x</pre>", { ...settings }));
  });

  test("differs with the source, the theme, and the policy that draws it", () => {
    const key = blockKey("<pre>x</pre>", settings);
    expect(blockKey("<pre>y</pre>", settings)).not.toBe(key);
    expect(blockKey("<pre>x</pre>", { ...settings, theme: "light" })).not.toBe(key);
    expect(blockKey("<pre>x</pre>", { ...settings, highlight: "all" })).not.toBe(key);
    expect(blockKey("<pre>x</pre>", { ...settings, mermaid: false })).not.toBe(key);
  });
});
