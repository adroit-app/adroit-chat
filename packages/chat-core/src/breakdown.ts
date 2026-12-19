import type { AvailableCommand } from "./acp.ts";
import type { ContextBreakdown, ContextPart } from "./connection.ts";

/** The Chat's own command that shows what fills the context window. */
export const CONTEXT_COMMAND: AvailableCommand = {
  type: "command",
  name: "context",
  description: "Show what fills the context window",
};

/** `text` is the context command and nothing else. */
export function isContextCommand(text: string): boolean {
  return text.trim() === `/${CONTEXT_COMMAND.name}`;
}

/** A context window's parts by what they are, in the agent's order, and the tokens left. */
export interface BreakdownParts {
  used: ContextPart[];
  reserved: ContextPart[];
  deferred: ContextPart[];
  free: number;
}

export function breakdownParts({ size, parts }: ContextBreakdown): BreakdownParts {
  const of = (kind: ContextPart["kind"]) => parts.filter((p) => p.kind === kind && p.tokens > 0);
  const used = of("used");
  const reserved = of("reserved");
  return {
    used,
    reserved,
    deferred: of("deferred"),
    free: Math.max(0, size - total(used) - total(reserved)),
  };
}

/** `tokens` as a percentage of `size`; below one it is not called none. */
export function partShare(tokens: number, size: number): string {
  if (size <= 0) return "";
  const share = (tokens / size) * 100;
  return share > 0 && share < 1 ? "<1%" : `${Math.round(share)}%`;
}

/**
 * The context window as `count` cells: each the part that fills it, or none
 * for free room. Every part has at least one, so that a small one is seen,
 * at the cost of the others being as near to their share as is left.
 */
export function breakdownCells(breakdown: ContextBreakdown, count: number): (ContextPart | null)[] {
  const { used, reserved, free } = breakdownParts(breakdown);
  const shares: { part: ContextPart | null; tokens: number }[] = [
    ...used.map((part) => ({ part, tokens: part.tokens })),
    { part: null, tokens: free },
    ...reserved.map((part) => ({ part, tokens: part.tokens })),
  ];
  const whole = shares.reduce((n, s) => n + s.tokens, 0);
  if (whole === 0) return [];
  const exact = shares.map((s) => (s.tokens / whole) * count);
  const cells = exact.map((n, i) => (shares[i]?.part ? Math.max(1, Math.floor(n)) : Math.floor(n)));
  const least = (i: number) => (shares[i]?.part ? 1 : 0);
  const over = (i: number) => (cells[i] ?? 0) - (exact[i] ?? 0);
  let left = count - cells.reduce((n, c) => n + c, 0);
  while (left !== 0) {
    const step = Math.sign(left);
    const open = cells.map((_, i) => i).filter((i) => step > 0 || (cells[i] ?? 0) > least(i));
    if (open.length === 0) break;
    const next = open.reduce((a, b) => (step * over(b) < step * over(a) ? b : a));
    cells[next] = (cells[next] ?? 0) + step;
    left -= step;
  }
  return shares.flatMap(({ part }, i) => Array<ContextPart | null>(cells[i] ?? 0).fill(part));
}

const total = (parts: ContextPart[]) => parts.reduce((n, p) => n + p.tokens, 0);
