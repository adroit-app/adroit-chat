import {
  type Location,
  linksAmong,
  type PathLink,
  type PathLookup,
  type WrittenPath,
  writtenPaths,
} from "@adroit-app/chat-core";

/** Text in these is another link's, or is shown as it is. */
const NOT_LINKED = "a, pre, button, svg, math, .katex, [data-md-link], .image-left-out";
const INLINE = "a, b, code, del, em, i, mark, s, span, strong, sub, sup, u";

/** What each link drawn at a path opens. Kept off the element, where raw HTML in a reply could write its own. */
const drawn = new WeakMap<Element, Pick<PathLink, "location" | "longer">>();

/** The location `element` opens, when it is a link drawn at a path. */
export function linkedPath(element: Element): Location | undefined {
  return drawn.get(element)?.location;
}

interface Piece {
  node: Text;
  /** The node's text with a little of the line around it, which tells whether a path is cut off there. */
  text: string;
  from: number;
  to: number;
  growing: boolean;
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

/** The text of `article` that may be linked, in the pieces it is drawn in. */
export function pieces(article: HTMLElement, growing: boolean): Piece[] {
  const walker = document.createTreeWalker(
    article,
    NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
    (node) =>
      node instanceof Element
        ? node.matches(NOT_LINKED)
          ? NodeFilter.FILTER_REJECT
          : NodeFilter.FILTER_SKIP
        : NodeFilter.FILTER_ACCEPT,
  );
  const nodes: Text[] = [];
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (node instanceof Text && node.data.trim() !== "") nodes.push(node);
  }
  const last = nodes.at(-1);
  return nodes.map((node) => {
    const before = textBeside(node, "previousSibling");
    const after = textBeside(node, "nextSibling");
    return {
      node,
      text: before + node.data + after,
      from: before.length,
      to: before.length + node.data.length,
      growing: growing && node === last,
    };
  });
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
    for (const { node, text, ...options } of pieces(article, growing)) {
      if (!/[\\/]/.test(node.data)) continue;
      const key = `${options.from}:${options.to}:${options.growing}:${text}`;
      const paths = read.get(key) ?? this.#read.get(key) ?? writtenPaths(text, options);
      read.set(key, paths);
      for (const path of paths) {
        for (const { absolutePath } of path.ends) named.add(absolutePath);
      }
      const links = linksAmong(paths, (path) => lookup.exists(path));
      // From the last, so that the offsets of those before it still hold.
      for (const link of links.reverse()) drawLink(node, options.from, link);
    }
    this.#read = read;
    return named;
  }
}

function drawLink(node: Text, from: number, { start, end, location, longer }: PathLink): void {
  node.splitText(end - from);
  const written = node.splitText(start - from);
  const link = document.createElement("a");
  link.className = "loc";
  link.href = "#";
  link.title = `Open ${location.absolutePath ?? location.path}`;
  drawn.set(link, { location, longer });
  written.replaceWith(link);
  link.append(written);
}

function unlink(link: Element): void {
  const parent = link.parentNode;
  link.replaceWith(...link.childNodes);
  parent?.normalize();
}
