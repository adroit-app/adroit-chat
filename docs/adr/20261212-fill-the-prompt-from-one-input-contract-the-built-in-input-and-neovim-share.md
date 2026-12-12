# Fill the prompt from one input contract the built-in input and Neovim share

Status: Accepted

## Context

The Chat's composer did everything in one place: the text, completion,
mention tokens, images, recall and sending all worked on its own textarea.
A host could put an input of its own in a slot, but the slot replaced the
whole composer, so an input there got none of it. Adroit's Neovim prompt
sat in that slot, and could not attach an image, show a mention as a token
or complete from the Chat's list.

## Decision

The Chat keeps everything a prompt is made of — completion and its list,
mention tokens, images, recall, the keys and sending — and takes only the
text from an input behind one contract: the input holds the text and the
caret, tells the Chat as they change, applies the edits the Chat asks for,
and draws the tokens and the hint the Chat gives it. The Chat sees the keys
and the pastes in the input before the input does.

The built-in input and a Neovim input both fill that contract and are
built in. Neovim runs beside the page's window, where the user is; the
`adroit-chat` crate runs it behind a feature, and the page draws what it
shows.

## Alternatives considered

- Keep the slot, and give a slotted input the Chat's parts to call. Each
  input would wire them up again, and one that did not would lack them.
- Let each input draw its own completion list and tokens. Neovim's would
  look and behave unlike the built-in one, which is what this avoids.
- Load inputs as plugins: separate processes, WebAssembly or dynamic
  libraries. Only the built-in input and Neovim are wanted, and Neovim has
  to start a process, which WebAssembly cannot.

## Consequences

- A prompt from Neovim carries images, tokens and completion as one from
  the built-in input does.
- The `composer` slot is gone; a host chooses the input instead.
- An input that cannot report its caret or apply an edit cannot be one.
- A host that shows Neovim serves its requests and relays what it draws,
  as `docs/spec/prompt.md` says.
