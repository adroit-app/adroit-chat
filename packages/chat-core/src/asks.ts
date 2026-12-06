import type { RequestPermissionOutcome } from "./acp.ts";
import type { AskEntry, ChatState, Entry, ToolEntry } from "./state.ts";
import { toolInput, toolLine } from "./text.ts";

/** The asks the agent waits on, in the order it asked them. */
export function openAsks(state: ChatState): AskEntry[] {
  return state.entries.filter((e): e is AskEntry => e.kind === "ask" && e.answer === null);
}

type Subject =
  | { type: "command"; command: string; cwd?: string; toolCallId?: string }
  | { type: "tool_call"; toolCall: { toolCallId: string; title?: string } }
  | null
  | undefined;

function subjectOf(entry: AskEntry): Subject {
  return entry.ask.type === "permission" ? (entry.ask.request.subject as Subject) : null;
}

function toolOf(id: string, state: ChatState): ToolEntry | undefined {
  const transcripts: Entry[][] = [
    state.entries,
    ...Object.values(state.subagents).map((s) => s.entries),
  ];
  for (const entries of transcripts) {
    const tool = entries.find((e): e is ToolEntry => e.kind === "tool" && e.id === id);
    if (tool) return tool;
  }
  return undefined;
}

/** What an ask is about, in a line: the command, or the tool call's line or title. */
export function askSubject(entry: AskEntry, state: ChatState): string {
  const subject = subjectOf(entry);
  if (subject?.type === "command") return subject.command;
  if (subject?.type === "tool_call") {
    const tool = toolOf(subject.toolCall.toolCallId, state);
    if (!tool) return subject.toolCall.title ?? "";
    const input = toolInput(tool);
    return input?.language === "sh" ? input.text : toolLine(tool) || tool.title;
  }
  return "";
}

/** The tool call an ask is about, when it is about one. */
export function askTool(entry: AskEntry): string | null {
  if (entry.ask.type === "elicitation") {
    const id = (entry.ask.request as { toolCallId?: unknown }).toolCallId;
    return typeof id === "string" ? id : null;
  }
  const subject = subjectOf(entry);
  if (subject?.type === "tool_call") return subject.toolCall.toolCallId;
  if (subject?.type === "command") return subject.toolCallId ?? null;
  return null;
}

/** The tool calls an open permission ask is about. */
export function waitingTools(state: ChatState): Set<string> {
  const ids = new Set<string>();
  for (const ask of openAsks(state)) {
    const id = askTool(ask);
    if (id) ids.add(id);
  }
  return ids;
}

/** The reason a permission answer carries in `_meta.reason`, as the Chat sends one. */
export function reasonOf(outcome: RequestPermissionOutcome): string | null {
  const reason = (outcome as { _meta?: { reason?: unknown } | null })._meta?.reason;
  return typeof reason === "string" && reason.trim() !== "" ? reason.trim() : null;
}

/** How an answered ask is remembered in the transcript, in a line. */
export function askRecord(entry: AskEntry, state: ChatState): string {
  const answer = entry.answer;
  if (answer?.type === "permission" && entry.ask.type === "permission") {
    const outcome = answer.outcome as { outcome: string; optionId?: string };
    const subject = askSubject(entry, state);
    const option = entry.ask.request.options.find((o) => o.optionId === outcome.optionId);
    const reason = reasonOf(answer.outcome);
    const said =
      outcome.outcome === "selected"
        ? `${option?.name ?? outcome.optionId}${reason ? `: ${reason}` : ""}`
        : "Cancelled";
    return subject ? `${said} · ${subject}` : said;
  }
  if (answer?.type === "elicitation") {
    const response = answer.response as {
      action: string;
      content?: Record<string, unknown> | null;
    };
    if (response.action === "accept") {
      const fields = Object.entries(response.content ?? {})
        .map(([k, v]) => `${fieldTitle(entry, k)}: ${Array.isArray(v) ? v.join(", ") : String(v)}`)
        .join(" · ");
      return fields ? `Sent — ${fields}` : "Done";
    }
    return response.action === "decline" ? "Declined" : "Cancelled";
  }
  return "";
}

/** How a form's field is named to the user: its title, or its description, never its id. */
function fieldTitle(entry: AskEntry, key: string): string {
  const schema = (
    entry.ask.request as {
      requestedSchema?: { properties?: Record<string, { title?: string; description?: string }> };
    }
  ).requestedSchema;
  const field = schema?.properties?.[key];
  return field?.title ?? field?.description ?? key;
}

/** A field of a form the user answered, as it was asked, with what was entered. */
export interface AnsweredField {
  label: string;
  description: string | null;
  required: boolean;
  /** `choice` picks one of `options`, `choices` any of them. */
  kind: "text" | "number" | "boolean" | "choice" | "choices";
  options: Array<{ value: string; label: string }>;
  /** What was entered: none when nothing was, or the form was not sent. */
  value: unknown;
}

/** A form the user answered: its message, its fields, and the button that answered it. */
export interface AnsweredForm {
  message: string;
  action: "accept" | "decline" | "cancel";
  fields: AnsweredField[];
}

type SchemaField = {
  type?: string;
  title?: string;
  description?: string;
  enum?: string[];
  oneOf?: Array<{ const: string; title?: string }>;
  items?: { enum?: string[]; anyOf?: Array<{ const: string; title?: string }> };
};

const optionsOf = (
  listed: Array<{ const: string; title?: string }> | undefined,
  plain: string[] | undefined,
) =>
  listed?.map((o) => ({ value: o.const, label: o.title ?? o.const })) ??
  plain?.map((v) => ({ value: v, label: v })) ??
  [];

/** `entry` as the answered form it was, read only; none for anything but an answered form. */
export function answeredForm(entry: AskEntry): AnsweredForm | null {
  if (entry.ask.type !== "elicitation" || entry.answer?.type !== "elicitation") return null;
  const request = entry.ask.request as {
    message?: string;
    requestedSchema?: { properties?: Record<string, SchemaField>; required?: string[] };
  };
  const response = entry.answer.response as {
    action: string;
    content?: Record<string, unknown> | null;
  };
  const action =
    response.action === "accept" || response.action === "decline" ? response.action : "cancel";
  const required = request.requestedSchema?.required ?? [];
  const content = action === "accept" ? (response.content ?? {}) : {};
  const fields = Object.entries(request.requestedSchema?.properties ?? {}).map(
    ([name, field]): AnsweredField => {
      const kind: AnsweredField["kind"] =
        field.type === "boolean"
          ? "boolean"
          : field.type === "array"
            ? "choices"
            : field.oneOf || field.enum
              ? "choice"
              : field.type === "number" || field.type === "integer"
                ? "number"
                : "text";
      return {
        label: field.title ?? field.description ?? name,
        description: field.title ? (field.description ?? null) : null,
        required: required.includes(name),
        kind,
        options:
          kind === "choices"
            ? optionsOf(field.items?.anyOf, field.items?.enum)
            : kind === "choice"
              ? optionsOf(field.oneOf, field.enum)
              : [],
        value: content[name] ?? null,
      };
    },
  );
  return { message: request.message ?? "", action, fields };
}
