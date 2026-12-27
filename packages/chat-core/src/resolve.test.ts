import { describe, expect, test } from "vitest";
import type { ToolKind } from "./acp.ts";
import { type Location, parseLocation } from "./locations.ts";
import {
  type FileFinder,
  matchingFiles,
  namedLocation,
  relativeTo,
  resolveLocation,
  sessionFiles,
} from "./resolve.ts";
import { type ChatState, initialState, type ToolEntry } from "./state.ts";

const CWD = "/work/app";
const WORKTREE = "/work/app/.claude/worktrees/fix";

function tool(
  toolKind: ToolKind,
  fields: Partial<Pick<ToolEntry, "locations" | "rawInput" | "content">> = {},
): ToolEntry {
  return {
    kind: "tool",
    id: `t${Math.random()}`,
    title: "",
    name: null,
    toolKind,
    status: "completed",
    content: [],
    locations: [],
    rawInput: null,
    rawOutput: null,
    ...fields,
  };
}

/** `location`, which the test wrote to parse. */
function at(location: Location | null): Location {
  if (!location) throw new Error("not a location");
  return location;
}

function stateOf(...entries: ToolEntry[]): ChatState {
  return { ...initialState("s"), entries };
}

/** A disk holding `files`, which counts what it is asked. */
function disk(files: string[]): FileFinder & { searched: string[] } {
  const searched: string[] = [];
  return {
    searched,
    existing: async (paths) => paths.filter((p) => files.includes(p)),
    find: async (path) => {
      searched.push(path);
      return files.filter((f) => f.startsWith(`${CWD}/`) && f.endsWith(`/${path}`));
    },
  };
}

describe("sessionFiles", () => {
  test("gathers the files read, edited and moved, from locations, diffs and the input, most recent first", () => {
    const state = stateOf(
      tool("read", { rawInput: { file_path: "/work/app/src/a.ts" } }),
      tool("edit", { locations: [{ path: "/work/app/src/b.ts" }] }),
      tool("edit", {
        content: [
          {
            type: "diff",
            changes: [{ operation: "move", oldPath: "/work/app/c.ts", path: "/work/app/d.ts" }],
          },
        ],
      }),
    );
    expect(sessionFiles(state, CWD).touched).toEqual([
      "/work/app/d.ts",
      "/work/app/c.ts",
      "/work/app/src/b.ts",
      "/work/app/src/a.ts",
    ]);
  });

  test("a file touched twice is listed once, where it was touched last", () => {
    const state = stateOf(
      tool("read", { rawInput: { path: "/work/app/a.ts" } }),
      tool("read", { rawInput: { path: "/work/app/b.ts" } }),
      tool("edit", { rawInput: { path: "/work/app/a.ts" } }),
    );
    expect(sessionFiles(state, CWD).touched).toEqual(["/work/app/a.ts", "/work/app/b.ts"]);
  });

  test("a relative path is taken under the session's folder", () => {
    const state = stateOf(tool("read", { locations: [{ path: "src/a.ts" }] }));
    expect(sessionFiles(state, CWD).touched).toEqual(["/work/app/src/a.ts"]);
  });

  test("what a search or a command names is not a file touched", () => {
    const state = stateOf(
      tool("search", { rawInput: { path: "/work/app/src" } }),
      tool("execute", { rawInput: { command: "cat x.ts" } }),
    );
    expect(sessionFiles(state, CWD).touched).toEqual([]);
  });

  test("files a subagent touched count too", () => {
    const state: ChatState = {
      ...stateOf(),
      subagents: {
        sub: {
          ...stateOf(tool("read", { rawInput: { file_path: "/work/app/sub.ts" } })),
          title: null,
          description: null,
        },
      },
    };
    expect(sessionFiles(state, CWD).touched).toEqual(["/work/app/sub.ts"]);
  });

  test("the folders the agent's tools ran in are its working folders, most recent first", () => {
    const state = stateOf(
      tool("execute", { rawInput: { command: "ls", cwd: "/work/app" } }),
      tool("execute", { rawInput: { command: "ls", cwd: WORKTREE } }),
      tool("execute", { rawInput: { command: "ls", cwd: "relative" } }),
    );
    expect(sessionFiles(state, CWD).workingFolders).toEqual([WORKTREE, "/work/app"]);
  });
});

