import { describe, expect, test } from "vitest";
import { numberInput } from "./form.ts";

describe("a form's number field", () => {
  test("takes any number, fractions included", () => {
    expect(numberInput({ type: "number" })).toEqual({ step: "any" });
  });

  test("takes whole numbers only when the schema asks for an integer", () => {
    expect(numberInput({ type: "integer" })).toEqual({ step: "1" });
  });

  test("keeps to the schema's bounds", () => {
    expect(numberInput({ type: "integer", minimum: 1, maximum: 10 })).toEqual({
      step: "1",
      min: "1",
      max: "10",
    });
    expect(numberInput({ type: "number", minimum: 0.5 })).toEqual({ step: "any", min: "0.5" });
    expect(numberInput({ type: "number", maximum: -2.5 })).toEqual({ step: "any", max: "-2.5" });
  });

  test("an integer's fractional bounds keep to the whole numbers within them", () => {
    expect(numberInput({ type: "integer", minimum: 0.5, maximum: 9.5 })).toEqual({
      step: "1",
      min: "1",
      max: "9",
    });
    expect(numberInput({ type: "integer", minimum: -1.5, maximum: -0.5 })).toEqual({
      step: "1",
      min: "-1",
      max: "-1",
    });
  });

  test("a bound that is not a number is left out", () => {
    expect(numberInput({ type: "number", minimum: "1", maximum: null })).toEqual({ step: "any" });
  });
});
