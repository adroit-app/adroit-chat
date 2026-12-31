import {
  type Location,
  linksAmong,
  type PathLink,
  type PathLookup,
  type WrittenPath,
  writtenPaths,
} from "@adroit-app/chat-core";

/** Text in these is another link's, or is shown as it is. */
const NOT_LINKED = "a, button, svg, math, .katex, [data-md-link], .image-left-out";
const INLINE = "a, b, code, del, em, i, mark, s, span, strong, sub, sup, u";

/** What each link drawn at a path opens. Kept off the element, where raw HTML in a reply could write its own. */
const drawn = new WeakMap<Element, Pick<PathLink, "location" | "longer">>();

/** The location `element` opens, when it is a link drawn at a path. */
export function linkedPath(element: Element): Location | undefined {
  return drawn.get(element)?.location;
}

/** Where a run of a piece's text is drawn: `length` characters of `node` from `offset`, starting `at` in the text. */
interface Segment {
  node: Text;
  at: number;
  offset: number;
  length: number;
}

export interface Piece {
  /** The text looked through: a node's, with a little of the line around it, or a line of a code block. */
  text: string;
  /** The part of it that may be linked; what is around it only tells whether a path is cut off there. */
  from: number;
  to: number;
  growing: boolean;
  /** Where the text from `from` to `to` is drawn, in order; a highlighter colours a line of code in several nodes. */
  segments: Segment[];
  /** The element the text is read within: a link goes no further out than it. */
  container: Element;
}

/** A little of the text drawn on the same line right beside `node`. */
export function textBeside(node: Node, side: "previousSibling" | "nextSibling"): string {
  let at: Node = node;
  while (!at[side]) {
    const parent = at.parentElement;
    if (!parent?.matches(INLINE)) return "";
    at = parent;
  }
  const beside = at[side];
  const inline = beside instanceof Text || (beside instanceof Element && beside.matches(INLINE));
  const text = inline ? (beside.textContent ?? "") : "";
  return side === "previousSibling" ? text.slice(-1) : text.slice(0, 2);
}

/**
 * The text of `article` that may be linked, in the pieces it is drawn in: a
 * text node with a little of what is beside it, or, with `codeBlocks`, each
 * line of a code block, whole, however many nodes colour it. The last piece
 * comes first, so that a link drawn in one leaves true the offsets of those
 * before it, which may share a node with it.
 */
export function pieces(article: HTMLElement, growing: boolean, codeBlocks = false): Piece[] {
  const nodes = textNodes(article, codeBlocks);
  const last = nodes.findLast((node) => node instanceof Text && node.data.trim() !== "");
  const out: Piece[] = [];
  let block: { pre: Element; nodes: (Text | null)[] } | null = null;
  const endBlock = () => {
    if (block) out.push(...lines(block.pre, block.nodes, growing, last));
    block = null;
  };
  for (const node of nodes) {
    if (node === null) {
      block?.nodes.push(null);
      continue;
    }
    const pre = node.parentElement?.closest("pre") ?? null;
    if (pre) {
      if (block && block.pre !== pre) endBlock();
      block ??= { pre, nodes: [] };
      block.nodes.push(node);
      continue;
    }
    endBlock();
    const container = node.parentElement;
    if (!container || node.data.trim() === "") continue;
    const before = textBeside(node, "previousSibling");
    const after = textBeside(node, "nextSibling");
    out.push({
      text: before + node.data + after,
      from: before.length,
      to: before.length + node.data.length,
      growing: growing && node === last,
      segments: [{ node, at: before.length, offset: 0, length: node.data.length }],
      container,
    });
  }
  endBlock();
  return out.reverse();
}

/**
 * The text nodes of `article` whose text may be linked, in order, with null
 * where an element whose text may not be stands between two: what is on
 * either side of it is not one text.
 */
function textNodes(article: HTMLElement, codeBlocks: boolean): (Text | null)[] {
  const out: (Text | null)[] = [];
  const walk = (parent: Node) => {
    for (const child of parent.childNodes) {
      if (child instanceof Text) out.push(child);
      else if (!(child instanceof Element)) continue;
      else if (child.matches(NOT_LINKED) || (!codeBlocks && child.matches("pre"))) out.push(null);
      else walk(child);
    }
  };
  walk(article);
  return out;
}

