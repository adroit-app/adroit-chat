/**
 * The test id of the element a story is drawn into, its `canvasElement`.
 * Storybook's own preview draws into `#storybook-root`, but under
 * `@storybook/addon-vitest` the canvas is a bare `div` appended to the body,
 * with nothing else to find it by.
 */
export const STORY_ROOT = "story-root";
