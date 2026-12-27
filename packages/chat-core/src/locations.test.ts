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

  test("a percent-encoded path is the file it spells", () => {
    expect(linkTarget("docs/My%20Notes.md:12:4", CWD)).toEqual({
      type: "location",
      location: {
        path: "docs/My Notes.md",
        absolutePath: "/work/app/docs/My Notes.md",
        line: 12,
        column: 4,
      },
    });
    expect(linkTarget("/work/app/%E8%A8%AD%E8%A8%88.md", CWD)).toEqual({
      type: "location",
      location: { path: "/work/app/設計.md", absolutePath: "/work/app/設計.md" },
      named: [
        {
          path: "/work/app/%E8%A8%AD%E8%A8%88.md",
          absolutePath: "/work/app/%E8%A8%AD%E8%A8%88.md",
        },
      ],
    });
  });

  test("an encoded colon is part of the name, not the start of a line", () => {
    expect(linkTarget("log%3A12", CWD)).toEqual({
      type: "location",
      location: { path: "log:12", absolutePath: "/work/app/log:12" },
    });
  });

  test("an encoded percent sign is decoded once, in a path and in a file URL", () => {
    for (const href of ["a%2520b.md", "file:///work/app/a%2520b.md"]) {
      expect(linkTarget(href, CWD)).toMatchObject({
        location: { absolutePath: "/work/app/a%20b.md" },
      });
    }
  });

  test("a path that is not percent-encoding is taken as written", () => {
    expect(linkTarget("100%.md", CWD)).toMatchObject({
      location: { path: "100%.md", absolutePath: "/work/app/100%.md" },
    });
  });

  test("a fragment is not part of the file's name, and a line in it is the line", () => {
    for (const [href, place] of [
      ["src/a.rs#part", {}],
      ["src/a.rs#L10", { line: 10 }],
      ["/work/app/src/a.rs#L10C4", { line: 10, column: 4 }],
      ["/work/app/src/a.rs#L10-L20", { line: 10 }],
      ["file:///work/app/src/a.rs#L10", { line: 10 }],
      ["src/a.rs:12#part", { line: 12 }],
    ] as const) {
      const target = linkTarget(href, CWD);
      expect(target).toMatchObject({ location: { absolutePath: "/work/app/src/a.rs", ...place } });
      if (!("line" in place)) expect(target).not.toHaveProperty("location.line");
    }
  });

  test("an encoded # is part of the file's name", () => {
    for (const href of ["C%23.md", "file:///work/app/C%23.md"]) {
      const target = linkTarget(href, CWD);
      expect(target).toMatchObject({ location: { absolutePath: "/work/app/C#.md" } });
      expect(target).not.toHaveProperty("named");
    }
  });

  test("an absolute path may be decoded already, a %20 being part of the file's name", () => {
    expect(linkTarget("/work/app/a%20b.md#L2", CWD)).toMatchObject({
      location: { absolutePath: "/work/app/a b.md", line: 2 },
      named: [
        { absolutePath: "/work/app/a%20b.md#L2" },
        { absolutePath: "/work/app/a b.md#L2" },
        { absolutePath: "/work/app/a%20b.md", line: 2 },
      ],
    });
  });

  test("a # may be part of the file's name, the longest name first", () => {
    const target = linkTarget("/work/app/C#.md#L10", CWD);
    expect(target).toMatchObject({
      location: { absolutePath: "/work/app/C" },
      named: [
        { absolutePath: "/work/app/C#.md#L10" },
        { absolutePath: "/work/app/C#.md", line: 10 },
      ],
    });
  });

  test("a link within the page, or of any other scheme, is neither", () => {
    expect(linkTarget("#heading", CWD)).toBeNull();
    expect(linkTarget("javascript:alert(1)", CWD)).toBeNull();
  });
});

describe("Windows paths", () => {
  const cwd = "C:\\work\\repo";

  test("a relative path resolves under a drive's folder, with either separator", () => {
    expect(parseLocation("src\\main.rs", cwd)?.absolutePath).toBe("C:\\work\\repo\\src\\main.rs");
    expect(parseLocation("src/main.rs:12", cwd)).toEqual({
      path: "src/main.rs",
      absolutePath: "C:\\work\\repo\\src\\main.rs",
      line: 12,
    });
    expect(parseLocation("..\\lib\\a.rs", cwd)?.absolutePath).toBe("C:\\work\\lib\\a.rs");
  });

  test("a path with a drive or a share is absolute, its line after it", () => {
    expect(parseLocation("D:\\other\\a.rs:3:4", cwd)).toEqual({
      path: "D:\\other\\a.rs",
      absolutePath: "D:\\other\\a.rs",
      line: 3,
      column: 4,
    });
    expect(parseLocation("\\\\server\\share\\a.rs", null)?.absolutePath).toBe(
      "\\\\server\\share\\a.rs",
    );
  });

  test("a share written with doubled separators keeps the rest of its path", () => {
    expect(parseLocation("//server//share/a.ts", null)?.absolutePath).toBe(
      "\\\\server\\share\\a.ts",
    );
    expect(parseLocation("\\\\server\\\\share\\\\dir\\a.ts", null)?.absolutePath).toBe(
      "\\\\server\\share\\dir\\a.ts",
    );
  });

  test("a file URL names the file on its drive", () => {
    expect(parseLocation("file:///C:/work/a.rs", null)?.absolutePath).toBe("C:\\work\\a.rs");
    expect(parseLocation("file://server/share/a.ts", null)?.absolutePath).toBe(
      "\\\\server\\share\\a.ts",
    );
  });

  test("a file named in code under a drive's folder is one of the session's", () => {
    expect(looksLikePath("src/main.rs", cwd)).toBe(true);
    expect(looksLikePath("D:/other/a.rs", cwd)).toBe(false);
  });

  test("a file named in code with backslashes or its drive is one of the session's", () => {
    for (const code of [
      "src\\main.rs",
      "src\\main.rs:12:3",
      ".\\scripts\\build.ps1.txt",
      "C:/work/repo/src/main.rs",
      "C:\\work\\repo\\src\\main.rs:12",
      "c:\\work\\repo\\Cargo.toml",
      "crates\\adroit-chat\\Makefile",
    ]) {
      expect(looksLikePath(code, cwd), code).toBe(true);
    }
  });

  test("code with backslashes or a drive outside the session's folder is left alone", () => {
    for (const code of [
      "D:\\other\\a.rs",
      "..\\outside\\a.rs",
      "\\\\server\\share\\a.rs",
      "C:\\work\\repository\\a.rs",
      "src\\1.2",
    ]) {
      expect(looksLikePath(code, cwd), code).toBe(false);
    }
  });

  test("backslashes or a drive are not a path in a POSIX folder, or with no folder", () => {
    expect(looksLikePath("src\\main.rs", CWD)).toBe(false);
    expect(looksLikePath("C:/work/a.rs", CWD)).toBe(false);
    expect(looksLikePath("C:/work/a.rs", null)).toBe(false);
    expect(looksLikePath("src\\main.rs", null)).toBe(false);
  });

  test("a link to a path on a drive is a file, not a scheme", () => {
    expect(linkTarget("C:\\work\\repo\\a.rs", cwd)).toEqual({
      type: "location",
      location: { path: "C:\\work\\repo\\a.rs", absolutePath: "C:\\work\\repo\\a.rs" },
    });
  });
});
