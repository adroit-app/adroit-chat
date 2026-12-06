/** How many unchanged lines a hunk keeps on either side of a change. */
const CONTEXT = 3;

type Op = { op: " " | "-" | "+"; line: string; a: number; b: number };

function lines(text: string | null | undefined): string[] {
  if (!text) return [];
  const all = text.split("\n");
  return all[all.length - 1] === "" ? all.slice(0, -1) : all;
}

/**
 * The most pairs of lines matched up by their longest common subsequence,
 * whose table grows with their product. Past it, what lies between the
 * common head and tail reads as removed, then added.
 */
const MATCHED_PAIRS = 4_000_000;

/**
 * The lines of `a` and `b` matched up: the lines they start and end with
 * alike, and between them their longest common subsequence while it is small
 * enough to find.
 */
function ops(a: string[], b: string[]): Op[] {
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (
    tail < a.length - head &&
    tail < b.length - head &&
    a[a.length - 1 - tail] === b[b.length - 1 - tail]
  )
    tail++;
  const out: Op[] = [];
  for (let k = 0; k < head; k++) out.push({ op: " ", line: a[k] as string, a: k, b: k });
  const middleA = a.slice(head, a.length - tail);
  const middleB = b.slice(head, b.length - tail);
  const middle =
    middleA.length === 0 || middleB.length === 0 || middleA.length * middleB.length > MATCHED_PAIRS
      ? [
          ...middleA.map((line, k): Op => ({ op: "-", line, a: k, b: 0 })),
          ...middleB.map((line, k): Op => ({ op: "+", line, a: middleA.length, b: k })),
        ]
      : matched(middleA, middleB);
  for (const o of middle) out.push({ ...o, a: o.a + head, b: o.b + head });
  for (let k = 0; k < tail; k++) {
    const i = a.length - tail + k;
    out.push({ op: " ", line: a[i] as string, a: i, b: b.length - tail + k });
  }
  return out;
}

/** The lines of `a` and `b` matched up by their longest common subsequence. */
function matched(a: string[], b: string[]): Op[] {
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
  const ordered: Op[] = [];
  for (let k = 0; k < out.length; ) {
    let end = k;
    while (end < out.length && out[end]?.op !== " ") end++;
    if (end === k) {
      ordered.push(out[k++] as Op);
      continue;
    }
    for (let r = k; r < end; r++) if (out[r]?.op === "-") ordered.push(out[r] as Op);
    for (let r = k; r < end; r++) if (out[r]?.op === "+") ordered.push(out[r] as Op);
    k = end;
  }
  return ordered;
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