describe("matchingFiles", () => {
  const files = [
    "/work/app/src/server/login.ts",
    "/work/app/src/auth/login.ts",
    "/work/app/src/ui/Login.ts",
    "/work/app/xlogin.ts",
  ];

  test("a bare name matches the files of that name, in any folder", () => {
    expect(matchingFiles("login.ts", files)).toEqual([
      "/work/app/src/server/login.ts",
      "/work/app/src/auth/login.ts",
    ]);
  });

  test("a partial path matches by its whole trailing segments", () => {
    expect(matchingFiles("server/login.ts", files)).toEqual(["/work/app/src/server/login.ts"]);
    expect(matchingFiles("./auth/login.ts", files)).toEqual(["/work/app/src/auth/login.ts"]);
  });

  test("a path that climbs out with .. matches nothing", () => {
    expect(matchingFiles("../login.ts", files)).toEqual([]);
  });

  test("Windows separators match as POSIX ones do", () => {
    expect(matchingFiles("server\\login.ts", ["C:\\work\\app\\src\\server\\login.ts"])).toEqual([
      "C:\\work\\app\\src\\server\\login.ts",
    ]);
  });
});

describe("resolveLocation", () => {
  test("a name that ends like a line number is the file it names, not the one before the colon", async () => {
    const finder = disk([`${CWD}/log`, `${CWD}/log:12`]);
    const session = { touched: [], workingFolders: [] };
    expect(await resolveLocation({ path: "log:12" }, CWD, session, finder)).toEqual([
      `${CWD}/log:12`,
    ]);
  });

  const none = { touched: [], workingFolders: [] };

  test("an absolute path is the file it names, without asking the disk", async () => {
    const finder = disk([]);
    const location = parseLocation("/etc/hosts", CWD);
    expect(await resolveLocation(at(location), CWD, none, finder)).toEqual(["/etc/hosts"]);
    expect(finder.searched).toEqual([]);
  });

  test("a relative path that names a file under the session's folder is that file", async () => {
    const finder = disk(["/work/app/src/a.ts"]);
    const location = parseLocation("src/a.ts", CWD);
    expect(await resolveLocation(at(location), CWD, none, finder)).toEqual(["/work/app/src/a.ts"]);
    expect(finder.searched).toEqual([]);
  });

  test("a bare name the session touched once is that file", async () => {
    const finder = disk(["/work/app/src/controller.ts"]);
    const session = { touched: ["/work/app/src/controller.ts"], workingFolders: [] };
    const location = parseLocation("controller.ts:42", CWD);
    expect(await resolveLocation(at(location), CWD, session, finder)).toEqual([
      "/work/app/src/controller.ts",
    ]);
  });

  test("a touched file in a worktree wins over the copy at the session's folder", async () => {
    const finder = disk([`${WORKTREE}/src/a.ts`, "/work/app/src/a.ts"]);
    const session = { touched: [`${WORKTREE}/src/a.ts`], workingFolders: [] };
    const location = parseLocation("src/a.ts", CWD);
    expect(await resolveLocation(at(location), CWD, session, finder)).toEqual([
      `${WORKTREE}/src/a.ts`,
    ]);
  });

  test("several touched files that match are all candidates, most recent first", async () => {
    const files = ["/work/app/src/server/session.ts", "/work/app/src/auth/session.ts"];
    const session = { touched: files, workingFolders: [] };
    const location = parseLocation("session.ts", CWD);
    expect(await resolveLocation(at(location), CWD, session, disk(files))).toEqual(files);
  });

  test("a touched file that is gone is passed over", async () => {
    const finder = disk(["/work/app/src/a.ts"]);
    const session = { touched: [`${WORKTREE}/src/a.ts`], workingFolders: [] };
    const location = parseLocation("src/a.ts", CWD);
    expect(await resolveLocation(at(location), CWD, session, finder)).toEqual([
      "/work/app/src/a.ts",
    ]);
  });

  test("the agent's working folder comes before the session's", async () => {
    const finder = disk([`${WORKTREE}/README.md`, "/work/app/README.md"]);
    const session = { touched: [], workingFolders: [WORKTREE] };
    const location = parseLocation("README.md", CWD);
    expect(await resolveLocation(at(location), CWD, session, finder)).toEqual([
      `${WORKTREE}/README.md`,
    ]);
  });

  test("a name found nowhere else is searched for under the session's folder", async () => {
    const finder = disk(["/work/app/src/deep/router.ts", "/work/app/lib/router.ts"]);
    const location = parseLocation("router.ts", CWD);
    expect(await resolveLocation(at(location), CWD, none, finder)).toEqual([
      "/work/app/src/deep/router.ts",
      "/work/app/lib/router.ts",
    ]);
    expect(finder.searched).toEqual(["router.ts"]);
  });

  test("a name no file has resolves to nothing", async () => {
    const location = parseLocation("missing.ts", CWD);
    expect(await resolveLocation(at(location), CWD, none, disk([]))).toEqual([]);
  });

  test("a path that climbs out of the folder is not searched for", async () => {
    const finder = disk([]);
    const location = parseLocation("../other/a.ts", CWD);
    expect(await resolveLocation(at(location), CWD, none, finder)).toEqual([]);
    expect(finder.searched).toEqual([]);
  });
});

