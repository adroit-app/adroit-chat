import { describe, expect, test } from "vitest";
import {
  breakdownCells,
  breakdownParts,
  CONTEXT_COMMAND,
  isContextCommand,
  partShare,
} from "./breakdown.ts";
import type { ContextBreakdown, ContextPart } from "./connection.ts";
import { ChatController } from "./controller.ts";

const part = (name: string, tokens: number, kind: ContextPart["kind"] = "used"): ContextPart => ({
  name,
  tokens,
  kind,
});

const of = (size: number, ...parts: ContextPart[]): ContextBreakdown => ({
  used: parts.filter((p) => p.kind === "used").reduce((n, p) => n + p.tokens, 0),
  size,
  parts,
});

/** How many cells each part is given, by name; `null` is room no part names. */
const counts = (breakdown: ContextBreakdown, cells: number) => {
  const found = new Map<string | null, number>();
  for (const cell of breakdownCells(breakdown, cells)) {
    const name = cell?.name ?? null;
    found.set(name, (found.get(name) ?? 0) + 1);
  }
  return Object.fromEntries(found);
};

describe("the cells of a context window", () => {
  test("go to each part by its share, the used parts first and the reserve last", () => {
    const breakdown = of(
      1000,
      part("Kept", 200, "reserved"),
      part("System", 100),
      part("Messages", 300),
    );
    expect(breakdownCells(breakdown, 10).map((c) => c?.name ?? null)).toEqual([
      "System",
      "Messages",
      "Messages",
      "Messages",
      null,
      null,
      null,
      null,
      "Kept",
      "Kept",
    ]);
  });

  test("show a part too small for one, so that nothing used goes unseen", () => {
    expect(counts(of(1_000_000, part("Skills", 12), part("Messages", 500_000)), 100)).toEqual({
      Skills: 1,
      Messages: 50,
      null: 49,
    });
  });

  test("are none for a part that uses nothing, and none for one not loaded", () => {
    const breakdown = of(100, part("Agents", 0), part("Tools", 50), part("Later", 30, "deferred"));
    expect(counts(breakdown, 10)).toEqual({ Tools: 5, null: 5 });
  });

  test("leave the room the agent calls free unnamed", () => {
    expect(counts(of(100, part("Tools", 40), part("Free space", 60, "free")), 10)).toEqual({
      Tools: 4,
      null: 6,
    });
  });

  test("are always as many as asked for, also when the parts round up or overrun the window", () => {
    const thirds = of(99, part("a", 33), part("b", 33), part("c", 33));
    const over = of(100, part("a", 90), part("b", 60), part("Kept", 30, "reserved"));
    const crowded = of(
      1_000_000,
      ...["a", "b", "c", "d"].map((n) => part(n, 1)),
      part("z", 999_996),
    );
    for (const breakdown of [thirds, over, crowded]) {
      expect(breakdownCells(breakdown, 10)).toHaveLength(10);
    }
    expect(counts(crowded, 10)).toEqual({ a: 1, b: 1, c: 1, d: 1, z: 6 });
  });

  test("are empty when neither the window nor its parts have a size", () => {
    expect(breakdownCells(of(0), 10)).toEqual([]);
  });
});

describe("the parts of a context window", () => {
  test("are told apart by what they are, those using nothing left out", () => {
    const parts = breakdownParts(
      of(
        100,
        part("System", 10),
        part("Agents", 0),
        part("Messages", 20),
        part("Kept", 15, "reserved"),
        part("Free space", 55, "free"),
        part("Tools", 40, "deferred"),
      ),
    );
    expect(parts.used.map((p) => p.name)).toEqual(["System", "Messages"]);
    expect(parts.reserved.map((p) => p.name)).toEqual(["Kept"]);
    expect(parts.deferred.map((p) => p.name)).toEqual(["Tools"]);
    expect(parts.free).toBe(55);
  });

  test("leave free what nothing uses or keeps, when the agent does not say", () => {
    expect(breakdownParts(of(100, part("a", 30), part("Kept", 20, "reserved"))).free).toBe(50);
    expect(breakdownParts(of(100, part("a", 130))).free).toBe(0);
  });
});

describe("a part's share of the window", () => {
  test("is a whole percentage, and never none for a part that uses some", () => {
    expect(partShare(48_000, 200_000)).toBe("24%");
    expect(partShare(400, 200_000)).toBe("<1%");
    expect(partShare(0, 200_000)).toBe("0%");
    expect(partShare(10, 0)).toBe("");
  });
});

describe("the context command", () => {
  test("is the command alone, whatever space is around it", () => {
    expect(isContextCommand(` /${CONTEXT_COMMAND.name}\n`)).toBe(true);
    expect(isContextCommand("/context all")).toBe(false);
    expect(isContextCommand("/contexts")).toBe(false);
    expect(isContextCommand("see /context")).toBe(false);
  });
});

describe("reading the context window", () => {
  const TOLD = of(100, part("Tools", 40));

  /** A controller whose connection answers each reading as the test says. */
  function readable() {
    const asked: Array<{
      resolve: (breakdown: ContextBreakdown) => void;
      reject: (error: unknown) => void;
    }> = [];
    const chat = new ChatController({
      sessionId: "s1",
      prompt: () => new Promise(() => {}),
      cancel: async () => {},
      connect: () => () => {},
      readContext: () =>
        new Promise<ContextBreakdown>((resolve, reject) => asked.push({ resolve, reject })),
    });
    return { asked, chat };
  }

  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

  test("asks the agent and keeps what it tells", async () => {
    const { asked, chat } = readable();
    expect(chat.canReadContext).toBe(true);
    expect(chat.state.breakdown).toBeNull();

    chat.readContext();
    expect(chat.state.breakdown).toEqual({ reading: true, told: null, error: null });
    asked[0]?.resolve(TOLD);
    await settle();

    expect(chat.state.breakdown).toEqual({ reading: false, told: TOLD, error: null });
  });

  test("asks one at a time, and shows the last answer while the next is read", async () => {
    const { asked, chat } = readable();
    chat.readContext();
    chat.readContext();
    expect(asked).toHaveLength(1);
    asked[0]?.resolve(TOLD);
    await settle();

    chat.readContext();

    expect(asked).toHaveLength(2);
    expect(chat.state.breakdown).toEqual({ reading: true, told: TOLD, error: null });
  });

  test("says why it failed, and lets go of that when asked again", async () => {
    const { asked, chat } = readable();
    chat.readContext();
    asked[0]?.reject({ code: -32603, message: "Claude Code has stopped" });
    await settle();
    expect(chat.state.breakdown).toMatchObject({
      reading: false,
      error: { summary: "Claude Code has stopped" },
    });

    chat.readContext();

    expect(chat.state.breakdown).toEqual({ reading: true, told: null, error: null });
  });

  test("asks nothing of a connection that cannot tell", () => {
    const chat = new ChatController({
      sessionId: "s1",
      prompt: () => new Promise(() => {}),
      cancel: async () => {},
      connect: () => () => {},
    });
    expect(chat.canReadContext).toBe(false);
    chat.readContext();
    expect(chat.state.breakdown).toBeNull();
  });
});
