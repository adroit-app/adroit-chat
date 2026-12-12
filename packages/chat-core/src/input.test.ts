import { describe, expect, test } from "vitest";
import { draftOf, inputStateOf, promptOf, restoredDraft, sameInputState } from "./input.ts";
import { initialState } from "./state.ts";

const idle = initialState("s1");
const running = { ...idle, activity: "running" as const };
const blocked = { ...idle, activity: "requires_action" as const };
const commands = [{ type: "command", name: "init", description: "Write CLAUDE.md" }] as never[];

describe("inputStateOf", () => {
  test("a Chat without a session is not working and offers nothing", () => {
    expect(inputStateOf(null, { steer: true })).toEqual({
      connected: false,
      working: false,
      canSteer: false,
      commands: [],
      openAsks: 0,
    });
  });

  test("an idle session is not working, so nothing can be steered", () => {
    expect(inputStateOf(idle, { steer: true })).toMatchObject({
      connected: true,
      working: false,
      canSteer: false,
    });
  });

  test("the open asks are counted", () => {
    const asking = { ...idle, entries: [{ kind: "ask", id: "a", ask: {}, answer: null }] } as never;
    expect(inputStateOf(asking, {}).openAsks).toBe(1);
  });

  test("a running session can be steered when the agent side offers it", () => {
    expect(inputStateOf(running, { steer: true })).toMatchObject({ working: true, canSteer: true });
  });

  test("a running session cannot be steered when the agent side does not offer it", () => {
    expect(inputStateOf(running, {})).toMatchObject({ working: true, canSteer: false });
  });

  test("a session waiting on the user is still working", () => {
    expect(inputStateOf(blocked, {})).toMatchObject({ working: true });
  });

  test("the slash commands are the ones the agent last reported", () => {
    expect(inputStateOf({ ...idle, commands }, {}).commands).toEqual(commands);
  });
});

describe("sameInputState", () => {
  test("states built from the same session are the same", () => {
    expect(sameInputState(inputStateOf(idle, {}), inputStateOf(idle, {}))).toBe(true);
  });

  test("a change of work, steering or commands makes them differ", () => {
    const base = inputStateOf(idle, { steer: true });
    expect(sameInputState(base, inputStateOf(running, { steer: true }))).toBe(false);
    expect(sameInputState(base, inputStateOf({ ...idle, commands }, { steer: true }))).toBe(false);
    expect(sameInputState(base, inputStateOf(null, { steer: true }))).toBe(false);
  });
});

describe("promptOf", () => {
  const working = inputStateOf(running, { steer: true });

  test("text alone is one text block, sent after the work running", () => {
    expect(promptOf("hello", {}, working)).toEqual({
      prompt: [{ type: "text", text: "hello" }],
      steer: false,
    });
  });

  test("images follow the text, each as an image block", () => {
    const png = { data: "iVBOR", mimeType: "image/png" };
    const jpeg = { data: "/9j/", mimeType: "image/jpeg", uri: "file:///a.jpg" };
    expect(promptOf("look", { images: [png, jpeg] }, working)?.prompt).toEqual([
      { type: "text", text: "look" },
      { type: "image", data: "iVBOR", mimeType: "image/png" },
      { type: "image", data: "/9j/", mimeType: "image/jpeg", uri: "file:///a.jpg" },
    ]);
  });

  test("images without text are sent without a text block", () => {
    const png = { data: "iVBOR", mimeType: "image/png" };
    expect(promptOf("  ", { images: [png] }, working)?.prompt).toEqual([
      { type: "image", data: "iVBOR", mimeType: "image/png" },
    ]);
  });

  test("nothing to send is no prompt", () => {
    expect(promptOf(" \n", {}, working)).toBeNull();
    expect(promptOf("", { images: [] }, working)).toBeNull();
  });

  test("delivered into the running turn, it steers when steering is possible", () => {
    expect(promptOf("now", { delivery: "steer" }, working)?.steer).toBe(true);
  });

  test("delivered into the running turn when nothing can be steered, it is sent as usual", () => {
    expect(promptOf("now", { delivery: "steer" }, inputStateOf(idle, { steer: true }))?.steer).toBe(
      false,
    );
    expect(promptOf("now", { delivery: "steer" }, inputStateOf(running, {}))?.steer).toBe(false);
  });
});

describe("promptOf with resources", () => {
  test("resources follow the text and images", () => {
    const link = { type: "resource_link", uri: "file:///w/a.ts", name: "a.ts" } as never;
    const sent = promptOf("see @a.ts", { resources: [link] }, inputStateOf(idle, {}));
    expect(sent?.prompt).toEqual([{ type: "text", text: "see @a.ts" }, link]);
  });
});

describe("draftOf", () => {
  const image = { mimeType: "image/png", data: "AAAA" };

  test("gives back the text and images a prompt was sent with, as the composer took them", () => {
    const sent = promptOf("look at this", { images: [image] }, inputStateOf(idle, {}));

    expect(draftOf(sent?.prompt ?? [])).toEqual({ text: "look at this", images: [image] });
  });

  test("leaves out what mentions were read into, which the text still names", () => {
    const resource = {
      type: "resource_link",
      uri: "file:///w/a.ts",
      name: "a.ts",
    } as never;
    const sent = promptOf("see @a.ts", { resources: [resource] }, inputStateOf(idle, {}));

    expect(draftOf(sent?.prompt ?? [])).toEqual({ text: "see @a.ts", images: [] });
  });

  test("an images-only prompt gives back no text", () => {
    const sent = promptOf("", { images: [image] }, inputStateOf(idle, {}));

    expect(draftOf(sent?.prompt ?? [])).toEqual({ text: "", images: [image] });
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