describe("relativeTo", () => {
  test("a file under the folder is named from it, any other by its absolute path", () => {
    expect(relativeTo(CWD, "/work/app/src/a.ts")).toBe("src/a.ts");
    expect(relativeTo("/work/app/", "/work/app/src/a.ts")).toBe("src/a.ts");
    expect(relativeTo(CWD, "/work/apples/a.ts")).toBe("/work/apples/a.ts");
    expect(relativeTo(null, "/work/app/a.ts")).toBe("/work/app/a.ts");
    expect(relativeTo("C:\\work\\app", "C:\\work\\app\\src\\a.ts")).toBe("src\\a.ts");
  });
});

describe("namedLocation", () => {
  const file = at(parseLocation("/work/app/C", CWD));
  const named = [
    at(parseLocation("/work/app/C#.md#L10", CWD)),
    { ...at(parseLocation("/work/app/C#.md", CWD)), line: 10 },
  ];

  const untouched = { touched: [], workingFolders: [] };

  test("a bare name is looked for where the session's files are", async () => {
    const bare = at(parseLocation("C#.md", CWD));
    const deep = "/work/app/src/C#.md";
    const before = at(parseLocation("C", CWD));
    for (const session of [{ touched: [deep], workingFolders: [] }, untouched]) {
      expect(await namedLocation(before, [bare], CWD, session, disk([deep]))).toEqual(bare);
    }
  });

  test("the longest name that is there is the file, at its line", async () => {
    const both = disk(["/work/app/C", "/work/app/C#.md"]);
    expect(await namedLocation(file, named, CWD, untouched, both)).toEqual(named[1]);
  });

  test("with none of the names there, it is the file before the fragment", async () => {
    expect(await namedLocation(file, named, CWD, untouched, disk([]))).toEqual(file);
  });

  test("a finder that fails leaves the file before the fragment", async () => {
    const failing: FileFinder = {
      existing: () => Promise.reject(new Error("gone")),
      find: () => Promise.reject(new Error("gone")),
    };
    expect(await namedLocation(file, named, CWD, untouched, failing)).toEqual(file);
  });
});
