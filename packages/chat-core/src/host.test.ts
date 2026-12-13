import { describe, expect, test } from "vitest";
import {
  type HostTransport,
  fileFinder,
  imagePicker,
  imageWindow,
  pageImageActions,
  pathProvider,
  systemImageActions,
  systemOpener,
} from "./host.ts";

/** A host, played by hand: what the page asked, and what it answers. */
class Host implements HostTransport {
  calls: Array<{ command: string; args: Record<string, unknown> | undefined }> = [];
  replies = new Map<string, unknown>();

  invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
    this.calls.push({ command, args });
    return Promise.resolve(this.replies.get(command) as T);
  }
}

describe("path completion", () => {
  test("asks the host for the paths completing the query in the folder it names", async () => {
    const host = new Host();
    const items = [{ label: "main.ts", insertText: "@src/main.ts", kind: "file" }];
    host.replies.set("complete_path", items);
    const answer = await pathProvider(host, { root: "/work/app" }).complete("src/ma", {
      signal: new AbortController().signal,
    });
    expect(answer).toEqual(items);
    expect(host.calls).toContainEqual({
      command: "complete_path",
      args: { root: "/work/app", query: "src/ma", hidden: "typed" },
    });
  });

  test("asks for hidden files with the rest when told to", async () => {
    const host = new Host();
    host.replies.set("complete_path", []);
    await pathProvider(host, { root: "/work/app", hidden: "always" }).complete("", {
      signal: new AbortController().signal,
    });
    expect(host.calls).toContainEqual({
      command: "complete_path",
      args: { root: "/work/app", query: "", hidden: "always" },
    });
  });

  test("a stale query's answer is dropped", async () => {
    const host = new Host();
    host.replies.set("complete_path", [{ label: "a", insertText: "@a", kind: "file" }]);
    const stale = new AbortController();
    stale.abort();
    expect(
      await pathProvider(host, { root: "/work/app" }).complete("", { signal: stale.signal }),
    ).toEqual([]);
  });
});

describe("fileFinder", () => {
  test("asks the host which paths are there, and for the files under the folder it names that a path ends with", async () => {
    const host = new Host();
    host.replies.set("existing_files", ["/work/app/a.ts"]);
    host.replies.set("find_files", ["/work/app/src/b.ts"]);
    const finder = fileFinder(host, { root: "/work/app" });
    expect(await finder.existing(["/work/app/a.ts", "/work/app/c.ts"])).toEqual(["/work/app/a.ts"]);
    expect(await finder.find("b.ts")).toEqual(["/work/app/src/b.ts"]);
    expect(host.calls.slice(-2)).toEqual([
      { command: "existing_files", args: { paths: ["/work/app/a.ts", "/work/app/c.ts"] } },
      { command: "find_files", args: { root: "/work/app", path: "b.ts" } },
    ]);
  });
});

describe("systemOpener", () => {
  test("asks the host to open a file or a link", async () => {
    const host = new Host();
    const opener = systemOpener(host);
    await opener.openFile("/work/app/a.ts");
    await opener.openLink("https://example.com");
    expect(host.calls.slice(-2)).toEqual([
      { command: "open_location", args: { path: "/work/app/a.ts" } },
      { command: "open_link", args: { url: "https://example.com" } },
    ]);
  });
});

describe("images", () => {
  test("the files picked in the dialog come back as files, and those refused with why", async () => {
    const host = new Host();
    host.replies.set("pick_images", {
      images: [{ name: "shot.png", mimeType: "image/png", data: "AQID" }],
      refused: ["notes.pdf is not an image the agent can take: PNG, JPEG, GIF or WebP"],
    });
    const [file, refused] = await imagePicker(host)();
    expect(file instanceof File ? [file.name, file.type, file.size] : file).toEqual([
      "shot.png",
      "image/png",
      3,
    ]);
    expect(refused).toEqual({
      refused: "notes.pdf is not an image the agent can take: PNG, JPEG, GIF or WebP",
    });
  });

  test("an image is opened in a window by the host", async () => {
    const host = new Host();
    await imageWindow(host)({ data: "AQID", mimeType: "image/png", source: "message" });
    expect(host.calls).toContainEqual({
      command: "open_image",
      args: { image: { data: "AQID", mimeType: "image/png", source: "message" } },
    });
  });
});