/** The lines of the code block `pre` drawn in `nodes`, each with where its text is; null ends a line. */
function lines(
  pre: Element,
  nodes: (Text | null)[],
  growing: boolean,
  last: Text | null | undefined,
): Piece[] {
  const container = pre.querySelector(":scope > code") ?? pre;
  const out: Piece[] = [];
  let text = "";
  let segments: Segment[] = [];
  // Only the line the text ends in may still grow: a line a newline closed is complete.
  let open = false;
  const endLine = () => {
    if (text.trim() !== "") {
      out.push({ text, from: 0, to: text.length, growing: growing && open, segments, container });
    }
    text = "";
    segments = [];
    open = false;
  };
  for (const node of nodes) {
    if (node === null) {
      endLine();
      continue;
    }
    const parts = node.data.split("\n");
    let offset = 0;
    parts.forEach((part, n) => {
      if (n > 0) endLine();
      if (part) {
        segments.push({ node, at: text.length, offset, length: part.length });
        text += part;
      }
      if (node === last && n === parts.length - 1) open = true;
      offset += part.length + 1;
    });
  }
  endLine();
  return out;
}

/**
 * Links the paths written in one message, which is drawn afresh at every word
 * it streams in: what was read of a line that has not changed is kept.
 */
export class PathLinker {
  #read = new Map<string, WrittenPath[]>();

  /**
   * Draws each path in the text of `article` that `lookup` knows to be there
   * as a link, and returns every path the text may name. While it is
   * `growing`, a path at its end that may still be cut short is neither.
   */
  link(article: HTMLElement, lookup: PathLookup, growing: boolean): Set<string> {
    const read = new Map<string, WrittenPath[]>();
    const named = new Set<string>();
    const before = [...article.querySelectorAll("a.loc")];
    const longer = before.flatMap((link) => drawn.get(link)?.longer ?? []);
    for (const path of longer) named.add(path);
    // All of them: a longer path may take in the link after it too.
    if (longer.some((path) => lookup.exists(path))) before.forEach(unlink);
    for (const piece of pieces(article, growing, true)) {
      const { text, from, to, growing: unfinished } = piece;
      if (!/[\\/]/.test(text.slice(from, to))) continue;
      const key = `${from}:${to}:${unfinished}:${text}`;
      const paths =
        read.get(key) ??
        this.#read.get(key) ??
        writtenPaths(text, { from, to, growing: unfinished });
      read.set(key, paths);
      for (const path of paths) {
        for (const { absolutePath } of path.ends) named.add(absolutePath);
      }
      const links = linksAmong(paths, (path) => lookup.exists(path));
      // From the last, so that the offsets of those before it still hold.
      for (const link of links.reverse()) drawLink(piece, link);
    }
    this.#read = read;
    return named;
  }
}

/** Takes every link drawn at a path out of `article`, leaving its text. */
export function unlinkPaths(article: HTMLElement): void {
  for (const link of article.querySelectorAll("a.loc")) unlink(link);
}

function drawLink(piece: Piece, { start, end, location, longer }: PathLink): void {
  const link = document.createElement("a");
  link.className = "loc";
  link.href = "#";
  link.title = `Open ${location.absolutePath ?? location.path}`;
  drawn.set(link, { location, longer });
  wrap(piece, start, end, link);
}

/**
 * Puts `link` round the text of `piece` from `start` to `end`, through every
 * node that draws it: an element the text runs out of is cut there, its
 * end carried into the link, so the link holds the text as it was coloured.
 */
export function wrap(piece: Piece, start: number, end: number, link: HTMLAnchorElement): void {
  const first = piece.segments.find((segment) => start < segment.at + segment.length);
  const last = piece.segments.findLast((segment) => segment.at < end);
  if (!first || !last) return;
  const range = document.createRange();
  range.setStart(first.node, first.offset + start - first.at);
  range.setEnd(last.node, last.offset + end - last.at);
  const contents = range.extractContents();
  // The link starts where the text did; where that is now the end of an
  // element the text ran out of, it goes beside the element rather than in
  // it, so that a number's colour does not reach the rest of a path.
  let host: Node = range.startContainer;
  const atEnd =
    host instanceof Text
      ? range.startOffset === host.length
      : range.startOffset === host.childNodes.length;
  while (
    atEnd &&
    !host.nextSibling &&
    host.parentElement &&
    host.parentElement !== piece.container &&
    host.parentElement.matches(INLINE)
  ) {
    host = host.parentElement;
  }
  if (host === range.startContainer) range.insertNode(link);
  else (host as Element).after(link);
  link.append(contents);
}

function unlink(link: Element): void {
  const parent = link.parentNode;
  link.replaceWith(...link.childNodes);
  parent?.normalize();
}
