/** A fenced code block whose closing fence has not been written yet. */
export interface OpenFence {
  /** The first word of its info string; empty when it has none. */
  language: string;
}

type Container = { type: "quote" } | { type: "item"; indent: number };

interface Fence {
  char: string;
  length: number;
  /** How many containers it was opened in; it ends with any of them. */
  depth: number;
  language: string;
}

const QUOTE = /^ {0,3}> ?/;
const ITEM = /^( {0,3})([-+*]|\d{1,9}[.)])( +|$)/;
const OPENING = /^ {0,3}(`{3,}|~{3,})(.*)$/;
const BREAK = /^ {0,3}([-*_])(?: *\1){2,} *$/;
const HEADING = /^ {0,3}#{1,6}(?: |$)/;

/**
 * The fenced code block `markdown` ends inside of, as CommonMark reads it:
 * one that would take the next line written as its own. Only the block
 * structure a fence can sit in is followed — blockquotes, list items,
 * paragraphs and indented code — which is all that decides where a fence
 * begins and ends.
 */
export function openFence(markdown: string): OpenFence | null {
  const containers: Container[] = [];
  let fence: Fence | null = null;
  let paragraph = false;
  for (const raw of markdown.split(/\r\n|\n|\r/)) {
    let rest = expandTabs(raw);
    let matched = 0;
    for (const container of containers) {
      if (container.type === "quote") {
        const marker = QUOTE.exec(rest);
        if (!marker) break;
        rest = rest.slice(marker[0].length);
      } else if (!isBlank(rest)) {
        if (indentOf(rest) < container.indent) break;
        rest = rest.slice(container.indent);
      }
      matched++;
    }

    if (fence) {
      if (matched >= fence.depth) {
        if (closes(rest, fence)) fence = null;
        continue;
      }
      fence = null;
      containers.length = matched;
    }

    if (matched < containers.length) {
      if (paragraph && !isBlank(rest) && !startsBlock(rest)) continue;
      containers.length = matched;
    }

    for (;;) {
      const quote = QUOTE.exec(rest);
      if (quote) {
        containers.push({ type: "quote" });
        rest = rest.slice(quote[0].length);
        paragraph = false;
        continue;
      }
      const item = BREAK.test(rest) ? null : ITEM.exec(rest);
      if (item) {
        const [whole, lead = "", marker = "", gap = ""] = item;
        // Five spaces or more after the marker are one space and indented code.
        const width = gap.length === 0 || gap.length > 4 ? 1 : gap.length;
        containers.push({ type: "item", indent: lead.length + marker.length + width });
        rest = rest.slice(whole.length - gap.length + width);
        paragraph = false;
        continue;
      }
      break;
    }

    const opening = OPENING.exec(rest);
    const run = opening?.[1] ?? "";
    const info = opening?.[2] ?? "";
    if (opening && !(run.startsWith("`") && info.includes("`"))) {
      fence = {
        char: run.charAt(0),
        length: run.length,
        depth: containers.length,
        language: info.trim().split(/\s+/)[0] ?? "",
      };
      paragraph = false;
    } else if (isBlank(rest)) {
      paragraph = false;
    } else if (paragraph || indentOf(rest) < 4) {
      paragraph = !BREAK.test(rest) && !HEADING.test(rest);
    }
  }
  return fence ? { language: fence.language } : null;
}

function closes(line: string, fence: Fence): boolean {
  const match = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line);
  const run = match?.[1] ?? "";
  return run.charAt(0) === fence.char && run.length >= fence.length;
}

/** Whether `line` starts a block of its own, so it cannot continue a paragraph lazily. */
function startsBlock(line: string): boolean {
  return (
    QUOTE.test(line) ||
    OPENING.test(line) ||
    BREAK.test(line) ||
    HEADING.test(line) ||
    /^ {0,3}(?:[-+*]|1[.)])(?: |$)/.test(line)
  );
}

function isBlank(line: string): boolean {
  return /^[ \t]*$/.test(line);
}

function indentOf(line: string): number {
  return /^ */.exec(line)?.[0].length ?? 0;
}

/** `line` with its tabs as the spaces up to the next stop of four, as CommonMark reads them. */
function expandTabs(line: string): string {
  if (!line.includes("\t")) return line;
  let out = "";
  for (const char of line) {
    out += char === "\t" ? " ".repeat(4 - (out.length % 4)) : char;
  }
  return out;
}
