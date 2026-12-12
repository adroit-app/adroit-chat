import type { CompletionProvider } from "@adroit-app/chat-core";
import type { HiddenFiles } from "@adroit-app/chat-core/host";
import { describe, expect, test } from "vitest";
import { applySettings, type SettingsTarget } from "./settings.ts";

const providers: Record<HiddenFiles, CompletionProvider> = {
  typed: { trigger: "@", complete: () => [] },
  always: { trigger: "@", complete: () => [] },
};
const paths = (hidden: HiddenFiles) => providers[hidden];

function chat(): SettingsTarget {
  return {
    keymap: null,
    foldThinking: false,
    toolWrap: "wrap",
    fontScale: null,
    theme: undefined,
    markdown: {},
    linkifyPaths: true,
    completionProviders: [providers.typed],
    imageMaxDimension: 1568,
  };
}

describe("applySettings", () => {
  test("each setting the file holds is set on the Chat", () => {
    const target = chat();
    applySettings(
      target,
      {
        keymap: { send: ["Enter"] },
        foldThinking: true,
        toolWrap: "scroll",
        fontScale: 1.2,
        theme: "light",
        markdown: { math: true },
        linkifyPaths: false,
        completion: { paths: false },
        images: { maxDimension: 1024 },
      },
      { paths },
    );
    expect(target).toEqual({
      keymap: { send: ["Enter"] },
      foldThinking: true,
      toolWrap: "scroll",
      fontScale: 1.2,
      theme: "light",
      markdown: { math: true },
      linkifyPaths: false,
      completionProviders: [],
      imageMaxDimension: 1024,
    });
  });

  test("a setting taken out of the file goes back to its default", () => {
    const target = chat();
    applySettings(
      target,
      {
        foldThinking: true,
        toolWrap: "scroll",
        fontScale: 1.5,
        theme: "dark",
        linkifyPaths: false,
      },
      { paths },
    );
    applySettings(target, {}, { paths });
    expect(target).toEqual(chat());
  });

  test("@ offers hidden files with the rest only when the file says so", () => {
    const target = chat();
    applySettings(target, { completion: { hiddenFiles: "always" } }, { paths });
    expect(target.completionProviders).toEqual([providers.always]);
    applySettings(target, { completion: { hiddenFiles: "nonsense" } }, { paths });
    expect(target.completionProviders).toEqual([providers.typed]);
  });

  test("the system's theme is no theme of the Chat's own", () => {
    const target = chat();
    applySettings(target, { theme: "system" }, { paths });
    expect(target.theme).toBeUndefined();
  });

  test("local images show from where the host serves them, unless the file says otherwise", () => {
    const target = { ...chat(), imageBaseUrl: null as string | null };
    const imageBaseUrl = "adroit-chat://localhost/local-image";
    applySettings(target, { markdown: { math: true } }, { paths, imageBaseUrl });
    expect(target.markdown).toEqual({ localImages: "defer", math: true });
    expect(target.imageBaseUrl).toBe(imageBaseUrl);
    applySettings(target, { markdown: { localImages: "block" } }, { paths, imageBaseUrl });
    expect(target.markdown).toEqual({ localImages: "block" });
  });

  test("a value of the wrong kind is the default", () => {
    const target = chat();
    applySettings(
      target,
      { keymap: "Enter", foldThinking: "yes", fontScale: "big", markdown: 1 },
      { paths },
    );
    expect(target).toEqual(chat());
  });
});
