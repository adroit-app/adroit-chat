import { describe, expect, test } from "vitest";
import { openFence } from "./fence.ts";

describe("a fenced block still being written", () => {
  test("is the last block when its closing fence has not arrived", () => {
    expect(openFence("Look:\n\n```mermaid\ngraph TD\n  A-->")).toEqual({ language: "mermaid" });
  });

  test("is open from the moment its opening fence is written", () => {
    expect(openFence("Look:\n\n```ts")).toEqual({ language: "ts" });
    expect(openFence("```")).toEqual({ language: "" });
  });

  test("takes its language from the first word of the info string", () => {
    expect(openFence("```rust title=main.rs\nfn")).toEqual({ language: "rust" });
  });

  test("may be fenced with tildes", () => {
    expect(openFence("~~~py\nprint(1)\n")).toEqual({ language: "py" });
  });

  test("may be indented by up to three spaces", () => {
    expect(openFence("   ```sh\nls")).toEqual({ language: "sh" });
  });

  test("goes on past a shorter fence or the other fence character", () => {
    expect(openFence("````md\n```ts\nx\n```\n")).toEqual({ language: "md" });
    expect(openFence("~~~\n```\n")).toEqual({ language: "" });
  });

  test("goes on past a fence line with text after it", () => {
    expect(openFence("```\ncode\n``` not a close\n")).toEqual({ language: "" });
  });

  test("goes on inside a list item", () => {
    expect(openFence("- step\n\n  ```ts\n  let a\n\n  let b")).toEqual({ language: "ts" });
  });

  test("goes on inside a blockquote", () => {
    expect(openFence("> ```mermaid\n> graph TD\n>   A")).toEqual({ language: "mermaid" });
  });

  test("goes on inside a blockquote inside a list item", () => {
    expect(openFence("1. quote\n\n   > ```\n   > x")).toEqual({ language: "" });
  });
});

describe("a fenced block that is complete", () => {
  test("has its closing fence", () => {
    expect(openFence("```mermaid\ngraph TD\n  A-->B\n```\n\nThat is all.")).toBeNull();
    expect(openFence("```mermaid\ngraph TD\n  A-->B\n```")).toBeNull();
  });

  test("is closed by a longer fence of the same character, indented up to three spaces", () => {
    expect(openFence("```\nx\n   `````  \n")).toBeNull();
    expect(openFence("~~~\nx\n~~~~\n")).toBeNull();
  });

  test("ends with the list item it is in", () => {
    expect(openFence("- step\n\n  ```ts\n  let a\n\nAfter the list.")).toBeNull();
  });

  test("ends with the blockquote it is in", () => {
    expect(openFence("> ```\n> x\n\nAfter the quote.")).toBeNull();
  });
});

describe("text that holds no open fence", () => {
  test("has no fence at all", () => {
    expect(openFence("")).toBeNull();
    expect(openFence("Just a sentence with `code` in it.")).toBeNull();
  });

  test("has backticks too few for a fence", () => {
    expect(openFence("``\nnot a fence")).toBeNull();
  });

  test("has a backtick fence whose info string holds a backtick, which is inline code", () => {
    expect(openFence("```a`b\nx")).toBeNull();
  });

  test("has a fence in an indented code block", () => {
    expect(openFence("Text.\n\n    ```ts\n    x")).toBeNull();
  });

  test("has a fence in a block that a later fence closed", () => {
    expect(openFence("```\none\n```\n\n~~~\ntwo\n~~~\n")).toBeNull();
  });
});
