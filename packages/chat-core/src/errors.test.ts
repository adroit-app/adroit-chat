import { describe, expect, test } from "vitest";
import { chatError, errorDetails } from "./errors.ts";

describe("an error the Chat keeps", () => {
  test("keeps the code, the message and the data as JSON-RPC wrote them", () => {
    const data = { method: "session/prompt", attempts: [1, 2] };
    expect(chatError({ code: -32603, message: "Internal error", data })).toEqual({
      summary: "Internal error",
      code: -32603,
      message: "Internal error",
      data,
    });
  });

  test("is summed up by the reason its data gives as text", () => {
    expect(
      chatError({ code: -32603, message: "Internal error", data: "the model is overloaded" })
        .summary,
    ).toBe("the model is overloaded");
  });

  test.each(["message", "reason", "error", "details"])(
    "is summed up by the reason its data gives under %s",
    (field) => {
      expect(
        chatError({ code: -32603, message: "Internal error", data: { [field]: "rate limited" } })
          .summary,
      ).toBe("rate limited");
    },
  );

  test("is summed up by the message of an error its data holds", () => {
    expect(
      chatError({ code: -32603, message: "Internal error", data: { error: { message: "boom" } } })
        .summary,
    ).toBe("boom");
  });

  test("is summed up by its message when its data says no reason", () => {
    for (const data of [{ method: "session/prompt" }, "", "  ", 42, null, undefined]) {
      expect(chatError({ code: -32603, message: "Internal error", data }).summary).toBe(
        "Internal error",
      );
    }
  });

  test("has no data when it carried none", () => {
    expect(chatError({ code: -32602, message: "Invalid params" }).data).toBeNull();
  });

  test("taken from a thrown Error has its message and no code", () => {
    expect(chatError(new Error("the window is gone"))).toEqual({
      summary: "the window is gone",
      code: null,
      message: "the window is gone",
      data: null,
    });
  });

  test("taken from anything else says it as text", () => {
    expect(chatError("refused")).toEqual({
      summary: "refused",
      code: null,
      message: "refused",
      data: null,
    });
  });

  test("with no message says what it falls back to", () => {
    expect(chatError(undefined, "The turn failed").summary).toBe("The turn failed");
    expect(chatError({ code: -32603 }, "The turn failed")).toEqual({
      summary: "The turn failed",
      code: -32603,
      message: "The turn failed",
      data: null,
    });
  });
});

describe("an error's details", () => {
  test("are its code, message and data as indented JSON, to read and copy whole", () => {
    const error = chatError({
      code: -32603,
      message: "Internal error",
      data: { method: "session/prompt", reason: "dropped" },
    });
    expect(errorDetails(error)).toBe(
      [
        "{",
        '  "code": -32603,',
        '  "message": "Internal error",',
        '  "data": {',
        '    "method": "session/prompt",',
        '    "reason": "dropped"',
        "  }",
        "}",
      ].join("\n"),
    );
  });

  test("leave out what the error did not carry", () => {
    expect(errorDetails(chatError(new Error("gone")))).toBe('{\n  "message": "gone"\n}');
  });

  test("say data that is not JSON as text rather than fail", () => {
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    expect(errorDetails(chatError({ code: 1, message: "m", data: cyclic }))).toContain(
      '"data": "[object Object]"',
    );
  });
});
