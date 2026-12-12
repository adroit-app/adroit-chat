const counted = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** What a folded prompt holds, said at its right: its lines, and its images if any. */
export function foldedAmount(text: string, images: number): string {
  const body = text.replace(/^\s*\n/, "").replace(/\n\s*$/, "");
  const parts = body.trim() === "" ? [] : [counted(body.split("\n").length, "line", "lines")];
  if (images > 0) parts.push(counted(images, "image", "images"));
  return parts.join(" · ");
}
