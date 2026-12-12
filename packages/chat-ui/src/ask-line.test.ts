import {
  type AskEntry,
  type AskedQuestions,
  type ChatEvent,
  type ChatState,
  initialState,
  type RequestPermissionRequest,
  reduce,
} from "@adroit-app/chat-core";
import { describe, expect, test } from "vitest";
import { askLine, questionBody, questionsAskLine } from "./ask-line.ts";

const OPTIONS = [
  { optionId: "once", name: "Allow once", kind: "allow_once" },
  { optionId: "reject", name: "Reject", kind: "reject_once" },
] as const;

const command = (cmd: string): RequestPermissionRequest =>
  ({
    sessionId: "s1",
    title: `Run ${cmd}?`,
    subject: { type: "command", command: cmd, cwd: "/w" },
    options: [...OPTIONS],
  }) as unknown as RequestPermissionRequest;

const form = {
  sessionId: "s1",
  mode: "form",
  message: "How should the pull request be opened?\nIt goes to origin.",
  requestedSchema: {
    properties: { base: { type: "string", title: "Base branch" }, draft: { type: "boolean" } },
  },
} as never;

function after(...events: ChatEvent[]): { entry: AskEntry; state: ChatState } {
  const state = events.reduce(reduce, initialState("s1"));
  return { entry: state.entries.find((e) => e.kind === "ask") as AskEntry, state };
}

const line = (...events: ChatEvent[]) => {
  const { entry, state } = after(...events);
  return askLine(entry, state);
};

describe("askLine", () => {
  test("a permission waiting is titled by what it is about, and says it waits", () => {
    expect(line({ type: "permission-asked", id: "a", request: command("rm -rf dist") })).toEqual({
      title: "rm -rf dist",
      detail: "",
      outcome: "Waiting for you",
    });
  });

  test("a permission answered keeps what it was about as its title, the option at the right", () => {
    expect(
      line(
        { type: "permission-asked", id: "a", request: command("rm -rf dist") },
        {
          type: "permission-answered",
          id: "a",
          outcome: { outcome: "selected", optionId: "once" },
        },
      ),
    ).toEqual({ title: "rm -rf dist", detail: "", outcome: "Allow once" });
  });

  test("a rejection's reason goes after the title", () => {
    expect(
      line({ type: "permission-asked", id: "a", request: command("rm -rf dist") }, {
        type: "permission-answered",
        id: "a",
        outcome: { outcome: "selected", optionId: "reject", _meta: { reason: "use git clean" } },
      } as never),
    ).toEqual({ title: "rm -rf dist", detail: "use git clean", outcome: "Reject" });
  });

  test("a form waiting is titled by the first line of its message", () => {
    expect(line({ type: "elicitation-asked", id: "e", request: form })).toEqual({
      title: "How should the pull request be opened?",
      detail: "",
      outcome: "Waiting for you",
    });
  });

  test("a form sent keeps its question as the title, what was sent after it", () => {
    expect(
      line({ type: "elicitation-asked", id: "e", request: form }, {
        type: "elicitation-answered",
        id: "e",
        response: { action: "accept", content: { base: "main", draft: true } },
      } as never),
    ).toEqual({
      title: "How should the pull request be opened?",
      detail: "Base branch: main · draft: true",
      outcome: "Sent",
    });
  });

  test.each([
    ["decline", "Declined"],
    ["cancel", "Cancelled"],
  ])("a form answered with %s says so at the right", (action, outcome) => {
    expect(
      line({ type: "elicitation-asked", id: "e", request: form }, {
        type: "elicitation-answered",
        id: "e",
        response: { action },
      } as never),
    ).toEqual({ title: "How should the pull request be opened?", detail: "", outcome });
  });

  test("an ask no longer waited on keeps its title and says so at the right", () => {
    expect(
      line(
        { type: "permission-asked", id: "a", request: command("rm -rf dist") },
        { type: "ask-withdrawn", id: "a" },
      ),
    ).toEqual({ title: "rm -rf dist", detail: "", outcome: "No longer asked" });
  });
});

const question = (q: string, chosen: string[] = [], text: string | null = null) => ({
  question: q,
  header: null,
  options: [],
  multiSelect: false,
  chosen,
  text,
});

describe("questionsAskLine", () => {
  test("one question is the title, its answer after it", () => {
    const asked: AskedQuestions = {
      questions: [question("Which UI tech?", ["Tauri + TS"])],
      status: "answered",
    };
    expect(questionsAskLine(asked)).toEqual({
      title: "Which UI tech?",
      detail: "Tauri + TS",
      outcome: "Answered",
    });
  });

  test("several questions are counted and named, their answers after them in order", () => {
    const asked: AskedQuestions = {
      questions: [
        question("Which platforms first?", ["macOS", "Linux"]),
        question("Ship a CLI too?", [], "Later"),
      ],
      status: "answered",
    };
    expect(questionsAskLine(asked)).toEqual({
      title: "2 questions · Which platforms first? · Ship a CLI too?",
      detail: "macOS, Linux · Later",
      outcome: "Answered",
    });
  });

  test.each<[AskedQuestions["status"], boolean, string]>([
    ["cancelled", false, "Cancelled"],
    ["unanswered", false, "Not answered"],
    ["unanswered", true, "Waiting for you"],
  ])(
    "questions %s (waiting: %s) say so at the right, with no answers",
    (status, waiting, outcome) => {
      expect(
        questionsAskLine({ questions: [question("Which licence?")], status }, waiting),
      ).toEqual({
        title: "Which licence?",
        detail: "",
        outcome,
      });
    },
  );
});

describe("the question an answered form leads with, opened", () => {
  test("a question of one line is left to its row, which says it already", () => {
    expect(questionBody("How should the pull request be opened?")).toBeNull();
  });

  test("a question of several lines is kept whole, its first line with the rest", () => {
    expect(questionBody("How should it be opened?\nIt targets the release branch.")).toBe(
      "How should it be opened?\nIt targets the release branch.",
    );
  });

  test("blank lines around a one-line question do not make it several", () => {
    expect(questionBody("\n  How should it be opened?  \n\n")).toBeNull();
  });

  test("a form without a question leads with nothing", () => {
    expect(questionBody(undefined)).toBeNull();
    expect(questionBody("")).toBeNull();
  });
});
