import { describe, expect, test } from "vitest";
import { referencesIn, type TextReferences } from "./references.ts";

/** A host that knows `#k2m4` where it stands as a word. */
const known: TextReferences = {
  find: (text) =>
    [...text.matchAll(/(?<![A-Za-z0-9])#k2m4(?![A-Za-z0-9])/g)].map((found) => ({
      from: found.index,
      to: found.index + found[0].length,
      title: "Fix the login",
    })),
  open: () => {},
};

describe("the references a host knows in a text", () => {
  test("are where the host finds them, with what it calls them", () => {
    expect(referencesIn("ask #k2m4, not #zzzz", known)).toEqual([
      { from: 4, to: 9, title: "Fix the login" },
    ]);
  });

  test("are only those within the part looked in, what is around it cutting words off", () => {
    expect(referencesIn("a#k2m4", known, { from: 1 })).toEqual([]);
    expect(referencesIn("#k2m4s", known, { to: 5 })).toEqual([]);
    expect(referencesIn("#k2m4 #k2m4", known, { from: 5 })).toMatchObject([{ from: 6, to: 11 }]);
  });

  test("leave out one at the end of a text still growing, which may be cut short", () => {
    expect(referencesIn("ask #k2m4", known, { growing: true })).toEqual([]);
    expect(referencesIn("ask #k2m4 ", known, { growing: true })).toHaveLength(1);
  });

  test("leave out what overlaps the one before, is empty, or is past the text", () => {
    const wrong: TextReferences = {
      find: () => [
        { from: 0, to: 3 },
        { from: 2, to: 4 },
        { from: 4, to: 4 },
        { from: 5, to: 9 },
      ],
      open: () => {},
    };

    expect(referencesIn("abcdef", wrong)).toEqual([{ from: 0, to: 3 }]);
  });
});
