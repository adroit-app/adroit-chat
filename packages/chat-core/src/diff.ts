/** How many unchanged lines a hunk keeps on either side of a change. */
const CONTEXT = 3;

type Op = { op: " " | "-" | "+"; line: string; a: number; b: number };

function lines(text: string | null | undefined): string[] {
  if (!text) return [];
  const all = text.split("\n");
  return all[all.length - 1] === "" ? all.slice(0, -1) : all;
}

/** The lines of `a` and `b` matched up by their longest common subsequence. */
function ops(a: string[], b: string[]): Op[] {
  const n = a.length;
  const m = b.length;
  const lcs: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    const row = lcs[i] as number[];
    const below = lcs[i + 1] as number[];
    for (let j = m - 1; j >= 0; j--) {
      row[j] =
        a[i] === b[j]
          ? (below[j + 1] as number) + 1
          : Math.max(below[j] as number, row[j + 1] as number);
    }
  }
  const out: Op[] = [];
  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && a[i] === b[j]) {
      out.push({ op: " ", line: a[i] as string, a: i, b: j });
      i++;
      j++;
    } else if (j < m && (i >= n || (lcs[i]?.[j + 1] ?? 0) >= (lcs[i + 1]?.[j] ?? 0))) {
      out.push({ op: "+", line: b[j] as string, a: i, b: j });
      j++;
    } else {
      out.push({ op: "-", line: a[i] as string, a: i, b: j });
      i++;
    }
  }
  // Within a run of changes, the removed lines read first.
  for (let k = 0; k < out.length; ) {
    let end = k;
    while (end < out.length && out[end]?.op !== " ") end++;
    if (end > k) {
      const run = out.slice(k, end);
      out.splice(
        k,
        run.length,
        ...run.filter((o) => o.op === "-"),
        ...run.filter((o) => o.op === "+"),
      );
      k = end;
    } else {
      k++;
    }
  }
  return out;
}

/**
 * `oldText` changed into `newText` as the hunks of a unified diff; nothing
 * when they are the same. ACP v1 reports an edit as the whole text before and
 * after it, where v2 sends the patch.
 */
export function unifiedDiff(oldText: string | null | undefined, newText: string): string {
  const all = ops(lines(oldText), lines(newText));
  const changed = all.map((o, k) => (o.op !== " " ? k : -1)).filter((k) => k >= 0);
  if (changed.length === 0) return "";
  const hunks: Array<[number, number]> = [];
  for (const k of changed) {
    const from = Math.max(0, k - CONTEXT);
    const to = Math.min(all.length - 1, k + CONTEXT);
    const last = hunks[hunks.length - 1];
    if (last && from <= last[1] + 1) last[1] = Math.max(last[1], to);
    else hunks.push([from, to]);
  }
  const out: string[] = [];
  for (const [from, to] of hunks) {
    const slice = all.slice(from, to + 1);
    const first = slice[0] as Op;
    // An op's index is exact only on its own side: a removed line's `a`, an added line's `b`.
    const oldFirst = slice.find((o) => o.op !== "+");
    const newFirst = slice.find((o) => o.op !== "-");
    const oldCount = slice.filter((o) => o.op !== "+").length;
    const newCount = slice.filter((o) => o.op !== "-").length;
    const oldStart = oldFirst ? oldFirst.a + 1 : first.a;
    const newStart = newFirst ? newFirst.b + 1 : first.b;
    out.push(`@@ -${oldStart},${oldCount} +${newStart},${newCount} @@`);
    for (const o of slice) out.push(`${o.op}${o.line}`);
  }
  return out.join("\n");
}
