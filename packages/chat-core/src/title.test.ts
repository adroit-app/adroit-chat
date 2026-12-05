import { describe, expect, test } from "vitest";
import { displayTitle } from "./title.ts";

const user = (text: string) => ({
  kind: "user" as const,
  id: "u1",
  content: [{ type: "text" as const, text }],
});

describe("the session's title", () => {
  test("is the agent's, once it has given one", () => {
    expect(displayTitle({ title: "Fix the login loop", entries: [user("hi")] }, null)).toBe(
      "Fix the login loop",
    );
  });

  test("is the first prompt's first line until then", () => {
    expect(
      displayTitle({ title: null, entries: [user("Why does login loop?\nIt keeps going")] }, null),
    ).toBe("Why does login loop?");
  });

  test("is New session only while nothing has been said", () => {
    expect(displayTitle({ title: null, entries: [] }, null)).toBe("New session");
    expect(displayTitle({ title: "  ", entries: [] }, null)).toBe("New session");
  });

  test("is the name the user gave it, over the agent's", () => {
    expect(displayTitle({ title: "Fix the login loop", entries: [] }, "Login")).toBe("Login");
  });
});
