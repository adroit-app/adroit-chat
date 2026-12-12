import { describe, expect, test } from "vitest";
import { draftOf, inputStateOf, promptOf, restoredDraft, sameInputState } from "./input.ts";
import { initialState } from "./state.ts";

const idle = initialState("s1");
const running = { ...idle, activity: "running" as const };
const blocked = { ...idle, activity: "requires_action" as const };
const commands = [{ type: "command", name: "init", description: "Write CLAUDE.md" }] as never[];

describe("inputStateOf", () => {
  test("a Chat without a session is not working and offers nothing", () => {
    expect(inputStateOf(null)).toEqual({
      connected: false,
      working: false,
      commands: [],
      openAsks: 0,
    });
  });

  test("an idle session is not working", () => {
    expect(inputStateOf(idle)).toMatchObject({ connected: true, working: false });
  });

  test("the open asks are counted", () => {
    const asking = { ...idle, entries: [{ kind: "ask", id: "a", ask: {}, answer: null }] } as never;
    expect(inputStateOf(asking).openAsks).toBe(1);
  });

  test("a running session is working", () => {
    expect(inputStateOf(running)).toMatchObject({ working: true });
  });

  test("a session waiting on the user is still working", () => {
    expect(inputStateOf(blocked)).toMatchObject({ working: true });
  });

  test("the slash commands are the ones the agent last reported", () => {
    expect(inputStateOf({ ...idle, commands }).commands).toEqual(commands);
  });
});

describe("sameInputState", () => {
  test("states built from the same session are the same", () => {
    expect(sameInputState(inputStateOf(idle), inputStateOf(idle))).toBe(true);
  });

  test("a change of work or commands makes them differ", () => {
    const base = inputStateOf(idle);
    expect(sameInputState(base, inputStateOf(running))).toBe(false);
    expect(sameInputState(base, inputStateOf({ ...idle, commands }))).toBe(false);
    expect(sameInputState(base, inputStateOf(null))).toBe(false);
  });
});

describe("promptOf", () => {
  test("text alone is one text block", () => {
    expect(promptOf("hello", {})).toEqual([{ type: "text", text: "hello" }]);
  });

  test("images follow the text, each as an image block", () => {
    const png = { data: "iVBOR", mimeType: "image/png" };
    const jpeg = { data: "/9j/", mimeType: "image/jpeg", uri: "file:///a.jpg" };
    expect(promptOf("look", { images: [png, jpeg] })).toEqual([
      { type: "text", text: "look" },
      { type: "image", data: "iVBOR", mimeType: "image/png" },
      { type: "image", data: "/9j/", mimeType: "image/jpeg", uri: "file:///a.jpg" },
    ]);
  });

  test("images without text are sent without a text block", () => {
    const png = { data: "iVBOR", mimeType: "image/png" };
    expect(promptOf("  ", { images: [png] })).toEqual([
      { type: "image", data: "iVBOR", mimeType: "image/png" },
    ]);
  });

  test("nothing to send is no prompt", () => {
    expect(promptOf(" \n", {})).toBeNull();
    expect(promptOf("", { images: [] })).toBeNull();
  });
});

describe("promptOf with resources", () => {
  test("resources follow the text and images", () => {
    const link = { type: "resource_link", uri: "file:///w/a.ts", name: "a.ts" } as never;
    const sent = promptOf("see @a.ts", { resources: [link] });
    expect(sent).toEqual([{ type: "text", text: "see @a.ts" }, link]);
  });
});

describe("draftOf", () => {
  const image = { mimeType: "image/png", data: "AAAA" };

  test("gives back the text and images a prompt was sent with, as the composer took them", () => {
    const sent = promptOf("look at this", { images: [image] });

    expect(draftOf(sent ?? [])).toEqual({ text: "look at this", images: [image] });
  });

  test("leaves out what mentions were read into, which the text still names", () => {
    const resource = {
      type: "resource_link",
      uri: "file:///w/a.ts",
      name: "a.ts",
    } as never;
    const sent = promptOf("see @a.ts", { resources: [resource] });

    expect(draftOf(sent ?? [])).toEqual({ text: "see @a.ts", images: [] });
  });

  test("an images-only prompt gives back no text", () => {
    const sent = promptOf("", { images: [image] });

    expect(draftOf(sent ?? [])).toEqual({ text: "", images: [image] });
  });
});

describe("restoredDraft", () => {
  test("a prompt taken back into an empty composer is its text", () => {
    expect(restoredDraft("", "fix it")).toBe("fix it");
    expect(restoredDraft("  \n", "fix it")).toBe("fix it");
  });

  test("a prompt taken back follows what is written, a blank line between", () => {
    expect(restoredDraft("half a thought", "fix it")).toBe("half a thought\n\nfix it");
  });

  test("a prompt with no text leaves what is written as it is", () => {
    expect(restoredDraft("half a thought", "")).toBe("half a thought");
  });
});
