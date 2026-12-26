import { describe, expect, test } from "vitest";
import { readOn, scrollStep } from "./follow.ts";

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

describe("how far a key reads on through an item", () => {
  const view = { top: 100, bottom: 700 };

  test("moves nothing for an item in view", () => {
    expect(readOn({ top: 100, bottom: 160 }, view, -1, 80)).toBe(0);
    expect(readOn({ top: 640, bottom: 700 }, view, 1, 80)).toBe(0);
  });

  test("shows the rest of an item cut off by less than a step", () => {
    expect(readOn({ top: 70, bottom: 160 }, view, -1, 80)).toBe(-30);
    expect(readOn({ top: 640, bottom: 730 }, view, 1, 80)).toBe(30);
  });

  test("goes a step at a time through an item with more to read", () => {
    expect(readOn({ top: -2000, bottom: 400 }, view, -1, 80)).toBe(-80);
    expect(readOn({ top: 300, bottom: 3000 }, view, 1, 80)).toBe(80);
  });

  test("leaves what the item has the other way", () => {
    expect(readOn({ top: 300, bottom: 3000 }, view, -1, 80)).toBe(0);
    expect(readOn({ top: -2000, bottom: 400 }, view, 1, 80)).toBe(0);
  });

  test("takes less than a pixel for nothing, as a scroll is rounded", () => {
    expect(readOn({ top: 99.4, bottom: 160 }, view, -1, 80)).toBe(0);
  });
});
