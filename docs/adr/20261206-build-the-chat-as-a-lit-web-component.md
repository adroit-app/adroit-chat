# Build the Chat as a Lit web component

Status: Accepted

## Context

The Chat runs in a browser, in a desktop window that embeds a webview, and
inside Adroit as one of its components. Each host has its own framework, or
none. A transcript changes many times a second while an agent streams, so
whatever draws it must update the page in place rather than rebuild it.

## Decision

The Chat is one custom element, `<adroit-chat>`, written with Lit. Lit
compiles to standard custom elements and patches the page in place from
templates. With the directives the Chat uses it weighs about 11 kB gzipped
(32 kB minified), against about 2 MB for the Markdown renderer's
WebAssembly.

## Alternatives considered

- Plain custom elements with no library. Lighter by those 11 kB, but every
  part of the transcript would need its own code to patch the page as it
  streams, which is what Lit already does.
- SolidJS, the default for the owner's TypeScript projects. Its components
  do not run as custom elements without a wrapper, and a host using another
  framework would carry Solid's runtime and its rules for reactivity.
- React or Vue, compiled to custom elements. Heavier runtimes for the same
  result.

## Consequences

- Any host places the Chat with an element and a property; no framework of
  the host's is needed.
- The Chat's styles live in its shadow root and cannot leak out.
