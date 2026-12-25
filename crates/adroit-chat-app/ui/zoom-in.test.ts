import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

const script = readFileSync(new URL("zoom-in.js", import.meta.url), "utf8");

/** What the page's script does with a key: the commands it calls, and whether the key goes on. */
function press(
  key: string,
  held: { meta?: boolean; ctrl?: boolean; alt?: boolean; shift?: boolean },
) {
  let listener: (event: unknown) => void = () => {};
  const invoked: string[] = [];
  let goesOn = true;
  let reachesPage = true;
  new Function("addEventListener", "window", script)(
    (_type: string, added: typeof listener) => {
      listener = added;
    },
    { __TAURI_INTERNALS__: { invoke: (command: string) => invoked.push(command) } },
  );
  listener({
    key,
    metaKey: held.meta ?? false,
    ctrlKey: held.ctrl ?? false,
    altKey: held.alt ?? false,
    shiftKey: held.shift ?? false,
    preventDefault: () => {
      goesOn = false;
    },
    stopPropagation: () => {
      reachesPage = false;
    },
  });
  return { invoked, goesOn, reachesPage };
}

const zoomed = { invoked: ["zoom_in"], goesOn: false, reachesPage: false };
const left = { invoked: [], goesOn: true, reachesPage: true };

test.each([
  ["Ctrl++", "+", { ctrl: true, shift: true }],
  ["Cmd++ from a key of its own", "+", { meta: true }],
  ["Cmd++ as WebKit names it on macOS", "=", { meta: true, shift: true }],
])("%s zooms in once, and goes no further", (_name, key, held) => {
  expect(press(key, held)).toEqual(zoomed);
});

test.each([
  ["Cmd+=, the menu's key", "=", { meta: true }],
  ["Ctrl+=, the menu's key", "=", { ctrl: true }],
  ["a typed +", "+", { shift: true }],
  ["Cmd+Option++", "+", { meta: true, alt: true, shift: true }],
  ["Cmd+-", "-", { meta: true }],
])("%s is left alone", (_name, key, held) => {
  expect(press(key, held)).toEqual(left);
});
