import { describe, expect, test } from "vitest";
import { unifiedDiff } from "./diff.ts";

describe("a diff", () => {
  test("a changed line reads as removed then added, with its context", () => {
    expect(unifiedDiff("a\nb\nc\n", "a\nB\nc\n")).toBe("@@ -1,3 +1,3 @@\n a\n-b\n+B\n c");
  });

  test("a new file is all added", () => {
    expect(unifiedDiff(null, "x\ny")).toBe("@@ -0,0 +1,2 @@\n+x\n+y");
  });

  test("context far from a change is left out, and distant changes get hunks of their own", () => {
    const old = Array.from({ length: 20 }, (_, i) => `l${i + 1}`).join("\n");
    const changed = old.replace("l2\n", "L2\n").replace("l19", "L19");
    expect(
      unifiedDiff(old, changed)
        .split("\n")
        .filter((l) => l.startsWith("@@")),
    ).toEqual(["@@ -1,5 +1,5 @@", "@@ -16,5 +16,5 @@"]);
  });

  test("the same text has no hunks", () => {
    expect(unifiedDiff("a\n", "a\n")).toBe("");
  });
});
