import { describe, expect, test } from "vitest";
import { deliveryOf, placeholderOf } from "./composer.ts";

describe("the composer's placeholder", () => {
  test("names the completions there are", () => {
    expect(placeholderOf(false, ["/"])).toBe("Ask anything, / for commands");
    expect(placeholderOf(false, ["/", "@"])).toBe("Ask anything, / for commands, @ for files");
  });

  test("says a prompt written while the agent works waits for it", () => {
    expect(placeholderOf(true, ["/"])).toBe("Write on; the agent takes it in when it can");
  });
});

describe("the delivery the send key sends with", () => {
  test("is the one chosen while the agent works and can steer", () => {
    expect(deliveryOf("steer", { working: true, canSteer: true })).toBe("steer");
    expect(deliveryOf("after", { working: true, canSteer: true })).toBe("after");
  });

  test("is after this turn when there is no turn to steer", () => {
    expect(deliveryOf("steer", { working: false, canSteer: false })).toBe("after");
    expect(deliveryOf("steer", { working: true, canSteer: false })).toBe("after");
  });
});
