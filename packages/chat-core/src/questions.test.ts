import { describe, expect, test } from "vitest";
import { askedQuestions, questionsLine } from "./questions.ts";
import type { AskEntry, ToolEntry } from "./state.ts";

const QUESTIONS = [
  {
    question: "Which UI tech should adroit-chat use?",
    header: "UI tech",
    options: [{ label: "Tauri + TS", description: "A webview" }, { label: "Dioxus" }],
    multiSelect: false,
  },
  {
    question: "Which platforms first?",
    header: "Platforms",
    options: [{ label: "macOS" }, { label: "Linux" }, { label: "Windows" }],
    multiSelect: true,
  },
];

function ask(over: Partial<ToolEntry> = {}, questions = QUESTIONS): ToolEntry {
  return {
    kind: "tool",
    id: "t1",
    title: QUESTIONS[0]?.question ?? "",
    name: "AskUserQuestion",
    toolKind: "think",
    status: "in_progress",
    content: [],
    locations: [],
    rawInput: { questions },
    rawOutput: undefined,
    ...over,
  };
}

function form(response: Record<string, unknown> | null): AskEntry {
  return {
    kind: "ask",
    id: "a1",
    ask: { type: "elicitation", request: { toolCallId: "t1" } as never },
    answer: response ? { type: "elicitation", response: response as never } : null,
  };
}

describe("askedQuestions", () => {
  test("a call that asks no questions is none", () => {
    expect(askedQuestions(ask({ rawInput: { command: "ls" } }), null)).toBeNull();
  });

  test("the answers come from the call's raw output when it has them", () => {
    const asked = askedQuestions(
      ask({
        status: "completed",
        rawOutput: {
          answers: [
            { question: "Which UI tech should adroit-chat use?", chosen: ["Tauri + TS"] },
            { question: "Which platforms first?", chosen: ["macOS", "Linux"], text: "Linux soon" },
          ],
        },
      }),
      null,
    );
    expect(asked?.status).toBe("answered");
    expect(asked?.questions.map((q) => q.chosen)).toEqual([["Tauri + TS"], ["macOS", "Linux"]]);
    expect(asked?.questions[1]?.text).toBe("Linux soon");
  });

  test("the answers come from the form the Chat sent when the call has none", () => {
    const asked = askedQuestions(
      ask(),
      form({ action: "accept", content: { q0: "Dioxus", q1: ["Windows"] } }),
    );
    expect(asked?.questions.map((q) => q.chosen)).toEqual([["Dioxus"], ["Windows"]]);
    expect(asked?.status).toBe("answered");
  });

  test("a form declined or cancelled, or a call cancelled, is cancelled", () => {
    expect(askedQuestions(ask(), form({ action: "decline" }))?.status).toBe("cancelled");
    expect(askedQuestions(ask({ status: "cancelled" }), null)?.status).toBe("cancelled");
  });

  test("a question still waiting is not answered", () => {
    expect(askedQuestions(ask(), form(null))?.status).toBe("unanswered");
  });
});

describe("questionsLine", () => {
  test("one question reads as the question and its answer", () => {
    const asked = askedQuestions(
      ask({}, [QUESTIONS[0] as never]),
      form({ action: "accept", content: { q0: "Tauri + TS" } }),
    );
    expect(questionsLine(asked)).toBe("? Which UI tech should adroit-chat use? → Tauri + TS");
  });

  test("several questions are counted, each with its answer", () => {
    const asked = askedQuestions(
      ask(),
      form({ action: "accept", content: { q0: "Tauri + TS", q1: ["macOS", "Linux"] } }),
    );
    expect(questionsLine(asked)).toBe(
      "? 2 questions · Which UI tech should adroit-chat use? → Tauri + TS · Which platforms first? → macOS, Linux",
    );
  });

  test("unanswered and cancelled questions say so", () => {
    const one = [QUESTIONS[0] as never];
    expect(questionsLine(askedQuestions(ask({}, one), form(null)))).toBe(
      "? Which UI tech should adroit-chat use? — not answered",
    );
    expect(questionsLine(askedQuestions(ask({}, one), form({ action: "cancel" })))).toBe(
      "? Which UI tech should adroit-chat use? — cancelled",
    );
  });
});
