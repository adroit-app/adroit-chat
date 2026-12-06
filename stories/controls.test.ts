import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";

/**
 * Args whose values are open text, which a text box is right for. Every other
 * arg offers its values as a choice, a switch or a range.
 */
const FREE_TEXT: ReadonlySet<string> = new Set();

/** The controls that offer a fixed list of values, from the argType's `options`. */
const CHOICES = new Set([
  "select",
  "multi-select",
  "radio",
  "inline-radio",
  "check",
  "inline-check",
]);

interface ArgType {
  control?: string | false | { type?: string };
  options?: readonly unknown[];
}

interface StoryLike {
  args?: Record<string, unknown>;
  argTypes?: Record<string, ArgType>;
}

type StoriesModule = { default: StoryLike } & Record<string, unknown>;

const modules = import.meta.glob<StoriesModule>("./*.stories.ts");

function controlOf(argType: ArgType | undefined): string | false | undefined {
  const control = argType?.control;
  return typeof control === "object" ? control.type : control;
}

/** What is wrong with the control Storybook shows for `key`, or nothing. */
function problem(key: string, value: unknown, argType: ArgType | undefined): string | null {
  const control = controlOf(argType);
  if (FREE_TEXT.has(key)) return null;
  if (control === undefined) return `${key}: no control, so Storybook infers one from its value`;
  if (control === "text") return `${key}: a text box, but not declared free text`;
  if (control !== false && CHOICES.has(control)) {
    const options = argType?.options ?? [];
    if (options.length === 0) return `${key}: a ${control} without options`;
    if (value !== undefined && !options.includes(value)) {
      return `${key}: ${JSON.stringify(value)} is not among its options`;
    }
  }
  return null;
}

/** Anything at all: every property, call and construction gives another. */
function inert(): unknown {
  const target = () => {};
  const self: unknown = new Proxy(target, {
    get: (_, key) => (key === Symbol.toPrimitive ? () => "" : self),
    apply: () => self,
    construct: () => self as object,
  });
  return self;
}

// Some stories draw on the page while their module loads, a picture on a
// canvas or a custom element; Node has no page, and a DOM in Node has no
// canvas. What they draw does not matter here, only their args do.
beforeAll(() => {
  const missing: Record<string, unknown> = {
    document: inert(),
    HTMLElement: class {},
    customElements: { get: () => undefined, define: () => {} },
  };
  for (const [name, value] of Object.entries(missing)) {
    if (!(name in globalThis)) vi.stubGlobal(name, value);
  }
});
afterAll(() => {
  vi.unstubAllGlobals();
});

describe.each(Object.keys(modules))("the controls of %s", (path) => {
  test("offer every arg's values as a choice unless it is free text", async () => {
    const load = modules[path];
    if (!load) throw new Error(`no module ${path}`);
    const { default: meta, ...exports } = await load();
    const problems = Object.entries(exports)
      .filter((entry): entry is [string, StoryLike] => typeof entry[1] === "object")
      .flatMap(([name, story]) => {
        const args = { ...meta.args, ...story.args };
        const argTypes = { ...meta.argTypes, ...story.argTypes };
        return Object.entries(args).flatMap(([key, value]) => {
          const found = problem(key, value, argTypes[key]);
          return found ? [`${name}: ${found}`] : [];
        });
      });

    expect(problems).toEqual([]);
  });
});
