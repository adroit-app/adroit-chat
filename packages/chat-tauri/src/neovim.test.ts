import type { NeovimNotice } from "@adroit-app/chat-ui/prompt-neovim";
import { describe, expect, test } from "vitest";
import { type NeovimTransport, neovimLink, promptEditor } from "./neovim.ts";

function transport() {
  const asked: [string, unknown][] = [];
  let send: ((notice: NeovimNotice) => void) | null = null;
  let stopped = 0;
  const fake: NeovimTransport = {
    invoke: async (command, args) => {
      asked.push([command, args]);
      return { text: "draft" };
    },
    subscribe: async (handler) => {
      send = handler;
      return () => {
        stopped += 1;
      };
    },
  };
  return {
    fake,
    asked,
    send: (notice: NeovimNotice) => send?.(notice),
    stopped: () => stopped,
  };
}

const closed = (editor: string): NeovimNotice => ({ notice: "closed", editor });

describe("neovimLink", () => {
  test("a request is asked of the plugin's neovim command, and its answer is the plugin's", async () => {
    const t = transport();
    const link = await neovimLink(t.fake);

    const answer = await link.ask({ op: "close", editor: "e1" });

    expect(t.asked).toEqual([["neovim", { request: { op: "close", editor: "e1" } }]]);
    expect(answer).toEqual({ text: "draft" });
  });

  test("every handler listening hears each notice, from the moment it listens", async () => {
    const t = transport();
    const link = await neovimLink(t.fake);
    const heard: string[] = [];
    link.listen((notice) => heard.push(`a:${notice.editor}`));
    t.send(closed("e1"));
    link.listen((notice) => heard.push(`b:${notice.editor}`));
    t.send(closed("e2"));

    expect(heard).toEqual(["a:e1", "a:e2", "b:e2"]);
  });

  test("a handler that stopped listening hears nothing more", async () => {
    const t = transport();
    const link = await neovimLink(t.fake);
    const heard: string[] = [];
    const stop = link.listen((notice) => heard.push(notice.editor));
    stop();
    t.send(closed("e1"));

    expect(heard).toEqual([]);
  });

  test("stopping the link stops hearing the host", async () => {
    const t = transport();
    const link = await neovimLink(t.fake);
    link.stop();

    expect(t.stopped()).toBe(1);
  });
});

describe("promptEditor", () => {
  test("the prompt is written in Neovim only when the settings say so", () => {
    expect(promptEditor({ prompt: { editor: "neovim" } })).toBe("neovim");
    expect(promptEditor({ prompt: { editor: "builtin" } })).toBe("builtin");
    expect(promptEditor({ prompt: { editor: "emacs" } })).toBe("builtin");
    expect(promptEditor({})).toBe("builtin");
  });
});
