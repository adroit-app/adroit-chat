import type { OpenImage } from "@adroit-app/chat-core";
import { describe, expect, test } from "vitest";
import { type ImageActions, shareItems } from "./image-actions.ts";

const sent: OpenImage = { data: "AQID", mimeType: "image/png", source: "message" };
const onDisk: OpenImage = { ...sent, path: "/work/shots/login.png", source: "markdown" };
const every: ImageActions = {
  copyImage: async () => {},
  copyText: async () => {},
  openWithApp: async () => {},
  reveal: async () => {},
  share: async () => {},
};

describe("the share menu", () => {
  test("offers what the host can do with the image", () => {
    expect(shareItems(every, onDisk).map((i) => i.id)).toEqual([
      "open",
      "reveal",
      "copy-path",
      "share",
    ]);
  });

  test("copies a path only for an image that has one", () => {
    expect(shareItems(every, sent).map((i) => i.id)).toEqual(["open", "reveal", "share"]);
  });

  test("leaves out what the host does not do; a path the page copies itself", () => {
    expect(shareItems({ openWithApp: every.openWithApp }, onDisk).map((i) => i.id)).toEqual([
      "open",
      "copy-path",
    ]);
    expect(shareItems(null, onDisk).map((i) => i.id)).toEqual(["copy-path"]);
    expect(shareItems(null, sent)).toEqual([]);
  });

  test("offers nothing that needs a file or bytes for an image shown only by its address", () => {
    const remote: OpenImage = { src: "https://example.com/a.png", source: "markdown" };
    expect(shareItems(every, remote)).toEqual([]);
  });

  test("works from the bytes of a data: URL as from the image's own data", () => {
    const inline: OpenImage = { src: "data:image/png;base64,AQID", source: "markdown" };
    expect(shareItems(every, inline).map((i) => i.id)).toEqual(["open", "reveal", "share"]);
  });

  test("away from the image's machine, neither copies its path nor counts it as a file", () => {
    const away: ImageActions = { ...every, local: false };
    expect(shareItems(away, onDisk).map((i) => i.id)).toEqual(["open", "reveal", "share"]);
    expect(shareItems(away, { path: "/work/a.png", source: "markdown" })).toEqual([]);
  });
});
