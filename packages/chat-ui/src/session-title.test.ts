import { describe, expect, test } from "vitest";
import { keptName, renameTo, titleToTell } from "./session-title.ts";

describe("a rename", () => {
  test("takes the name trimmed", () => {
    expect(renameTo("  Login loop ", "Fix the login redirect loop")).toBe("Login loop");
  });

  test("is no rename when the name is blank", () => {
    expect(renameTo("   ", "Fix the login redirect loop")).toBeNull();
  });

  test("is no rename when the name is the one the session goes by", () => {
    expect(renameTo(" Fix the login redirect loop", "Fix the login redirect loop")).toBeNull();
  });
});

describe("the name the user gave", () => {
  test("is kept while the agent reports no title after it", () => {
    expect(
      keptName("Login loop", "Fix the login redirect loop", "Fix the login redirect loop"),
    ).toBe("Login loop");
  });

  test("gives way to a title the agent reports after it", () => {
    expect(keptName("Login loop", "Login redirect loop", "Fix the login redirect loop")).toBeNull();
  });

  test("gives way to the agent dropping its title after it", () => {
    expect(keptName("Login loop", null, "Fix the login redirect loop")).toBeNull();
  });

  test("is none when none was given", () => {
    expect(keptName(null, "Fix the login redirect loop", null)).toBeNull();
  });
});

describe("the title told to the host", () => {
  test("is told when it differs from the one told last", () => {
    expect(titleToTell("Login loop", "Fix the login redirect loop")).toBe("Login loop");
  });

  test("is told first of all", () => {
    expect(titleToTell("New session", null)).toBe("New session");
  });

  test("is not told again", () => {
    expect(titleToTell("Login loop", "Login loop")).toBeNull();
  });
});
