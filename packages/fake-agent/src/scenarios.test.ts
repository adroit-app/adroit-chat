import { ChatController } from "@adroit-app/chat-core";
import { describe, expect, test } from "vitest";
import { FakeAgent } from "./agent.ts";
import { MARKDOWN_SAMPLE, SCENARIOS, TOOL_SAMPLE } from "./scenarios.ts";

const all = [...SCENARIOS, MARKDOWN_SAMPLE, TOOL_SAMPLE];

test("every scenario has an id of its own", () => {
  expect(new Set(all.map((s) => s.id)).size).toBe(all.length);
});

describe.each(all)("the $id scenario", (scenario) => {
  test("plays to its end at once", async () => {
    const agent = new FakeAgent({
      pace: "instant",
      whileWorking: scenario.whileWorking ?? "hold",
      ...(scenario.takeIn !== undefined ? { takeIn: scenario.takeIn } : {}),
    });
    const chat = new ChatController(agent);
    agent.driver = { send: (text) => chat.send(text), scrollUp: () => {} };

    await agent.play(scenario.steps);

    expect(chat.state.entries.length > 0).toBe(scenario.steps.length > 0);
  });
});
