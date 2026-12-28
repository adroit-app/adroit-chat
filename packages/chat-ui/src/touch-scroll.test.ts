import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { TouchScroll } from "./touch-scroll.ts";

/** Longer than a scroll carried on by momentum goes without moving. */
const LONG_ENOUGH = 1000;
/** As long as momentum about to end takes to move a pixel. */
const LAST_PIXELS = 100;

describe("a scroll by touch", () => {
  let scroller: EventTarget;
  let settled: number;
  let touch: TouchScroll;
  let frames: (() => void)[];

  const frame = () => {
    for (const run of frames.splice(0)) run();
  };
  const wait = (ms: number) => {
    vi.advanceTimersByTime(ms);
    frame();
  };
  const tell = (type: string, changed: number[], on: number[] = [], target = scroller) => {
    const touches = (ids: number[]) => ids.map((identifier) => ({ identifier }));
    target.dispatchEvent(
      Object.assign(new Event(type), { changedTouches: touches(changed), touches: touches(on) }),
    );
  };
  const scroll = () => scroller.dispatchEvent(new Event("scroll"));

  beforeEach(() => {
    vi.useFakeTimers();
    scroller = new EventTarget();
    settled = 0;
    frames = [];
    touch = new TouchScroll(
      scroller,
      () => settled++,
      (run) => frames.push(run),
    );
  });
  afterEach(() => {
    touch.dispose();
    vi.useRealTimers();
  });

  test("moves nothing by wheel or key", () => {
    scroll();
    expect(touch.moving).toBe(false);
    wait(LONG_ENOUGH);
    expect(settled).toBe(0);
  });

  test("lasts while the finger is down, moving or not", () => {
    tell("touchstart", [1], [1]);
    scroll();
    wait(LONG_ENOUGH);
    expect(touch.moving).toBe(true);
    expect(settled).toBe(0);
  });

  test("lasts while momentum carries it on, and settles once after", () => {
    tell("touchstart", [1], [1]);
    tell("touchend", [1]);
    for (let i = 0; i < 30; i++) {
      wait(LAST_PIXELS);
      expect(touch.moving).toBe(true);
      scroll();
    }
    expect(settled).toBe(0);
    wait(LONG_ENOUGH);
    expect(touch.moving).toBe(false);
    expect(settled).toBe(1);
    scroll();
    expect(touch.moving).toBe(false);
    wait(LONG_ENOUGH);
    expect(settled).toBe(1);
  });

  test("is not taken for settled by a page too busy to be told of it", () => {
    tell("touchstart", [1], [1]);
    tell("touchend", [1]);
    vi.advanceTimersByTime(LONG_ENOUGH);
    // The scroll held up meanwhile is told just before the next frame.
    scroll();
    frame();
    expect(touch.moving).toBe(true);
    expect(settled).toBe(0);
    wait(LONG_ENOUGH);
    expect(settled).toBe(1);
  });

  test("goes on when a finger is put down again before it settled", () => {
    tell("touchstart", [1], [1]);
    tell("touchend", [1]);
    wait(LAST_PIXELS);
    tell("touchstart", [2], [2]);
    wait(LONG_ENOUGH);
    expect(touch.moving).toBe(true);
    tell("touchcancel", [2]);
    wait(LONG_ENOUGH);
    expect(settled).toBe(1);
  });

  test("lasts until the last finger on it is lifted, whatever others touch", () => {
    tell("touchstart", [1, 2], [1, 2]);
    tell("touchend", [1], [2]);
    wait(LONG_ENOUGH);
    expect(touch.moving).toBe(true);
    // A third finger still rests elsewhere on the page.
    tell("touchend", [2], [3]);
    wait(LONG_ENOUGH);
    expect(settled).toBe(1);
  });

  test("ends for a finger whose row was taken away under it", () => {
    const row = new EventTarget();
    const start = Object.assign(new Event("touchstart"), {
      changedTouches: [{ identifier: 1 }],
      touches: [{ identifier: 1 }],
    });
    Object.defineProperty(start, "composedPath", { value: () => [row, scroller] });
    scroller.dispatchEvent(start);
    // Told to the row alone: out of the page, it has nothing to bubble to.
    tell("touchend", [1], [], row);
    wait(LONG_ENOUGH);
    expect(settled).toBe(1);
  });

  test("tells of nothing once disposed", () => {
    tell("touchstart", [1], [1]);
    tell("touchend", [1]);
    touch.dispose();
    wait(LONG_ENOUGH);
    expect(settled).toBe(0);
  });
});
