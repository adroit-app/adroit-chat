# The prompt input

The Chat takes the text of a prompt from an input: its built-in one, or
another the host gives it in `promptInput`. Whatever the input, the
prompt is made the same way — completion and its list, mention tokens,
images, recall, the keys and sending are the Chat's — so the user gets the
same prompt from each. With `promptInput` unset the Chat uses its built-in
input.

## What an input does

An input, `PromptInput` from `@adroit-app/chat-ui`, holds the text and the
caret, and:

| Member | What it does |
| --- | --- |
| `element` | The element the Chat puts in the composer, where the text is written |
| `field` | The element within `element` that takes the focus and the keys, which the Chat ties to its completion list |
| `state` | The text; the caret as an offset into it, and the anchor, the selection's other end (the caret again with nothing selected), both in UTF-16 code units; and whether the user is inserting text there now |
| `prompt-change` | An event, a `PromptChangeEvent` with the new `state`, the input dispatches whenever the user changes the text or moves the caret; the Chat's own `set` and `replace` need not dispatch it |
| `prompt-closed` | An event the input dispatches once it can no longer be written in; the Chat then goes back to its built-in input |
| `set(text, caret?)` | Replaces the text, the caret at `caret` or at the end |
| `replace(from, to, text)` | Replaces that range with `text`, the caret after it |
| `marks(ranges)` | Draws those ranges of the text as mention tokens, until the next call; one with `opens` opens what that names when clicked |
| `prompt-open` | An event, a `PromptOpenEvent` with the range's text as `reference`, the input dispatches when the user clicks such a range with no modifier key; an input that cannot tell never does |
| `hint(text)` | Draws `text` faintly after the text, or nothing for `null`; it is never written into the text |
| `placeholder(text)` | Shows `text` while the text is empty |
| `editable(state)` | `"editable"`, `"readonly"` while what the prompt mentions is read, or `"disabled"` with no session |
| `focus()` | Takes the focus |
| `styles` | Optional style sheets the Chat adds to its own, for the element |

An input does not send, complete, attach or recall: the keys for those
reach the Chat first. The Chat listens to `keydown` and `paste` on
`element` before the input does, and an event it acts on is prevented,
which the input leaves alone. While the user is not inserting text, as in
Neovim's normal mode, the Chat acts only on the send and stop keys.
An image pasted into the input is attached; pasted text is the input's.

## The built-in input

A text area that grows with its text up to a height, with the tokens drawn
under the text and the hint after it.

## Neovim

`@adroit-app/chat-ui/prompt-neovim` gives `neovimPrompt(link, options)`,
an input whose text is edited in Neovim, `nvim --embed`, that runs beside
the page's window. It resolves once Neovim is open, and fails when it
cannot start, so the host keeps the built-in input. The input draws the
screen Neovim draws, sends it the keys and the text typed and composed in
it, the text an input method commits once and none of the keys that
compose or confirm it, and grows with the text up to `options.rows` lines. Its cursor
shows only while it has the focus, as a text area's does. A character
pressed with Command is not sent: it stays the key of the host's menu or the
system, such as zoom or paste, so a mapping of one in the configuration
never runs. The host's Undo and Redo do nothing to the text; undoing is
Neovim's. `link`, a `NeovimLink`, is how the host carries the page's requests and relays the
notices below: `ask(request)` answers a request, and `listen(handler)`
hears every notice for the page until the function it returns is called.
Besides an input's members it has `close()`, which closes Neovim and
answers the text it held, and `background(background)`.

Neovim starts with the user's own configuration under `NVIM_APPNAME`
(`adroit-chat-prompt` unless the host names another), after defaults that
suit a prompt: no status line, no command line height, wrapping, and
insert mode on entering. The tokens are drawn with the
`AdroitChatToken` highlight group and the hint with `AdroitChatHint`,
which a configuration can change. A token that opens something opens on a
click where Neovim draws it whole on one line of its screen.

The `adroit-chat` crate runs Neovim with its `neovim` feature:
`neovim::Editors` answers the page's requests and gives what each editor
draws and how its text changed, for the host to relay to the page that
opened it. The page and the host speak in JSON:

| Request | Fields | Answer |
| --- | --- | --- |
| `open` | `editor`, `text`, `caret` (optional, the end of the text by default), `columns`, `rows`, `background` (`light` or `dark`, optional) | nothing, once Neovim is open; an editor already open under that name is closed first |
| `keys` | `editor`, `keys` in Neovim's key notation | nothing; refused over 4096 bytes |
| `paste` | `editor`, `text` | nothing |
| `resize` | `editor`, `columns`, `rows` | nothing |
| `set` | `editor`, `text`, `caret` (optional) | nothing |
| `replace` | `editor`, `from`, `to`, `text` | nothing |
| `marks` | `editor`, `ranges`, each `from` and `to` | nothing |
| `hint` | `editor`, `text` or `null` | nothing |
| `background` | `editor`, `background` | nothing |
| `close` | `editor` | `text`, the text it held |

Offsets are UTF-16 code units into the text, as the page counts them.
What the host relays to the page is one JSON object each, `notice` naming
it, beside the `editor` it is for and its fields:

| Notice | Fields |
| --- | --- |
| `draw` | the screen: `lines`, each a `text`, its `cells` as Neovim filled them (the second cell of a wide character empty) and its styled `runs`; the `cursor` cell; the `mode`; Neovim's `popup`, `cmdline` and `message` while shown |
| `changed` | `text`, `caret`, `anchor` and `inserting`, after every change to the text, the caret or the selection, the host's edits included |
| `closed` | nothing more: Neovim ended, as `:q` ends it, and the editor is gone |
