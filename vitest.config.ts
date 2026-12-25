import { storybookTest } from "@storybook/addon-vitest/vitest-plugin";
import { playwright } from "@vitest/browser-playwright";
import { defineConfig, type TestProjectInlineConfiguration } from "vitest/config";

/** The stories played in Chromium in `theme`, each compared with its screenshot. */
function visual(theme: "light" | "dark"): TestProjectInlineConfiguration {
  const screenshots = process.env.SCREENSHOTS === "1";
  return {
    extends: true,
    plugins: [storybookTest({ configDir: ".storybook", initialGlobals: { theme } })],
    test: {
      name: `storybook-${theme}`,
      setupFiles: [".storybook/vitest.setup.ts"],
      provide: { screenshots },
      // The Storybook plugin turns writes off unless they are asked for, and
      // the screenshot matcher writes the screenshots it takes.
      api: { allowWrite: screenshots },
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
          include: [
            "crates/*/ui/**/*.test.ts",
            "packages/*/src/**/*.test.ts",
            "stories/**/*.test.ts",
          ],
          environment: "node",
        },
      },
      visual("light"),
      visual("dark"),
    ],
  },
});
