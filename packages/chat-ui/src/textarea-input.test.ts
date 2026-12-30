import { describe, expect, test } from "vitest";
import { anchorOf, caretOf, extendsDraft, overflowEdges, segments } from "./textarea-input.ts";

describe("the built-in input's tokens", () => {
  test("cut the text into plain runs and the marked ranges", () => {
    expect(
      segments("see @a and @b.", [
        { from: 4, to: 6 },
        { from: 11, to: 13 },
      ]),
    ).toEqual([
      { text: "see ", token: false },
      { text: "@a", token: true },
      { text: " and ", token: false },
      { text: "@b", token: true },
      { text: ".", token: false },
    ]);
  });

  test("tell which of them open something", () => {
    expect(segments("#a", [{ from: 0, to: 2, opens: "A" }])[1]).toEqual({
      text: "#a",
      token: true,
      opens: "A",
    });
  });

  test("are none for no ranges", () => {
    expect(segments("plain", [])).toEqual([{ text: "plain", token: false }]);
  });

  test("leave out a range past the text or overlapping the one before", () => {
    expect(
      segments("@a", [
        { from: 0, to: 2 },
        { from: 1, to: 2 },
        { from: 3, to: 5 },
      ]),
    ).toEqual([
      { text: "", token: false },
      { text: "@a", token: true },
      { text: "", token: false },
    ]);
  });
});

describe("the built-in input's caret", () => {
  test("is where the selection was extended to", () => {
    expect(caretOf({ selectionStart: 2, selectionEnd: 5, selectionDirection: "forward" })).toBe(5);
    expect(caretOf({ selectionStart: 2, selectionEnd: 5, selectionDirection: "backward" })).toBe(2);
    expect(caretOf({ selectionStart: 3, selectionEnd: 3, selectionDirection: "none" })).toBe(3);
  });
});

describe("the built-in input's anchor", () => {
  test("is the selection's other end, the caret again with nothing selected", () => {
    expect(anchorOf({ selectionStart: 2, selectionEnd: 5, selectionDirection: "forward" })).toBe(2);
    expect(anchorOf({ selectionStart: 2, selectionEnd: 5, selectionDirection: "backward" })).toBe(
      5,
    );
    expect(anchorOf({ selectionStart: 3, selectionEnd: 3, selectionDirection: "none" })).toBe(3);
  });
});

describe("whether a draft can only have grown", () => {
  test("it can when text was written at its end", () => {
    expect(extendsDraft("see", "see it")).toBe(true);
    expect(extendsDraft("see", "see")).toBe(true);
  });

  test("it may have shrunk when text was taken away or replaced", () => {
    expect(extendsDraft("see it", "see")).toBe(false);
    expect(extendsDraft("a\nb\nc", "a much longer line")).toBe(false);
  });

  test("it may have shrunk when a long word was cut by a space, and wraps in fewer lines", () => {
    expect(extendsDraft("see somethinglong", "see something long")).toBe(false);
  });

  test("it may have shrunk from nothing written, which was as tall as its placeholder", () => {
    expect(extendsDraft("", "s")).toBe(false);
  });
});

describe("the built-in input's overflow", () => {
  test("is on neither side when the whole draft shows", () => {
    expect(overflowEdges({ scrollTop: 0, scrollHeight: 120, clientHeight: 120 })).toEqual({
      above: false,
      below: false,
    });
  });

  test("lies below a long draft scrolled to its start", () => {
    expect(overflowEdges({ scrollTop: 0, scrollHeight: 900, clientHeight: 300 })).toEqual({
      above: false,
      below: true,
    });
  });

  test("lies on both sides of a long draft scrolled to its middle", () => {
    expect(overflowEdges({ scrollTop: 300, scrollHeight: 900, clientHeight: 300 })).toEqual({
      above: true,
      below: true,
    });
  });

  test("lies above a long draft scrolled to its end, a fraction of a pixel short counting as the end", () => {
    expect(overflowEdges({ scrollTop: 599.5, scrollHeight: 900, clientHeight: 300 })).toEqual({
      above: true,
      below: false,
    });
  });
});
