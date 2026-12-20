import type { ContentBlock, SessionConfigOption } from "@adroit-app/chat-core";
import { ChatController } from "@adroit-app/chat-core";
import { describe, expect, test } from "vitest";
import { draftConnection } from "./draft-connection.ts";

const prompt: ContentBlock[] = [
  { type: "text", text: "look at this" },
  { type: "image", data: "aGk=", mimeType: "image/png" },
];

const model = (currentValue: string, values = ["large", "small"]): SessionConfigOption => ({
  configId: "model",
  name: "Model",
  category: "model",
  type: "select",
  currentValue,
  options: values.map((value) => ({ value, name: value })),
});

const fast = (currentValue: boolean): SessionConfigOption => ({
  configId: "fast",
  name: "Fast",
  type: "boolean",
  currentValue,
});

const idle = () => draftConnection(async () => {});

describe("the first prompt", () => {
  test("starts the session as it was sent, images and all", async () => {
    const started: ContentBlock[][] = [];
    const connection = draftConnection(async (sent) => {
      started.push(sent);
    });
    await connection.prompt({ prompt, idempotencyKey: "k" });
    expect(started).toEqual([prompt]);
    expect(connection.promptCapabilities?.image).toBe(true);
  });

  test("is refused with why the session did not start, whole, and starts it when sent again", async () => {
    const why = { code: -32602, message: "Invalid params", data: "/gone is no folder" };
    let starts = 0;
    const connection = draftConnection(async () => {
      starts += 1;
      if (starts === 1) throw why;
    });
    await expect(connection.prompt({ prompt, idempotencyKey: "k" })).rejects.toBe(why);
    await connection.prompt({ prompt, idempotencyKey: "k" });
    expect(starts).toBe(2);
  });

  test("starts one session however many are sent", async () => {
    let starts = 0;
    let finish = () => {};
    const connection = draftConnection(() => {
      starts += 1;
      return new Promise((resolve) => {
        finish = resolve;
      });
    });
    const first = connection.prompt({ prompt, idempotencyKey: "k1" });
    await expect(connection.prompt({ prompt, idempotencyKey: "k2" })).rejects.toThrow("already");
    finish();
    await first;
    await expect(connection.prompt({ prompt, idempotencyKey: "k3" })).rejects.toThrow("already");
    expect(starts).toBe(1);
  });
});

describe("the settings a session would start with", () => {
  test("are offered in the Chat whenever they are read", () => {
    const connection = idle();
    const controller = new ChatController(connection);
    connection.offer([model("large")]);
    expect(controller.state.configOptions).toEqual([model("large")]);
    // The Chat connects anew when it is moved in the page.
    controller.dispose();
    expect(new ChatController(connection).state.configOptions).toEqual([model("large")]);
  });

  test("hold what is picked until others are offered", async () => {
    const connection = idle();
    const controller = new ChatController(connection);
    connection.offer([model("large"), fast(false)]);
    expect(connection.picked()).toEqual({});
    controller.setConfigOption("model", "small");
    await expect.poll(() => controller.state.configOptions).toEqual([model("small"), fast(false)]);
    await connection.setConfigOption?.("fast", true);
    expect(connection.picked()).toEqual({ model: "small", fast: "true" });
    connection.offer([model("large")]);
    expect(controller.state.configOptions).toEqual([model("large")]);
    expect(connection.picked()).toEqual({});
  });

  test("start the session as they are shown, picked or not", async () => {
    const connection = idle();
    expect(connection.shown()).toEqual({});
    connection.offer([model("large"), fast(false)]);
    expect(connection.shown()).toEqual({ model: "large", fast: "false" });
    await connection.setConfigOption?.("model", "small");
    connection.refresh([model("large"), fast(true)]);
    expect(connection.shown()).toEqual({ model: "small", fast: "true" });
  });

  test("keep what is picked when they are read anew, whatever the agent then starts with", async () => {
    const connection = idle();
    connection.offer([model("large")]);
    await connection.setConfigOption?.("model", "small");
    connection.refresh([model("large")]);
    expect(connection.lost()).toEqual([]);
    expect(connection.configOptions).toEqual([model("small")]);
    expect(connection.picked()).toEqual({ model: "small" });
    connection.refresh([model("small")]);
    expect(connection.picked()).toEqual({ model: "small" });
  });

  test("keep a value picked back by hand when the agent's own has changed since", async () => {
    const connection = idle();
    connection.offer([model("large")]);
    await connection.setConfigOption?.("model", "small");
    await connection.setConfigOption?.("model", "large");
    connection.refresh([model("small")]);
    expect(connection.picked()).toEqual({ model: "large" });
  });

  test("name a pick they no longer offer once read anew, until it is picked again or let go", async () => {
    const told: unknown[] = [];
    const connection = draftConnection(
      async () => {},
      (option) => told.push(option.currentValue),
    );
    const lose = async () => {
      connection.offer([model("large"), fast(false)]);
      await connection.setConfigOption?.("model", "small");
      connection.refresh([model("large", ["large", "tiny"]), fast(false)]);
    };
    await lose();
    expect(connection.lost()).toEqual(["Model"]);
    expect(connection.configOptions).toEqual([model("large", ["large", "tiny"]), fast(false)]);
    expect(connection.picked()).toEqual({});
    await connection.setConfigOption?.("fast", true);
    expect(connection.lost()).toEqual(["Model"]);
    await connection.setConfigOption?.("model", "tiny");
    expect(connection.lost()).toEqual([]);
    expect(told).toEqual(["small", true, "tiny"]);
    await lose();
    connection.letGo();
    expect(connection.lost()).toEqual([]);
    await lose();
    connection.offer([model("large")]);
    expect(connection.lost()).toEqual([]);
  });

  test("refuse a value not offered, and any change once the session is starting", async () => {
    const connection = draftConnection(() => new Promise(() => {}));
    connection.offer([model("large")]);
    await expect(connection.setConfigOption?.("model", "gone")).rejects.toThrow("does not offer");
    void connection.prompt({ prompt, idempotencyKey: "k" });
    await expect(connection.setConfigOption?.("model", "small")).rejects.toThrow("starting");
    expect(connection.picked()).toEqual({});
  });
});
