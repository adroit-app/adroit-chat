// Screenshots every story of the static Storybook build in both themes,
// opened from disk: Playwright drives Chromium over a pipe, so no port opens.
// Usage: node scripts/shots.mjs [story-id-substring...]
import { readFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright";

const build = resolve("dist/storybook");
const out = resolve("dist/shots");
mkdirSync(out, { recursive: true });
const filters = process.argv.slice(2);
const index = JSON.parse(readFileSync(`${build}/index.json`, "utf8"));
const ids = Object.values(index.entries)
  .filter((e) => e.type === "story")
  .map((e) => e.id)
  .filter((id) => filters.length === 0 || filters.some((f) => id.includes(f)));

const browser = await chromium.launch({ args: ["--allow-file-access-from-files"] });
const page = await browser.newPage({ viewport: { width: 960, height: 760 } });
page.on("pageerror", (e) => console.error(`page error: ${e.message}`));
page.on("console", (m) => m.type() === "error" && console.error(`console: ${m.text()}`));
for (const id of ids) {
  for (const theme of ["light", "dark"]) {
    const url = `${pathToFileURL(`${build}/iframe.html`)}?id=${id}&viewMode=story&globals=theme:${theme}`;
    await page.goto(url);
    await page.waitForSelector(
      "adroit-chat, adroit-preferences, adroit-image-viewer, adroit-session-start",
    );
    // Lets the fake agent finish, the libraries load and the code be coloured.
    await page.waitForTimeout(id.includes("rendering") ? 4000 : 1500);
    const file = `${out}/${id}-${theme}.png`;
    await page.screenshot({ path: file });
    console.log(file);
  }
}
await browser.close();
