import type { PeerMessage } from "@adroit-app/chat-core";
import { describe, expect, test } from "vitest";
import { peerLine, peerMark } from "./peer-row.ts";

const message = (over: Partial<PeerMessage> = {}): PeerMessage => ({
  direction: "in",
  peer: { id: "01a2", code: "k2m4", name: "Check the diff" },
  text: "\n42 files read.\n\nOne breaks compatibility.",
  ...over,
});

describe("the mark of a message's row", () => {
  test.each([
    ["one that asks waits on the user", "asks", null, "helpCircle", "waits"],
    ["a session gone quiet waits on the user", "quiet", null, "clock", "waits"],
    ["one that failed is failed", "failed", null, "x", "failed"],
    ["one queued is not there yet", "queued", null, "clock", "queued"],
    ["any other is done", undefined, null, "check", "done"],
    ["one sent is done once its call is", undefined, "completed", "check", "done"],
    ["one sent may ask", "asks", "completed", "helpCircle", "waits"],
    ["one being sent runs, whatever it says", "queued", "in_progress", "loader", "running"],
    ["one whose call failed is failed", undefined, "failed", "x", "failed"],
    ["one whose call was cancelled is so", "asks", "cancelled", "ban", "cancelled"],
  ] as const)("%s", (_, state, status, icon, tone) => {
    expect(peerMark(message(state ? { state } : {}), status)).toEqual({ icon, tone });
  });
});

describe("the line of a message's row", () => {
  test("says who, what kind and the first line of the text", () => {
    expect(peerLine(message({ label: "Finished" }))).toEqual({
      code: "#k2m4",
      name: "Check the diff",
      label: "Finished",
      text: "42 files read.",
      spoken: "From #k2m4 Check the diff: Finished · 42 files read.",
    });
  });

  test("leaves out what is not told", () => {
    const peer = { id: "01a2", code: "k2m4", name: null };
    expect(peerLine(message({ direction: "out", peer })).spoken).toBe("To #k2m4: 42 files read.");
    expect(peerLine(message({ peer, text: "", label: "Finished" })).spoken).toBe(
      "From #k2m4: Finished",
    );
    expect(peerLine(message({ peer, text: "" })).spoken).toBe("From #k2m4");
  });
});
