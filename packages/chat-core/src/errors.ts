/**
 * Why something failed, kept whole: an error as JSON-RPC writes one, from the
 * agent or from the host that runs it, and the line the Chat says it in.
 */
export interface ChatError {
  /**
   * What went wrong, in a line: the reason the error's data gives, when it
   * gives one, since JSON-RPC's message is often only the generic one
   * ("Internal error"); otherwise the message.
   */
  summary: string;
  /** JSON-RPC's code; none for an error that did not come as one. */
  code: number | null;
  message: string;
  /** What the error carried besides, as it came; null when it carried nothing. */
  data: unknown;
}

/** The fields of `data` that say why, in the order they are looked for. */
const REASONS = ["message", "reason", "error", "details"] as const;

/**
 * `raw` as the Chat keeps it: a JSON-RPC error (`code`, `message`, `data`),
 * a thrown `Error`, or anything else, said as text. `fallback` is the
 * message of one that gives none.
 */
export function chatError(raw: unknown, fallback = "Unknown error"): ChatError {
  if (raw !== null && typeof raw === "object") {
    const e = raw as { code?: unknown; message?: unknown; data?: unknown };
    const message = typeof e.message === "string" && e.message.trim() ? e.message : fallback;
    const data = e.data === undefined ? null : e.data;
    return {
      summary: reasonOf(data) ?? message,
      code: typeof e.code === "number" ? e.code : null,
      message,
      data,
    };
  }
  const message = raw === undefined || raw === null || raw === "" ? fallback : String(raw);
  return { summary: message, code: null, message, data: null };
}

/** The reason `data` gives as text, directly or under one of its reason fields. */
function reasonOf(data: unknown, depth = 0): string | null {
  if (typeof data === "string") return data.trim() ? data.trim() : null;
  if (data === null || typeof data !== "object" || Array.isArray(data) || depth > 1) return null;
  for (const field of REASONS) {
    const reason = reasonOf((data as Record<string, unknown>)[field], depth + 1);
    if (reason) return reason;
  }
  return null;
}

/**
 * `error` whole, as indented JSON to read and copy: its code, message and
 * data, leaving out what it did not carry. Data that is not JSON is said as text.
 */
export function errorDetails(error: ChatError): string {
  const whole = {
    ...(error.code !== null ? { code: error.code } : {}),
    message: error.message,
    ...(error.data !== null ? { data: error.data } : {}),
  };
  try {
    // JavaScriptCore takes seconds to find a cycle while it indents, and none to speak of without.
    JSON.stringify(whole);
    return JSON.stringify(whole, null, 2);
  } catch {
    return JSON.stringify({ ...whole, data: String(error.data) }, null, 2);
  }
}
