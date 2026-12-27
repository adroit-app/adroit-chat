import { describe, expect, test } from "vitest";
import { linksAmong, type WrittenPathOptions, writtenPaths } from "./written-paths.ts";

const REPORT = "/Users/me/Documents/garden/garden 観察レポート- 夏の水やりを減らしてよいか.md";
const LIST = "/Users/me/Documents/garden/garden plan 植え替えリストの一覧（初版）.md";
const DRAFT = "/private/tmp/work/scratchpad/slack.md";

/** What of `text` is linked where `files`, and the folders they are in, are there. */
function linked(text: string, files: string[], options?: WrittenPathOptions): string[] {
  const there = new Set(
    files.flatMap((file) => {
      const separator = file.startsWith("/") ? "/" : "\\";
      const parts = file.split(separator);
      return parts.map((_, n) => parts.slice(0, n + 1).join(separator));
    }),
  );
  return linksAmong(writtenPaths(text, options), (path) => there.has(path)).map((link) =>
    text.slice(link.start, link.end),
  );
}

describe("an absolute path written in text", () => {
  test("is linked whole with spaces and Japanese in it", () => {
    expect(linked(REPORT, [REPORT])).toEqual([REPORT]);
    expect(linked(LIST, [LIST])).toEqual([LIST]);
    expect(linked(`詳細は${LIST}を見てください。`, [LIST])).toEqual([LIST]);
  });

  test("ends before what is said of it", () => {
    for (const after of [
      "（Slack の下書き）",
      " （Slack の下書き）",
      " (a draft)",
      "を開く",
      "、次の",
      "。",
      ".",
      ". Next",
      ", and",
      ": a draft",
      "#L3",
      "`",
      " and /etc/none",
    ]) {
      expect(linked(`${DRAFT}${after}`, [DRAFT]), after).toEqual([DRAFT]);
    }
  });

  test("is linked wherever it stands in a sentence", () => {
    for (const before of ["", "See ", "(", "（", "下書きは", "Draft:", "`", "📄", "--file="]) {
      expect(linked(`${before}${DRAFT}`, [DRAFT]), before).toEqual([DRAFT]);
    }
  });

  test("is the longest of those there", () => {
    expect(linked("/w/notes old.md", ["/w/notes", "/w/notes old.md"])).toEqual(["/w/notes old.md"]);
    const [link] = linksAmong(writtenPaths("/w/notes old.md"), (p) => p === "/w/notes");
    expect(link?.longer).toEqual(["/w/notes old.md"]);
  });

  test("keeps the line and column after it", () => {
    const [link] = linksAmong(writtenPaths("見て /w/a b.ts:12:4 で"), (p) => p === "/w/a b.ts");
    expect(link).toMatchObject({
      start: 3,
      end: 17,
      location: { path: "/w/a b.ts", absolutePath: "/w/a b.ts", line: 12, column: 4 },
    });
    expect(linked("/w/a.ts:12-20", ["/w/a.ts"])).toEqual(["/w/a.ts:12"]);
  });

  test("is not linked when it is not there, nor is a folder it names", () => {
    for (const text of [
      "/w/app/gone.ts",
      "/w/app/src/gone.ts",
      "/w/app/src/.env",
      "/w/app/src-old/a.ts",
    ]) {
      expect(linked(text, ["/w/app/src/a.ts"]), text).toEqual([]);
    }
    expect(linked("/w/a.md.bak", ["/w/a.md"])).toEqual([]);
    expect(linked("/w/app-old", ["/w/app"])).toEqual([]);
  });

  test("is linked when it names a folder", () => {
    expect(linked("in /w/app/src/ now", ["/w/app/src/a.ts"])).toEqual(["/w/app/src/"]);
    expect(linked("in /w/app/src.", ["/w/app/src/a.ts"])).toEqual(["/w/app/src"]);
  });

  test("is one of several in a line", () => {
    const files = ["/w/a.md", "/w/b c.md"];
    expect(linked("/w/a.md and /w/b c.md, /w/gone.md", files)).toEqual(files);
    expect(linked("/w/a.mdと/w/b c.mdを", files)).toEqual(files);
    expect(linked("/w/gone.md は /w/a.md", files)).toEqual(["/w/a.md"]);
    expect(linked("https://example.com（/w/a.md）", files)).toEqual(["/w/a.md"]);
  });

  test("ends with its line", () => {
    expect(linked("/w/a\nb.md", ["/w/a\nb.md"])).toEqual([]);
  });

  test("is not read into URLs, relative paths, or the middle of another path", () => {
    const files = ["/tmp/a.md", "/a.md"];
    for (const text of [
      "https://example.com/tmp/a.md",
      "https://example.com/?f=/tmp/a.md",
      "file:///tmp/a.md",
      "https://example.com/資料（旧版）/tmp/a.md",
      "src/tmp/a.md",
      "./tmp/a.md",
      "../tmp/a.md",
      "~/tmp/a.md",
      "/work/日本語/tmp/a.md",
      "/work/（初版）/tmp/a.md",
      "//tmp/a.md",
      "1 / 2",
      "/",
    ]) {
      expect(linked(text, files), text).toEqual([]);
    }
  });

  test("starts at a Windows drive", () => {
    const file = "C:\\Users\\me\\My Notes\\報告（初版）.md";
    expect(linked(`See ${file}（下書き）`, [file])).toEqual([file]);
  });

  // Asking whether a share holds a file signs in to the server the agent named.
  test("does not start at a share", () => {
    expect(writtenPaths("\\\\server\\share\\a.md //server/share/a.md")).toEqual([]);
  });
});

describe("text that goes on past what is looked at", () => {
  test("does not end a path in the middle of a name", () => {
    expect(linked("/w/app/init", ["/w/app/a.ts"], { to: 7 })).toEqual([]);
    expect(linked("src/tmp", ["/tmp"], { from: 3 })).toEqual([]);
  });
});

describe("text still being written", () => {
  const files = ["/w/app/a.ts", "/w/a", "/w/a.md"];
  test("has no path end where more of it may come", () => {
    for (const text of ["/w/app", "/w/a", "/w/a.", "/w/a.md", "/w/a.md:1"]) {
      expect(linked(text, files, { growing: true }), text).toEqual([]);
    }
  });

  test("has a path end once something follows it", () => {
    expect(linked("/w/a.md を", files, { growing: true })).toEqual(["/w/a.md"]);
  });
});

test("a long line asks for no more paths than a file's name can hold", () => {
  const asked = writtenPaths(`/w/a.md ${"この行は長く、 long ".repeat(2000)}`);
  expect(asked).toHaveLength(1);
  expect(asked[0]?.ends.length).toBeLessThan(200);
});
