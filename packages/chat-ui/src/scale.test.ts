import { describe, expect, test } from "vitest";
import { fontScaleProperty } from "./scale.ts";

describe("fontScale", () => {
  test("a positive scale is written as it is", () => {
    expect(fontScaleProperty(1.5)).toBe("1.5");
    expect(fontScaleProperty(0.8)).toBe("0.8");
  });

  test("no scale leaves the size to the page's own custom property", () => {
    expect(fontScaleProperty(null)).toBeNull();
    expect(fontScaleProperty(undefined)).toBeNull();
  });

  test("a scale that could not be drawn is no scale", () => {
    expect(fontScaleProperty(0)).toBeNull();
    expect(fontScaleProperty(-1)).toBeNull();
    expect(fontScaleProperty(Number.NaN)).toBeNull();
    expect(fontScaleProperty(Number.POSITIVE_INFINITY)).toBeNull();
  });
});
