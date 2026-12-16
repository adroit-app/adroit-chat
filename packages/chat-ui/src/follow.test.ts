import { describe, expect, test } from "vitest";
import { scrollStep } from "./follow.ts";

describe("how far a reader moves the transcript", () => {
  test("a line is a line of the transcript's text", () => {
    expect(scrollStep("line", 600, 20)).toBe(20);
  });

  test("a half is half the view", () => {
    expect(scrollStep("half", 600, 20)).toBe(300);
    expect(scrollStep("half", 601, 20)).toBe(300);
  });

  test("a page is the view, less two lines kept in sight", () => {
    expect(scrollStep("page", 600, 20)).toBe(560);
  });

  test("a page is never less than a line, however low the view", () => {
    expect(scrollStep("page", 30, 20)).toBe(20);
    expect(scrollStep("half", 10, 20)).toBe(20);
  });
});
