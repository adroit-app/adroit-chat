import { describe, expect, test } from "vitest";
import { ANIMATED_PROPERTIES, registerAnimatedProperties } from "./properties.ts";

/** A `CSS.registerProperty` that remembers what it took and, like the browser's, refuses a second. */
function registry() {
  const taken: PropertyDefinition[] = [];
  return {
    taken,
    registerProperty(definition: PropertyDefinition) {
      if (taken.some((t) => t.name === definition.name)) {
        throw new DOMException(`${definition.name} is registered`, "InvalidModificationError");
      }
      taken.push(definition);
    },
  };
}

describe("registerAnimatedProperties", () => {
  test("registers how far a long draft fades out, so it can be animated", () => {
    const css = registry();

    registerAnimatedProperties(css);

    expect(css.taken).toContainEqual({
      name: "--fade-top",
      syntax: "<length>",
      inherits: false,
      initialValue: "0px",
    });
  });

  test("registers every animated property once, however often it is called", () => {
    const css = registry();

    registerAnimatedProperties(css);
    registerAnimatedProperties(css);

    expect(css.taken.map((t) => t.name)).toEqual(ANIMATED_PROPERTIES.map((p) => p.name));
  });

  test("leaves a property another page script registered first as it is", () => {
    const css = registry();
    css.registerProperty({ name: "--fade-top", syntax: "*", inherits: true });

    expect(() => registerAnimatedProperties(css)).not.toThrow();
    expect(css.taken.find((t) => t.name === "--fade-top")?.syntax).toBe("*");
  });

  test("does nothing where the page has no registerProperty", () => {
    expect(() => registerAnimatedProperties(undefined)).not.toThrow();
  });
});
