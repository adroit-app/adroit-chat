import { describe, expect, test } from "vitest";
import { fitScale, panned, wheelFactor, zoomedAt } from "./view.ts";

describe("fitting an image to its window", () => {
  test("a larger image is scaled down to fit whole", () => {
    expect(fitScale({ width: 2000, height: 1000 }, { width: 1000, height: 1000 })).toBe(0.5);
  });

  test("a smaller one is shown at its own size, never enlarged", () => {
    expect(fitScale({ width: 200, height: 100 }, { width: 1000, height: 1000 })).toBe(1);
  });

  test("leaves a margin round it when asked", () => {
    expect(fitScale({ width: 2000, height: 1000 }, { width: 1080, height: 1080 }, 40)).toBe(0.5);
  });
});

describe("zooming", () => {
  test("keeps the point under the pointer where it is", () => {
    const view = { scale: 1, x: 0, y: 0 };
    const next = zoomedAt(view, 2, { x: 100, y: 50 });
    expect(next.scale).toBe(2);
    // The image point that was at (100, 50) is there still.
    expect((100 - next.x) / next.scale).toBe(100);
    expect((50 - next.y) / next.scale).toBe(50);
  });

  test("stops between a tenth and thirty-two times the image's size", () => {
    expect(zoomedAt({ scale: 20, x: 0, y: 0 }, 2, { x: 0, y: 0 }).scale).toBe(32);
    expect(zoomedAt({ scale: 0.15, x: 0, y: 0 }, 0.5, { x: 0, y: 0 }).scale).toBe(0.1);
  });

  test("a wheel turned towards the user zooms out, away zooms in, whatever unit it counts in", () => {
    expect(wheelFactor(100, 0)).toBeLessThan(1);
    expect(wheelFactor(-100, 0)).toBeGreaterThan(1);
    expect(wheelFactor(-100, 0) * wheelFactor(100, 0)).toBeCloseTo(1);
    // Lines count as more than pixels, as a mouse wheel's notch moves further than a trackpad's.
    expect(wheelFactor(-3, 1)).toBeCloseTo(wheelFactor(-30, 0));
  });
});

describe("panning", () => {
  test("moves the image by how far the pointer moved", () => {
    expect(panned({ scale: 2, x: 10, y: 10 }, { x: 5, y: -3 })).toEqual({ scale: 2, x: 15, y: 7 });
  });
});
