import { describe, expect, test } from "vitest";
import { linkTarget, looksLikePath, parseLocation } from "./locations.ts";

const CWD = "/work/app";

describe("parseLocation", () => {
  test("reads a path, and a line and column after it", () => {
    expect(parseLocation("src/a.ts", CWD)).toEqual({
      path: "src/a.ts",
      absolutePath: "/work/app/src/a.ts",
    });
    expect(parseLocation("src/a.ts:12", CWD)).toMatchObject({ path: "src/a.ts", line: 12 });
    expect(parseLocation("src/a.ts:12:4", CWD)).toMatchObject({ line: 12, column: 4 });
  });

  test("an absolute path is its own absolute path, and ./ and ../ are resolved", () => {
    expect(parseLocation("/etc/hosts", CWD)?.absolutePath).toBe("/etc/hosts");
    expect(parseLocation("./src/../lib/b.rs", CWD)?.absolutePath).toBe("/work/app/lib/b.rs");
  });

  test("a file URL is the file it names", () => {
    expect(parseLocation("file:///work/app/My%20Notes.md", CWD)).toMatchObject({
      path: "/work/app/My Notes.md",
      absolutePath: "/work/app/My Notes.md",
    });
  });

  test("without a session folder a relative path has no absolute one", () => {
    expect(parseLocation("src/a.ts", null)).toEqual({ path: "src/a.ts" });
  });
});

describe("looksLikePath", () => {
  test("takes paths and file names with a known extension", () => {
    for (const code of [
      "src/server/login.ts",
      "src/server/login.ts:17",
      "Cargo.toml",
      "./scripts/build.sh",
      "crates/adroit-chat/src/lib.rs:12:3",
      "README.md",
    ]) {
      expect(looksLikePath(code, CWD), code).toBe(true);
    }
  });

  test("leaves code that is not a path alone", () => {
    for (const code of [
      "res.cookie",
      "SESSION_TTL",
      "1.2.3",
      "e.g.",
      "foo.bar()",
      "npm test",
      "https://example.com/a.ts",
      "-v",
      "a/b c.ts",
      "x.ts;rm",
      "/etc/passwd",
      "../outside/a.ts",
      "@types/node",
      "user@example.com",
    ]) {
      expect(looksLikePath(code, CWD), code).toBe(false);
    }
  });
});

describe("linkTarget", () => {
  test("a web or mail link is a link to open elsewhere", () => {
    expect(linkTarget("https://example.com", CWD)).toEqual({
      type: "link",
      url: "https://example.com",
    });
    expect(linkTarget("mailto:a@b.c", CWD)).toEqual({ type: "link", url: "mailto:a@b.c" });
  });

  test("a file URL, an absolute or a relative path is a file", () => {
    for (const href of ["file:///work/app/a.ts", "/work/app/a.ts", "a.ts"]) {
      expect(linkTarget(href, CWD)).toMatchObject({
        type: "location",
        location: { absolutePath: "/work/app/a.ts" },
      });
    }
  });

  test("a link within the page, or of any other scheme, is neither", () => {
    expect(linkTarget("#heading", CWD)).toBeNull();
    expect(linkTarget("javascript:alert(1)", CWD)).toBeNull();
  });
});
