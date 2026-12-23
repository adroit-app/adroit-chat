// Draws the app's icon files into crates/adroit-chat-app/icons from one geometry.
// The drawings are committed; run this only after changing them (macOS, whose
// iconutil packs the .icns).
// Usage: bun scripts/icon.mjs
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium } from "playwright";

// Adroit's colours, as its own icon wears them.
const VERMILION = "#f2542d";
const INK = "#1b1014";
const WHITE = "#ffffff";

// A speech balloon cut once, across: the conversation above, the prompt at hand
// below. Not cut down the middle as Adroit's A is, since a window here holds one
// session. On a canvas of 100, the mark fills 4..96 by 12..88, as the A does.
const MARK = {
  conversation: "M4 12H96V42H4Z",
  prompt: "M4 49H96V70H25L4 88Z",
};
// Scaled down, the gap blurs; these put it on whole pixels.
const MARK_32 = {
  conversation: "M6 8H26V14H6Z",
  prompt: "M6 16H26V20H11L6 24Z",
};
const MARK_16 = {
  conversation: "M3 4H13V7H3Z",
  prompt: "M3 8H13V10H5L3 12Z",
};

const n = (value) => Number(value.toFixed(2));

/**
 * The drawing made for `size` pixels. `inset` leaves the margin macOS draws
 * around an app icon's body, so that it stands no larger than its neighbours
 * in the Dock.
 */
function icon(size, inset) {
  const grid = size === 16 || size === 32 ? size : 100;
  const mark = { 16: MARK_16, 32: MARK_32, 100: MARK }[grid];
  const margin = inset ? { 16: 1, 32: 2, 100: 0 }[grid] : 0;
  const side = grid - margin * 2;
  const ground = `<rect x="${margin}" y="${margin}" width="${side}" height="${side}" rx="${n(side * 0.23)}" fill="${VERMILION}"/>`;
  const parts = `<path fill="${INK}" d="${mark.conversation}"/>\n<path fill="${WHITE}" d="${mark.prompt}"/>`;
  let body = `${ground}\n${parts}`;
  if (grid === 100) {
    body = `${ground}\n<g transform="translate(19 19) scale(0.62)">\n${parts}\n</g>`;
    // 824 of 1024 units, centred.
    if (inset)
      body = `<g transform="translate(9.765625 9.765625) scale(0.8046875)">\n${body}\n</g>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${grid} ${grid}" role="img" aria-label="adroit-chat">\n<title>adroit-chat</title>\n${body}\n</svg>\n`;
}

/** A Windows icon of PNG images, as every Windows since Vista reads. */
function ico(images) {
  const header = Buffer.alloc(6 + images.length * 16);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  let offset = header.length;
  images.forEach(({ size, png }, i) => {
    const entry = 6 + i * 16;
    header.writeUInt8(size % 256, entry);
    header.writeUInt8(size % 256, entry + 1);
    header.writeUInt16LE(1, entry + 4);
    header.writeUInt16LE(32, entry + 6);
    header.writeUInt32LE(png.length, entry + 8);
    header.writeUInt32LE(offset, entry + 12);
    offset += png.length;
  });
  return Buffer.concat([header, ...images.map(({ png }) => png)]);
}

const out = resolve(import.meta.dirname, "../crates/adroit-chat-app/icons");
const write = (name, data) => {
  writeFileSync(join(out, name), data);
  console.log(name);
};

const browser = await chromium.launch();
const page = await browser.newPage();
async function png(size, inset = false) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(
    `<style>body{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${icon(size, inset)}`,
  );
  return page.screenshot({ omitBackground: true });
}

write("icon.svg", icon(100, false));
write("32x32.png", await png(32));
write("128x128.png", await png(128));
write("128x128@2x.png", await png(256));
write("icon.png", await png(512));
const images = [];
for (const size of [16, 32, 48, 256]) images.push({ size, png: await png(size) });
write("icon.ico", ico(images));

const tmp = mkdtempSync(join(tmpdir(), "adroit-chat-icon-"));
const iconset = join(tmp, "icon.iconset");
mkdirSync(iconset);
for (const points of [16, 32, 128, 256, 512]) {
  writeFileSync(join(iconset, `icon_${points}x${points}.png`), await png(points, true));
  writeFileSync(join(iconset, `icon_${points}x${points}@2x.png`), await png(points * 2, true));
}
await browser.close();
execFileSync("/usr/bin/iconutil", ["-c", "icns", iconset, "-o", join(out, "icon.icns")]);
console.log("icon.icns");
rmSync(tmp, { recursive: true });
