import { backgroundLines, ChatController, isWorking, queued } from "@adroit-app/chat-core";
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
      ...(scenario.turnFirst ? { turnFirst: true } : {}),
    });
    const chat = new ChatController(agent);
    agent.driver = { send: (text) => chat.send(text), scrollUp: () => {} };

    await agent.play(scenario.steps);

    expect(chat.state.entries.length > 0).toBe(scenario.steps.length > 0);
  });
});

describe("the background scenarios", () => {
  async function played(id: string) {
    const scenario = all.find((s) => s.id === id);
    if (!scenario) throw new Error(`no scenario ${id}`);
    const agent = new FakeAgent({
      pace: "instant",
      ...(scenario.delivery ? { delivery: scenario.delivery } : {}),
    });
    const chat = new ChatController(agent);
    agent.driver = { send: (text) => chat.send(text), scrollUp: () => {} };
    await agent.play(scenario.steps);
    return chat.state;
  }
  const NOW = Date.UTC(2026, 11, 1, 9, 0, 0);

  test("leave two subagents and a shell running after the turn, as acp-adapter lists them", async () => {
    const state = await played("background");

    expect(isWorking(state)).toBe(false);
    expect(backgroundLines(state, NOW).map((l) => [l.type, l.name, l.state])).toEqual([
      ["subagent", "Rust", "running"],
      ["subagent", "chat-ui", "running"],
      ["terminal", "just ci-vm", "running"],
    ]);
    expect(backgroundLines(state, NOW)[2]?.doing).toBe("visual › 214 passed, 3 running");
  });

  test("list tasks with what they last reported, and why work is unreported", async () => {
    const state = await played("background-other");

    expect(
      backgroundLines(state, NOW).map((l) => [l.kind ?? l.type, l.name, l.elapsed, l.reason]),
    ).toEqual([
      ["_acp-adapter/task", "Watch the docs deploy", 95_000, undefined],
      ["_acp-adapter/task", "Index the docs", expect.any(Number), undefined],
      ["_acp-adapter/unreported-work", null, expect.any(Number), "native_running"],
      ["subagent", null, expect.any(Number), undefined],
    ]);
    expect(backgroundLines(state, NOW)[0]?.progress).toEqual({
      summary: "Build 3 of 5 steps done",
      lastTool: "Bash",
      usage: { totalTokens: 10_587, toolUses: 4, durationMs: 92_000 },
    });
  });

  test("finish one of them, leaving its line a check", async () => {
    const state = await played("background-finished");

    expect(state.background).toHaveLength(2);
    expect(backgroundLines(state, Date.now()).map((l) => [l.name, l.state])).toEqual([
      ["Rust", "running"],
      ["just ci-vm", "running"],
      ["chat-ui", "done"],
    ]);
  });

  test("run four in the background while the agent works with prompts queued", async () => {
    const state = await played("background-queue");

    expect(isWorking(state)).toBe(true);
    expect(state.background).toHaveLength(4);
    expect(queued(state)).toHaveLength(2);
  });

  test("run fifty at once", async () => {
    const state = await played("background-many");

    expect(backgroundLines(state, NOW)).toHaveLength(50);
  });
});

describe("the suggestion scenario", () => {
  test("ends idle with the prompt the agent suggests next", async () => {
    const scenario = all.find((s) => s.id === "suggestion");
    if (!scenario) throw new Error("no suggestion scenario");
    const agent = new FakeAgent({ pace: "instant" });
    const chat = new ChatController(agent);

    await agent.play(scenario.steps);

    expect(isWorking(chat.state)).toBe(false);
    expect(chat.state.suggestion).toEqual([
      { type: "text", text: "Set SameSite=Lax on the cookie and add a test" },
    ]);
  });
});
