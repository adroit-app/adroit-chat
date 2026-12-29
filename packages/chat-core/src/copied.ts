import type { ContentOf } from "./acp.ts";
import { isPeerRow, promptBlocks } from "./peer.ts";
import type { Entry, Transcript } from "./state.ts";
import { textOf, toolInput, toolOutput } from "./text.ts";

/**
 * What copying an item of the transcript puts on the clipboard: a message's
 * Markdown as written, a tool call's input and what it gave back, or null
 * for an item with no words of its own.
 */
export function copiedText(entry: Entry, transcript: Transcript): string | null {
  if (isPeerRow(entry)) return entry.message.text;
  switch (entry.kind) {
    case "user":
      return textOf(promptBlocks(entry) ?? []);
    case "agent":
    case "thought":
    case "session-message":
      return textOf(entry.content);
    case "compaction":
      return textOf(entry.summary);
    case "notice":
      return entry.description ? `${entry.title}\n${entry.description}` : entry.title;
    case "tool": {
      const terminals = entry.content.flatMap((c) =>
        c.type === "terminal"
          ? [transcript.terminals[(c as ContentOf<"terminal">).terminalId]?.output ?? ""]
          : [],
      );
      const failures = entry.progress?.failures ?? [];
      const parts = [
        ...(failures.length > 0 ? [entry.title, failures.join("\n")] : []),
        toolInput(entry)?.text,
        toolOutput(entry)?.text,
        ...terminals,
      ].filter((part): part is string => typeof part === "string" && part !== "");
      return parts.length > 0 ? parts.join("\n\n") : entry.title;
    }
    default:
      return null;
  }
}
