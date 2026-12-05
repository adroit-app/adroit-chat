import {
  type CodeBlock,
  type ToolEntry,
  textOf,
  toolInput,
  toolOutput,
  type ContentOf,
} from "@adroit-app/chat-core";
import type { MarkdownPolicy } from "./markdown/render.ts";

/** A tool call as a host's renderer sees it: the call the agent reported, and its text. */
export interface ToolCallView {
  /** The tool call: its ACP kind, title, status, content, locations and raw input and output. */
  call: Readonly<ToolEntry>;
  /** What it was given, as text: its command, or its input as JSON; null when given nothing. */
  inputText: string | null;
  /** What it gave back, as text: its text content, or its raw output; null when nothing. */
  outputText: string | null;
}

/** How one part of a tool call is drawn. */
export type Rendering =
  /** As plain text, coloured by nothing. */
  | { as: "plain" }
  /** As code in `language`, as highlight.js names it. */
  | { as: "code"; language: string }
  /** As JSON, laid out when it parses, plain when it does not. */
  | { as: "json" }
  /** As Markdown, under the Chat's policy with `options` over it. */
  | { as: "markdown"; options?: Partial<MarkdownPolicy> }
  /** As a unified diff. */
  | { as: "diff" }
  /** As an element the host built; the Chat only places it. */
  | { as: "element"; element: HTMLElement };

/**
 * Chooses how a tool call's input and output are drawn. A part it leaves
 * out, or a call it returns nothing for, is drawn the default way.
 */
export type ToolRenderer = (
  view: ToolCallView,
) => { input?: Rendering; output?: Rendering } | undefined | null;

/** What a part is drawn as, once settled: text in a fence, Markdown, or an element. */
export type Drawn =
  | { as: "code"; language: string; text: string }
  | { as: "markdown"; text: string; options: Partial<MarkdownPolicy> }
  | { as: "element"; element: HTMLElement };

export function viewOf(call: ToolEntry): ToolCallView {
  const texts = call.content.flatMap((c) =>
    c.type === "content" ? [textOf([(c as ContentOf<"content">).content])] : [],
  );
  const raw = call.rawOutput;
  const outputText =
    texts.length > 0
      ? texts.join("\n")
      : typeof raw === "string"
        ? raw
        : raw === undefined || raw === null
          ? null
          : JSON.stringify(raw);
  return {
    call,
    inputText: toolInput(call)?.text ?? null,
    outputText: outputText?.trim() ? outputText : null,
  };
}

/**
 * How `call`'s input and output are drawn: the host's choice where it made
 * one, and otherwise its command as shell, its input as JSON, and its output
 * as JSON or plain text, never Markdown.
 */
export function drawnParts(
  call: ToolEntry,
  renderer: ToolRenderer | null | undefined,
): { input: Drawn | null; output: Drawn | null } {
  const view = viewOf(call);
  const chosen = renderer?.(view) ?? undefined;
  return {
    input: settle(chosen?.input, view.inputText, toolInput(call)),
    output: settle(chosen?.output, view.outputText, toolOutput(call)),
  };
}

function settle(
  rendering: Rendering | undefined,
  text: string | null,
  fallback: CodeBlock | null,
): Drawn | null {
  if (rendering?.as === "element") return rendering;
  if (text === null) return null;
  switch (rendering?.as) {
    case undefined:
      return fallback;
    case "plain":
      return { as: "code", language: "plaintext", text };
    case "code":
      return { as: "code", language: rendering.language, text };
    case "diff":
      return { as: "code", language: "diff", text };
    case "markdown":
      return { as: "markdown", text, options: rendering.options ?? {} };
    case "json":
      try {
        return { as: "code", language: "json", text: JSON.stringify(JSON.parse(text), null, 2) };
      } catch {
        return { as: "code", language: "plaintext", text };
      }
  }
}
