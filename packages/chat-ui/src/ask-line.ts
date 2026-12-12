import {
  type AskEntry,
  type AskedQuestions,
  type AskedQuestion,
  askSubject,
  type ChatState,
  firstLine,
  reasonOf,
} from "@adroit-app/chat-core";

/**
 * An ask's row, laid out as a tool's: what it is about as the title, the
 * answers or the reason after it, muted, and how it stands at the right,
 * where a tool's row says how it went.
 */
export interface AskLine {
  title: string;
  detail: string;
  outcome: string;
}

const WAITING = "Waiting for you";

/** The row an ask leaves in the transcript, while it waits and once it was answered. */
export function askLine(entry: AskEntry, state: ChatState): AskLine {
  const title = askTitle(entry, state);
  const answer = entry.answer;
  if (answer === null) return { title, detail: "", outcome: WAITING };
  if (answer.type === "withdrawn") return { title, detail: "", outcome: "No longer asked" };
  if (answer.type === "permission" && entry.ask.type === "permission") {
    const outcome = answer.outcome as { outcome: string; optionId?: string };
    if (outcome.outcome !== "selected") return { title, detail: "", outcome: "Cancelled" };
    const option = entry.ask.request.options.find((o) => o.optionId === outcome.optionId);
    return {
      title,
      detail: reasonOf(answer.outcome) ?? "",
      outcome: option?.name ?? outcome.optionId ?? "",
    };
  }
  if (answer.type === "elicitation") {
    const response = answer.response as {
      action: string;
      content?: Record<string, unknown> | null;
    };
    if (response.action !== "accept") {
      return {
        title,
        detail: "",
        outcome: response.action === "decline" ? "Declined" : "Cancelled",
      };
    }
    const detail = Object.entries(response.content ?? {})
      .map(([k, v]) => `${fieldTitle(entry, k)}: ${Array.isArray(v) ? v.join(", ") : String(v)}`)
      .join(" · ");
    return { title, detail, outcome: "Sent" };
  }
  return { title, detail: "", outcome: "" };
}

/** What an ask is about: the command or tool call, else the permission's title or the form's question. */
function askTitle(entry: AskEntry, state: ChatState): string {
  const subject = askSubject(entry, state);
  if (subject) return subject;
  const request = entry.ask.request as { title?: string; message?: string };
  return firstLine(
    entry.ask.type === "permission" ? (request.title ?? "") : (request.message ?? ""),
  );
}

function fieldTitle(entry: AskEntry, key: string): string {
  const schema = (
    entry.ask.request as {
      requestedSchema?: { properties?: Record<string, { title?: string; description?: string }> };
    }
  ).requestedSchema;
  const field = schema?.properties?.[key];
  return field?.title ?? field?.description ?? key;
}

const answerOf = (q: AskedQuestion) => [...q.chosen, ...(q.text ? [q.text] : [])].join(", ");

/** The row of a tool that asked the user questions, `waiting` while an ask for them is open. */
export function questionsAskLine(asked: AskedQuestions, waiting = false): AskLine {
  const named = asked.questions.map((q) => q.question);
  const title =
    named.length === 1 ? (named[0] ?? "") : [`${named.length} questions`, ...named].join(" · ");
  if (asked.status === "answered") {
    return { title, detail: asked.questions.map(answerOf).join(" · "), outcome: "Answered" };
  }
  if (asked.status === "cancelled") return { title, detail: "", outcome: "Cancelled" };
  return { title, detail: "", outcome: waiting ? WAITING : "Not answered" };
}

/**
 * The question an answered form leads with when opened: the whole of it when
 * it runs past one line, since its row names it by the first line alone.
 */
export function questionBody(message: string | undefined): string | null {
  const text = (message ?? "").trim();
  return text.includes("\n") ? text : null;
}
