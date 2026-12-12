import { ChatController, fromV1, lastTurn, textOf } from "@adroit-app/chat-core";
import { describe, expect, test } from "vitest";
import { V1_SCENARIOS } from "./scenarios.ts";
import { FakeV1Agent } from "./v1.ts";

const settle = async () => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
};

function setup(extensions: boolean) {
  const agent = new FakeV1Agent({ pace: "instant", extensions });
  const chat = new ChatController(fromV1(agent));
  agent.driver = { send: (text) => chat.send(text), scrollUp: () => {} };
  return { agent, chat };
}

describe("the fake v1 agent", () => {
  test("answers a prompt with a turn the Chat sees start and end", async () => {
    const { chat } = setup(false);

    chat.send("hello");
    await settle();

    expect(chat.state.activity).toBe("idle");
    expect(chat.state.entries.map((e) => e.kind)).toEqual(["user", "turn", "agent"]);
  });

  test("with extensions, holds prompts sent during a turn until it ends", async () => {
    const { agent, chat } = setup(true);

    await agent.play(V1_SCENARIOS[0]?.steps ?? []);
    await settle();

    expect(chat.state.activity).toBe("running");
    expect(chat.state.pending.map((p) => textOf(p.prompt))).toEqual([
      "Also update the README badges when you're done.",
      "Then write a short summary of what changed.",
    ]);
  });

  test("with extensions, a held prompt can be removed", async () => {
    const { agent, chat } = setup(true);
    await agent.play(V1_SCENARIOS[0]?.steps ?? []);
    await settle();

    chat.withdraw(chat.state.pending[0]?.id ?? "");
    await settle();

    expect(chat.state.pending).toHaveLength(1);
  });

  test("with extensions, lists the prompts sent during a turn as going next", async () => {
    const { agent, chat } = setup(true);

    await agent.play(V1_SCENARIOS[0]?.steps ?? []);
    await settle();

    expect(chat.abilities.delivery).toEqual({ now: "now", next: "next", recall: true });
    expect(chat.state.pending.map((p) => p.delivery)).toEqual(["next", "next"]);
  });

  test("with extensions, a queued prompt can be held until the turn ends, behind the others", async () => {
    const { agent, chat } = setup(true);
    await agent.play(V1_SCENARIOS[0]?.steps ?? []);
    await settle();

    await chat.deliver(chat.state.pending[0]?.id ?? "", "later");
    await settle();

    expect(chat.state.pending.map((p) => p.delivery)).toEqual(["later", "next"]);
  });

  test("with extensions, an agent that cannot give back what it was given keeps it", async () => {
    const agent = new FakeV1Agent({
      pace: "instant",
      extensions: true,
      delivery: { now: "next", next: "next", recall: false },
    });
    const chat = new ChatController(fromV1(agent));
    agent.driver = { send: (text) => chat.send(text), scrollUp: () => {} };
    await agent.play(V1_SCENARIOS[0]?.steps ?? []);
    await settle();
    const id = chat.state.pending[0]?.id ?? "";

    await chat.deliver(id, "later");
    const withdrawn = await chat.withdraw(id);

    expect(chat.state.pending[0]?.delivery).toBe("next");
    expect(withdrawn).toBe(false);
  });

  test("with extensions, a queued prompt sent now ends the turn and runs next", async () => {
    const { agent, chat } = setup(true);
    await agent.play(V1_SCENARIOS[0]?.steps ?? []);
    await settle();

    await chat.deliver(chat.state.pending[1]?.id ?? "", "now");
    await settle();

    const turns = chat.state.entries.filter((e) => e.kind === "turn");
    expect(turns[0]).toMatchObject({ outcome: "ended" });
    const users = chat.state.entries.filter((e) => e.kind === "user");
    expect(users.map((u) => u.kind === "user" && textOf(u.content))).toEqual([
      "Upgrade every dependency and fix what breaks.",
      "Then write a short summary of what changed.",
      "Also update the README badges when you're done.",
    ]);
  });

  test("without extensions, the Chat holds the prompts itself", async () => {
    const { agent, chat } = setup(false);

    await agent.play(V1_SCENARIOS[1]?.steps ?? []);
    await settle();

    expect(chat.state.pending).toHaveLength(2);
  });

  test("tells a thought it only counted by its tokens", async () => {
    const { agent, chat } = setup(true);

    await agent.play(V1_SCENARIOS[2]?.steps ?? []);
    await settle();

    expect(chat.state.entries.find((e) => e.kind === "thought")).toMatchObject({
      thinkingTokens: 2310,
    });
  });

  test("refuses the prompt of a turn that ends in error, as a v1 agent does", async () => {
    const { agent, chat } = setup(false);
    const error = { code: -32603, message: "Internal error", data: "the model is overloaded" };

    await agent.play([
      { type: "send", text: "hello" },
      { type: "start" },
      { type: "stop", reason: "error", error },
    ]);
    await settle();

    expect(lastTurn(chat.state)?.error).toEqual({ summary: "the model is overloaded", ...error });
  });
});
