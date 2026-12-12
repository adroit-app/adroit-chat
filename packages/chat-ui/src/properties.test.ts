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
  test("registers the turning angle of the working glow, so it can be animated", () => {
    const css = registry();

    registerAnimatedProperties(css);

    expect(css.taken).toContainEqual({
      name: "--orbit",
      syntax: "<angle>",
      inherits: false,
      initialValue: "0deg",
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
    css.registerProperty({ name: "--orbit", syntax: "*", inherits: true });

    expect(() => registerAnimatedProperties(css)).not.toThrow();
    expect(css.taken.find((t) => t.name === "--orbit")?.syntax).toBe("*");
  });

  test("does nothing where the page has no registerProperty", () => {
    expect(() => registerAnimatedProperties(undefined)).not.toThrow();
  });
});
