import { type FoundReference, referencesIn, type TextReferences } from "@adroit-app/chat-core";
import { type Piece, pieces, textBeside, wrap } from "./path-links.ts";

/** What each link drawn at a reference opens. Kept off the element, where raw HTML in a message could write its own. */
const drawn = new WeakMap<Element, string>();

/** The reference `element` opens, when it is a link drawn at one. */
export function linkedReference(element: Element): string | undefined {
  return drawn.get(element);
}

/**
 * Draws each of the references `known` finds in the text of `article` as a
 * link, and those it finds no more as text. A link that holds is left in
 * place, for a selection over it to hold too.
 */
export function linkReferences(
  article: HTMLElement,
  known: TextReferences | null,
  growing: boolean,
): void {
  for (const link of article.querySelectorAll<HTMLAnchorElement>("a.ref")) {
    const reference = drawn.get(link);
    if (reference === undefined) continue;
    const found = known && stillFound(link, reference, known);
    if (found) entitle(link, reference, found);
    else unlink(link);
  }
  if (!known) return;
  for (const piece of pieces(article, growing)) {
    const { text, from, to, growing: unfinished } = piece;
    // From the last, so that the offsets of those before it still hold.
    for (const found of referencesIn(text, known, { from, to, growing: unfinished }).reverse()) {
      drawLink(piece, found);
    }
  }
}

function stillFound(
  link: Element,
  reference: string,
  known: TextReferences,
): FoundReference | undefined {
  const before = textBeside(link, "previousSibling");
  const to = before.length + reference.length;
  const text = before + reference + textBeside(link, "nextSibling");
  return referencesIn(text, known, { from: before.length, to }).find(
    (found) => found.from === before.length && found.to === to,
  );
}

function entitle(link: HTMLAnchorElement, reference: string, { title }: FoundReference): void {
  link.title = `Open ${title ?? reference}`;
}

function drawLink(piece: Piece, found: FoundReference): void {
  const written = piece.text.slice(found.from, found.to);
  const link = document.createElement("a");
  link.className = "ref";
  link.href = "#";
  drawn.set(link, written);
  entitle(link, written, found);
  wrap(piece, found.from, found.to, link);
}

function unlink(link: Element): void {
  const parent = link.parentNode;
  link.replaceWith(...link.childNodes);
  parent?.normalize();
}
