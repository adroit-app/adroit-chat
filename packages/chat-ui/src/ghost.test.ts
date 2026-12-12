import type { Submission } from "@adroit-app/chat-core";
import { chatError } from "@adroit-app/chat-core";
import { describe, expect, test } from "vitest";
import { clockTime, ghostOf, reattached } from "./ghost.ts";

const queued: Submission = {
  id: "p1",
  prompt: [{ type: "text", text: "fix it" }],
  idempotencyKey: "k1",
  at: new Date(2026, 11, 1, 15, 21).getTime(),
  delivery: null,
  asking: false,
  error: null,
  sending: false,
};
const everything = { withdraw: true, delivery: true };

describe("a queued prompt's ghost", () => {
  test("reads as queued, with the time it was written", () => {
    expect(ghostOf(queued, everything)).toMatchObject({ state: "queued", time: "15:21" });
  });

  test("offers sending now, holding until the turn ends and taking it back, where the agent side can", () => {
    expect(ghostOf(queued, everything).buttons).toEqual([
      { action: "now", disabled: false },
      { action: "later", disabled: false },
      { action: "back", disabled: false },
    ]);
  });

  test("without per-prompt delivery, offers only taking it back", () => {
    expect(ghostOf(queued, { withdraw: true }).buttons).toEqual([
      { action: "back", disabled: false },
    ]);
  });

  test("a prompt the agent side cannot give back offers no way to take it back", () => {
    expect(ghostOf(queued, { delivery: true }).buttons.map((b) => b.action)).toEqual([
      "now",
      "later",
    ]);
    expect(ghostOf(queued, {}).buttons).toEqual([]);
  });

  test("the steer the agent side offers is not taken for sending now", () => {
    expect(ghostOf(queued, { steer: true, withdraw: true }).buttons.map((b) => b.action)).toEqual([
      "back",
    ]);
  });

  test("a press waiting on the agent side turns every button off, so nothing goes twice", () => {
    const pressed = ghostOf({ ...queued, asking: true }, everything);

    expect(pressed.buttons.every((b) => b.disabled)).toBe(true);
  });

  test("sent now, reads as sending, every button off", () => {
    const sending = ghostOf({ ...queued, delivery: "now" }, everything);

    expect(sending.state).toBe("sending");
    expect(sending.buttons.every((b) => b.disabled)).toBe(true);
  });

  test("held until the turn ends, reads so, and only holding is off", () => {
    const later = ghostOf({ ...queued, delivery: "later" }, everything);

    expect(later.state).toBe("later");
    expect(later.buttons).toEqual([
      { action: "now", disabled: false },
      { action: "later", disabled: true },
      { action: "back", disabled: false },
    ]);
  });

  test("one the agent did not take in says so, to send again or take back, whatever the agent side offers", () => {
    const failed = ghostOf({ ...queued, error: chatError("boom") }, {});

    expect(failed.state).toBe("failed");
    expect(failed.buttons).toEqual([
      { action: "retry", disabled: false },
      { action: "back", disabled: false },
    ]);
  });
});

describe("clockTime", () => {
  test("is the hour and minute, on a 24-hour clock", () => {
    expect(clockTime(new Date(2026, 11, 1, 9, 5).getTime())).toBe("09:05");
    expect(clockTime(new Date(2026, 11, 1, 23, 59).getTime())).toBe("23:59");
  });
});

describe("reattached", () => {
  test("gives a prompt's images back to the composer, each sized from its bytes", () => {
    const [image] = reattached([{ mimeType: "image/png", data: "AAAA" }]);

    expect(image).toMatchObject({ name: "image", mimeType: "image/png", data: "AAAA", size: 3 });
    expect(image?.id).toBeTruthy();
  });

  test("leaves the padding out of the size", () => {
    expect(reattached([{ mimeType: "image/png", data: "AA==" }])[0]?.size).toBe(1);
  });
});
