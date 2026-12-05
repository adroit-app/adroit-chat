import { afterEach, expect, inject } from "vitest";
import { page } from "vitest/browser";

declare module "vitest" {
  export interface ProvidedContext {
    screenshots: boolean;
  }
}

// Every story is compared with the screenshot taken of it in the same theme,
// when the run takes screenshots: only in the VM image the baselines come from.
afterEach(async ({ task }) => {
  const root = document.querySelector("#storybook-root");
  if (!inject("screenshots") || !root || task.result?.state === "fail") return;
  await document.fonts.ready;
  const theme = document.documentElement.dataset.theme ?? "dark";
  await expect.element(page.elementLocator(root)).toMatchScreenshot(`${task.name}-${theme}`);
});
