import { describe, expect, test } from "vitest";
import { suggestionText } from "./suggestion.ts";

describe("the text a suggested prompt offers", () => {
  test("a suggestion of text is offered as its text", () => {
    expect(suggestionText([{ type: "text", text: "run the tests" }])).toBe("run the tests");
  });

  test("text blocks are joined as one prompt", () => {
    expect(
      suggestionText([
        { type: "text", text: "run the tests" },
        { type: "text", text: " and commit" },
      ]),
    ).toBe("run the tests and commit");
  });

  test("none is offered without a suggestion", () => {
    expect(suggestionText(null)).toBeNull();
  });

  test("a suggestion of blank text offers nothing", () => {
    expect(suggestionText([{ type: "text", text: "  \n" }])).toBeNull();
  });

  test("a suggestion that carries more than text is not offered, as the composer holds only text", () => {
    expect(
      suggestionText([
        { type: "text", text: "look at " },
        { type: "resource_link", name: "a.ts", uri: "file:///a.ts" },
      ]),
    ).toBeNull();
  });
});