describe("systemImageActions", () => {
  const image = {
    data: "AQID",
    mimeType: "image/png",
    name: "shot.png",
    source: "message" as const,
  };

  test("asks the host to open, reveal, share and copy an image", async () => {
    const host = new Host();
    host.replies.set("image_actions", { share: true });
    const actions = await systemImageActions(host);
    await actions.openWithApp?.(image);
    await actions.reveal?.(image);
    await actions.share?.(image, { x: 1, y: 2, width: 3, height: 4 } as DOMRect);
    await actions.copyImage?.({ width: 1, height: 1, rgba: new Uint8ClampedArray([1, 2, 3, 4]) });
    await actions.copyText?.("/a/b.png");
    expect(host.calls.slice(1)).toEqual([
      { command: "image_open", args: { image } },
      { command: "image_reveal", args: { image } },
      {
        command: "image_share",
        args: { image, anchor: { x: 1, y: 2, width: 3, height: 4 } },
      },
      { command: "copy_image", args: { width: 1, height: 1, rgba: "AQIDBA==" } },
      { command: "copy_text", args: { text: "/a/b.png" } },
    ]);
  });

  test("offers no share sheet where the system has none", async () => {
    const host = new Host();
    host.replies.set("image_actions", { share: false });
    expect((await systemImageActions(host)).share).toBeUndefined();
  });

  test("takes the image's path as a file where the user is", async () => {
    const host = new Host();
    host.replies.set("image_actions", { share: true });
    expect((await systemImageActions(host)).local).toBe(true);
  });

  test("away from the session's machine, sends images without their path and does not reveal them", async () => {
    const host = new Host();
    host.replies.set("image_actions", { share: true });
    const onDisk = { ...image, path: "/work/shots/login.png" };
    const actions = await systemImageActions(host, { local: false });
    await actions.openWithApp?.(onDisk);
    await actions.share?.(onDisk, { x: 1, y: 2, width: 3, height: 4 } as DOMRect);
    expect(actions.local).toBe(false);
    expect(actions.reveal).toBeUndefined();
    expect(host.calls.slice(1)).toEqual([
      { command: "image_open", args: { image } },
      {
        command: "image_share",
        args: { image, anchor: { x: 1, y: 2, width: 3, height: 4 } },
      },
    ]);
  });
});

describe("pageImageActions", () => {
  const image = {
    data: "AQID",
    mimeType: "image/png",
    name: "shot.png",
    source: "message" as const,
  };

  /** A browser's Web Share API, played by hand: what it was given to share. */
  function webShare(can: (data: ShareData) => boolean) {
    const shared: ShareData[] = [];
    return {
      shared,
      canShare: can,
      share: (data: ShareData) => {
        shared.push(data);
        return Promise.resolve();
      },
    };
  }

  test("shares the image's bytes as a file, named and typed as the image is", async () => {
    const web = webShare(() => true);
    const actions = pageImageActions(web);
    await actions.share?.(image, {} as DOMRect);
    const [file] = web.shared[0]?.files ?? [];
    expect(web.shared).toHaveLength(1);
    expect(file?.name).toBe("shot.png");
    expect(file?.type).toBe("image/png");
  });

  test("takes no path as a file where the user is: a page reads none", () => {
    expect(pageImageActions(webShare(() => true)).local).toBe(false);
  });

  test("offers no share where the browser cannot share files", () => {
    expect(pageImageActions(webShare(() => false)).share).toBeUndefined();
    expect(pageImageActions({}).share).toBeUndefined();
    expect(pageImageActions(undefined).share).toBeUndefined();
  });

  test("refuses an image without bytes, or one of a type the browser does not share", async () => {
    const web = webShare((data) => data.files?.[0]?.type !== "image/svg+xml");
    const actions = pageImageActions(web);
    await expect(
      actions.share?.({ src: "https://example.com/a.png", source: "markdown" }, {} as DOMRect),
    ).rejects.toThrow("the image has no bytes");
    await expect(
      actions.share?.(
        { data: "AQID", mimeType: "image/svg+xml", source: "message" },
        {} as DOMRect,
      ),
    ).rejects.toThrow("the browser cannot share this image");
    expect(web.shared).toEqual([]);
  });
});
