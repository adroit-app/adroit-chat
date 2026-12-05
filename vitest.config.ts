import { storybookTest } from "@storybook/addon-vitest/vitest-plugin";
import { playwright } from "@vitest/browser-playwright";
import { defineConfig, type TestProjectInlineConfiguration } from "vitest/config";

/** The stories played in Chromium in `theme`, each compared with its screenshot. */
function visual(theme: "light" | "dark"): TestProjectInlineConfiguration {
  return {
    extends: true,
    plugins: [storybookTest({ configDir: ".storybook", initialGlobals: { theme } })],
    test: {
      name: `storybook-${theme}`,
      setupFiles: [".storybook/vitest.setup.ts"],
      provide: { screenshots: process.env.SCREENSHOTS === "1" },
      browser: {
        enabled: true,
        headless: true,
        provider: playwright(),
        instances: [{ browser: "chromium" }],
        viewport: { width: 960, height: 760 },
      },
    },
  };
}

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: "unit",
          include: ["packages/*/src/**/*.test.ts"],
          environment: "node",
        },
      },
      visual("light"),
      visual("dark"),
    ],
  },
});
