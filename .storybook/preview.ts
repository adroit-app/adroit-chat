import type { Preview } from "@storybook/web-components-vite";
import { STORY_ROOT } from "./story-root.ts";

const preview: Preview = {
  globalTypes: {
    theme: {
      description: "The Chat's theme",
      toolbar: {
        title: "Theme",
        icon: "mirror",
        items: [
          { value: "dark", title: "Dark", icon: "moon" },
          { value: "light", title: "Light", icon: "sun" },
        ],
        dynamicTitle: true,
      },
    },
  },
  initialGlobals: { theme: "dark" },
  parameters: { layout: "fullscreen" },
  // Marked so the screenshot hook (vitest.setup.ts) finds what the story drew.
  beforeEach: ({ canvasElement }) => {
    canvasElement.dataset.testid = STORY_ROOT;
  },
  decorators: [
    (story, context) => {
      // The page around the Chat takes its theme too, so no frame of another colour shows.
      document.documentElement.dataset.theme = String(context.globals.theme);
      document.body.style.margin = "0";
      document.body.style.background = context.globals.theme === "light" ? "#f6f7fb" : "#131a24";
      return story();
    },
  ],
};

export default preview;
