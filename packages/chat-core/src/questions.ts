import type { AskEntry, ToolEntry } from "./state.ts";

/** One question a call asked the user, with its options and what was answered. */
export interface AskedQuestion {
  question: string;
  header: string | null;
  options: Array<{ label: string; description: string | null }>;
  multiSelect: boolean;
  /** The options chosen, by label. */
  chosen: string[];
  /** An answer written instead of, or besides, choosing. */
  text: string | null;
}

export interface AskedQuestions {
  questions: AskedQuestion[];
  status: "answered" | "unanswered" | "cancelled";
}

type RawQuestion = {
  question?: unknown;
  header?: unknown;
  options?: Array<{ label?: unknown; description?: unknown }>;
  multiSelect?: unknown;
};
type RawAnswer = { question?: unknown; chosen?: unknown; text?: unknown };

const text = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);
const labels = (v: unknown): string[] =>
  Array.isArray(v)
    ? v.filter((l): l is string => typeof l === "string")
    : text(v)
      ? [v as string]
      : [];

/**
 * The questions `tool` asked the user (Claude Code's AskUserQuestion, by its
 * `rawInput.questions`), with the answers from the call's
 * `rawOutput.answers`, or else from `ask`, the form the Chat answered for
 * it; none for a call that asks nothing.
 */
export function askedQuestions(tool: ToolEntry, ask: AskEntry | null): AskedQuestions | null {
  const raw = (tool.rawInput as { questions?: unknown } | null | undefined)?.questions;
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const questions: AskedQuestion[] = (raw as RawQuestion[]).map((q) => ({
    question: text(q.question) ?? "",
    header: text(q.header),
    options: (q.options ?? []).map((o) => ({
      label: text(o.label) ?? "",
      description: text(o.description),
    })),
    multiSelect: q.multiSelect === true,
    chosen: [],
    text: null,
  }));
  const output = (tool.rawOutput as { answers?: RawAnswer[] } | null | undefined)?.answers;
  if (Array.isArray(output)) {
    output.forEach((answer, i) => {
      const asked = questions.find((q) => q.question === answer.question) ?? questions[i];
      if (!asked) return;
      asked.chosen = labels(answer.chosen);
      asked.text = text(answer.text);
    });
    return { questions, status: "answered" };
  }
  const response =
    ask?.answer?.type === "elicitation"
      ? (ask.answer.response as { action: string; content?: Record<string, unknown> | null })
      : null;
  if (response?.action === "accept") {
    questions.forEach((q, i) => {
      q.chosen = labels(response.content?.[`q${i}`]);
    });
    return { questions, status: "answered" };
  }
  if (response || tool.status === "cancelled" || tool.status === "failed") {
    return { questions, status: "cancelled" };
  }
  return { questions, status: "unanswered" };
}

const answerOf = (q: AskedQuestion) => [...q.chosen, ...(q.text ? [q.text] : [])].join(", ");

/** The questions and their answers in a row's line: `? question → answer`. */
export function questionsLine(asked: AskedQuestions | null): string {
  if (!asked) return "";
  const end = asked.status === "cancelled" ? " — cancelled" : " — not answered";
  const one = (q: AskedQuestion) => {
    const answer = answerOf(q);
    return answer ? `${q.question} → ${answer}` : `${q.question}${end}`;
  };
  const [only] = asked.questions;
  if (asked.questions.length === 1 && only) return `? ${one(only)}`;
  return `? ${asked.questions.length} questions · ${asked.questions.map(one).join(" · ")}`;
}
