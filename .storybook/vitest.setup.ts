import { afterEach, beforeEach, expect, inject, vi } from "vitest";
import { page } from "vitest/browser";
import { STORY_ROOT } from "./story-root.ts";

declare module "vitest" {
  export interface ProvidedContext {
    screenshots: boolean;
  }
}

// The Chat shows how long each tool took, from the wall clock: frozen, every
// run draws the same times, and a screenshot can match.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-01T09:00:00Z") });
});

// Every story is compared with the screenshot taken of it in the same theme,
// when the run takes screenshots: only in the VM image the baselines come from.
afterEach(async ({ task }) => {
  try {
    if (!inject("screenshots") || task.result?.state === "fail") return;
    await document.fonts.ready;
    const theme = document.documentElement.dataset.theme ?? "dark";
    // Storybook resumes the animations it paused for the play function before
    // this runs: a spinner caught mid-turn would never match.
    await expect.element(page.getByTestId(STORY_ROOT)).toMatchScreenshot(`${task.name}-${theme}`, {
      screenshotOptions: { animations: "disabled" },
    });
  } finally {
    vi.useRealTimers();
  }
});
