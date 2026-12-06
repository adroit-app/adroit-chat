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

  test("a change in the middle of long files is found without comparing every pair of lines", () => {
    const long = Array.from({ length: 40_000 }, (_, i) => `l${i}`);
    const changed = [...long];
    changed[20_000] = "changed";
    expect(unifiedDiff(long.join("\n"), changed.join("\n"))).toBe(
      "@@ -19998,7 +19998,7 @@\n l19997\n l19998\n l19999\n-l20000\n+changed\n l20001\n l20002\n l20003",
    );
    expect(unifiedDiff(long.join("\n"), long.join("\n"))).toBe("");
  }, 2000);

  test("a long new file, or a long file emptied, is all added or all removed", () => {
    const long = "x\n".repeat(200_000);
    expect(unifiedDiff(null, long).split("\n")[0]).toBe("@@ -0,0 +1,200000 @@");
    expect(unifiedDiff(long, "").split("\n")[0]).toBe("@@ -1,200000 +0,0 @@");
  }, 2000);

  test("long texts with nothing in common read as all removed, then all added", () => {
    const a = Array.from({ length: 20_000 }, (_, i) => `a${i}`).join("\n");
    const b = Array.from({ length: 20_000 }, (_, i) => `b${i}`).join("\n");
    const diff = unifiedDiff(a, b).split("\n");
    expect(diff[0]).toBe("@@ -1,20000 +1,20000 @@");
    expect(diff.filter((l) => l.startsWith("-"))).toHaveLength(20_000);
    expect(diff.filter((l) => l.startsWith("+"))).toHaveLength(20_000);
  }, 2000);
});
