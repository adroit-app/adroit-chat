# `<adroit-chat>`

The Chat shows one ACP session and lets the user prompt it. A host places
the element, gives it a connection, and may set how it renders.

## What a host gives it

| Property | Attribute | What it is |
| --- | --- | --- |
| `connection` | — | The session: a `ChatConnection` (ACP v2 terms), or `fromV1(v1Connection)` for an agent that speaks v1 |
| `theme` | `theme` | `light` or `dark`; the system's when unset |
| `markdown` | — | How Markdown is rendered, over the safe defaults |
| `toolRenderer` | — | How each tool call's input and output are drawn, over the defaults |
| `cwd` | `cwd` | The directory relative paths in the agent's Markdown start from |
| `startedWith` | — | The model and mode the host started the agent with, `{ model, mode }`, which the composer shows read only where the agent offers no choice of them |
| `files` | — | The host's files, for a policy that reads local images, and why one it was asked for was not read |
| `imageBaseUrl` | `image-base-url` | Where the host serves local images, for a policy that defers them |
| `openTools` | `open-tools` | Tool calls start opened |
| `keymap` | — | The composer's keys for sending, a new line, sending now and stopping, over the defaults |
| `draft` | — | The unfinished text in the composer, readable and writable by the host |
| `promptInput` | — | The input the prompt's text is written in, the built-in one when unset |
| `foldThinking` | `fold-thinking` | Thinking starts folded to its header |
| `toolWrap` | `tool-wrap` | `wrap` (the default) or `scroll`: how long lines in a tool's box start; each section switches with its own button |
| `fontScale` | `font-scale` | How large text is drawn, and the spacing that goes with it: 1 as designed; unset, the page's `--adroit-chat-font-scale` CSS property says, 1 when it does not |
| `imageMaxDimension` | `image-max-dimension` | The longest side, in pixels, an attached image is sent at |
| `pickImages` | — | Lets the user choose images to attach, as the host's own dialog |
| `openImage` | — | Shows an image the user clicked, as the host's own viewer |
| `imageActions` | — | What the host does with an image the Chat shows over itself: opens it in the system's app, shows it in the file manager, offers it to the share sheet, copies it or its path, moves it to a window of its own |
| `references` | — | What the host opens by its name in a message or the prompt (see [Opening what the host knows by name](#opening-what-the-host-knows-by-name)) |
| `openPeer` | — | Goes to another session, `(peer) => void`, from a message to or from it (see [Messages between sessions](#messages-between-sessions)) |
| `promptContext` | — | The context each prompt the user sends goes with, `(prompt) => string[]`: text the agent reads with the prompt that is never the user's message |

`send(text, { images })` sends a prompt, with any images, as the composer
does. One sent while the agent works asks to go `next`: into the work under
way, at its next step, where the agent takes one in during a turn, and
otherwise when the turn ends.
`stop()` stops the work running, as the stop key does, and answers the
session's own open permission asks as cancelled; a subagent's are left to
it.

```ts
interface ChatConnection {
  readonly sessionId: string;
  readonly abilities?: { withdraw?: boolean; delivery?: Delivering; context?: boolean };
  prompt(request: { prompt: ContentBlock[]; idempotencyKey: string; delivery?: Delivery; context?: string[] }): Promise<{ messageId: string }>;
  cancel(): Promise<void>;
  withdraw?(idempotencyKey: string): Promise<boolean>;
  deliver?(idempotencyKey: string, delivery: Delivery): Promise<"changed" | "taken" | "kept" | "absent">;
  setConfigOption?(configId: string, value: string | boolean): Promise<SessionConfigOption[]>;
  readContext?(): Promise<ContextBreakdown>;
  readonly mcp?: {
    list(): Promise<McpServer[]>;
    change(server: string, change: McpChange): Promise<{ signInUrl?: string }>;
  };
  earlier?(): Promise<{ updates: UpdateSessionNotification[]; more: boolean }>;
  connect(client: ChatClient): () => void;
}

interface ChatClient {
  sessionUpdate(notification: UpdateSessionNotification): void;
  requestPermission(request: RequestPermissionRequest, signal?: AbortSignal): Promise<RequestPermissionResponse>;
  createElicitation(request: CreateElicitationRequest, signal?: AbortSignal): Promise<CreateElicitationResponse>;
  closed?(error: string | null): void;
  queueChanged?(queue: { idempotencyKey: string; delivery: Delivery }[]): void;
  activityChanged?(activity: Activity | null): void;
}

type Delivery = "now" | "next" | "later";

// What the agent does that no message or tool call tells of yet. Times are ms
// since the epoch; `kind` is ACP's kind of the tool, `name` the agent's own
// name for it, and `lines` how many it has written of the tool's input.
type Activity =
  | { type: "thinking"; startedAt: number; tokens?: number }
  | { type: "tool_input"; name: string; kind: ToolKind; path?: string; lines?: number; startedAt: number };

// What the agent makes of each delivery, and whether it gives back a prompt
// it was given (`now` or `next`), as acp-adapter's initialize says.
interface Delivering { now: Delivery; next: Delivery; recall: boolean }

// What fills the context window. `reserved` room is kept from use, as for
// compacting; a `deferred` part is outside the window until it is needed.
interface ContextBreakdown { model?: string; used: number; size: number; parts: ContextPart[] }
interface ContextPart {
  name: string;
  tokens: number;
  kind: "used" | "free" | "reserved" | "deferred";
  items?: { name: string; source?: string; tokens: number }[];
}

// An MCP server of the agent's, and a change to one. `actions` are the
// changes offered for it as it stands.
interface McpServer {
  name: string;
  status: "connected" | "connecting" | "needs_sign_in" | "failed" | "disabled" | "unknown";
  error?: string;
  scope?: string;
  transport?: string;
  tools?: string[];
  actions?: ("enable" | "disable" | "reconnect" | "sign_in" | "sign_out")[];
}
type McpChange =
  | { action: "enable" | "disable" | "reconnect" | "sign_in" | "sign_out" }
  | { action: "finish_sign_in"; callbackUrl: string };
```

A connection that knows how the agent holds each queued prompt tells the
Chat through `queueChanged`, every time it changes.

A connection that knows what the agent does between the lines it writes
tells it through `activityChanged`, as acp-adapter tells it of the session
in `_acp-adapter/session/activity`. Each call tells the whole of it in place
of the one before, and `null` that it is over. It belongs to the turn under
way: it ends with that turn, told so or not, and one told while no turn runs
is not kept. A type the Chat does not know is taken as nothing told. It is
no part of the session's history, so a replay does not tell it; a connection
that takes up a turn under way tells it as it stands once the replay is done.

A prompt's context is what the host has the agent read with it, such as a
reminder or the state of the host, apart from what the user wrote. The
Chat asks `promptContext` for it once for each prompt sent, by the composer,
`send` or otherwise, and only where the connection says the agent is given
context (`abilities.context`); otherwise it is never asked and nothing is
sent. The prompt goes with the context in `context`, and keeps it when it
is held, queued, sent again after a failure or after signing in. The
context is never shown: not in the user's message, not among the held
prompts. `fromV1` and the adroit-chat window's connection send it to
acp-adapter as `_meta.acpAdapter.context`, and say the agent is given
context when acp-adapter's `initialize` advertises it. The controller
takes the same function as its `promptContext`.

A host that tells only the latest part of a session through `connect`
may hold its earlier history and give it through `earlier`: each call
tells the next older run of the session's updates, in the order the agent
told them, and whether anything older is left. The Chat asks for it only
as the user reads back to the first row, one call at a time, and never
again once nothing older is left. What it tells is shown as if it had
been told first: a message, tool call or plan it began and what was told
later continued is one, where it began. A connection without `earlier` is
taken to have told the whole session.

A connection may pass a signal with an ask and abort it once the agent no
longer waits on it: when the agent cancels the request, or another client
of the session answered it. The Chat then closes the ask without the
user's answer, and answers as ACP answers a cancelled request: the
`cancelled` outcome, or the `cancel` action. An ask whose signal is
already aborted is never shown.

A connection calls `closed` when the agent side has gone and nothing more
will come: the Chat cancels what the agent asked, ends the turn running as
failed, with the error when there is one, and shows no other work as running
any more. A connection may call it
again, after updates it held back while signing in, so that a Chat whose
sign-in failed is still left closed.

The types are those of `@agentclientprotocol/sdk/experimental/v2/unstable`.
For v1, `V1Connection` takes the v1 SDK's types and, when the agent side is
acp-adapter, its `queue.remove` and the `queueChanged` and `activityChanged`
notifications.

## Keys

By default Enter writes a new line, Ctrl+Enter sends, Ctrl+Shift+Enter sends
now, stopping the work running, and Ctrl+C stops it unless text is selected,
which it then copies; on macOS Cmd sends as Ctrl does. Escape only closes
and leaves: a completion list, an ask's text field. `keymap` changes any of these for the composer, as
chords such as `Enter` or `Mod+Shift+Enter` (`Mod` is Cmd on macOS and Ctrl
elsewhere); `effectiveKeymap` is the keymap in effect, and the composer's empty
text names the send key, and each button its own key in its tooltip.
On a device worked by touch alone the Chat names no keys, though they work
with a keyboard attached.

Ctrl+P recalls an earlier recorded user prompt and Ctrl+N a later one, in
conversation order. Going forward
past the latest returns to the unfinished text from before recalling. Typing
into a recalled prompt makes that edit the unfinished text for the next
recall. An open completion list keeps these keys for its own selection.
The `previousPrompt` and `nextPrompt` keymap actions change the recall keys;
omitting those actions from a complete older keymap remains supported.

The host can retain the composer's text with `draft`. A change dispatches
`draft-change` with `{ text }`, including typing, accepting a completion,
recalling a prompt, a host replacement and clearing after sending. The host
owns persistence; the Chat itself stores nothing outside its element.
Replacing the text cancels any unfinished mention resolution so it cannot
later send the text that was replaced. Recalled prompts carry text alone;
they do not recreate images or file attachments from the old prompt.

## The session around it

The Chat draws the conversation, not the session around it: its title,
the agent, how its work stands, the account and what it has used are the
host's to draw. Only what the next prompt goes out with sits in the
composer: the settings the agent offers to pick and how full the context
window is. `controller` holds the session's state
as the Chat sees it, to `subscribe` to; `controller-change` is
dispatched when a new connection replaces it. chat-core reads that state
as the Chat would: the model, effort and mode the session runs with
(`sessionSettings`, with what the host started it with standing in; and
`settingPicks`, the mode, model and effort the agent offers to change), how
its work stands (`turnStatus`), what runs in the background
(`backgroundLines`), what the last turn used (`turnUsage`),
and how full the context window is (`contextShare`, `contextFill`,
`money`). When the
connection offers `setConfigOption`, the controller changes a setting
(`setConfigOption`) one at a time, whether a turn runs or not, and keeps
why the last change did not take until `dismissConfigError` or the next
change. `<adroit-error-details>` shows such an error whole, its code, message
and data, the way the Chat shows the errors it opens.

The session's title, `sessionTitle`, is the name the user gave it here,
else the agent's title (`session_info_update`), following it as it
changes, else the first line of the first prompt; only a session where
nothing has been said is "New session". `title-change` is dispatched
whenever it changes. `rename(title)` renames the session: through the
agent as `session/set_title` when the connection offers `setTitle`,
otherwise by a cancelable `rename-session` event carrying the name for
the host to keep. `sessionTitle` is the new name either way, until the
agent reports a title after it.

## The composer

The built-in composer is one card: what is attached, the text, and a
toolbar. While a turn runs, or the prompt's mentions are being read, a stop button
stops them as `stop()` does; while a turn runs, the send button stays beside
it only when there is something to send. Otherwise the
send button stands alone, disabled with nothing to send. An ask or a
sign-in that takes the composer's place takes the same card.

However narrow the Chat and however large its text, as on a phone, every
control of the toolbar stays inside the card and within reach, on further
rows where one has no room, and a list it opens stays on the screen.

Beside the attach button, the toolbar shows the session's mode, model and
effort, the value each has now: picked where the agent offers it as a config
option, and otherwise, where the host started the agent with one
(`startedWith`), read only, with no chevron and nothing to open. A pick opens a list of the agent's choices in place,
reached with Tab and worked with the arrow keys, Enter and Escape, which
closes it and leaves focus on the pick. A choice changes the setting
through the controller, whether a turn runs or not; the pick shows the
value chosen until the agent answers. A change the agent refuses, or that
fails, leaves the setting as it was, and a line over the text says why,
with the whole error behind Details, until it is dismissed or another
change is made. Without `setConfigOption` the picks show their values and
cannot be opened.

Beside the send button, a ring and a percentage say how full the context
window is, as the agent last reported it (`usage_update`), the ring alone
where there is little room; nothing shows until it has.

Where the connection offers `readContext`, pressing the ring opens what
fills the window over the composer: a picture of the window, and each part
with its tokens and its share, such as the system prompt, the tools, the
memory files and the messages. A part the agent itemizes opens to its
items. What is kept from use is told apart from what is free, and what is
outside the window until needed is listed on its own. Each opening reads it
anew, whether a turn runs or not, with the last reading shown meanwhile; a
reading that fails says why and can be tried again. Escape closes it, as
does moving focus elsewhere. `/context` opens the same, also before the
agent has reported how full the window is.

Where the connection offers `mcp`, `/mcp` opens the agent's MCP servers over
the composer, whether a turn runs or not: each with how it stands, where it
is configured, its tools and why it failed. The changes the agent offers for
a server are made in place, one at a time, and one it refuses says why. A
sign-in gives a page to open, which goes to the host as a web link does when
the user presses it; any address but a web page is refused. The list follows
by itself while a server connects or is signed in to. A browser that cannot
open the page a sign-in ends at, as one on another machine than the agent,
shows its address: pasted into the panel, it ends the sign-in. Escape closes
the panel, as does moving focus elsewhere in the window; leaving for the
browser does not.

When the agent suggests the prompt the user may send next
(`prompt_suggestions_update`), the empty composer shows its most likely
one faintly where the placeholder was, cut to the field's height, and
describes it to a screen reader. Tab, or the right arrow, writes it
as the draft, to send or change as any draft; nothing sends it unasked, so
the send key on an empty composer still sends nothing. It leaves when the
agent withdraws it, a prompt is sent, work starts or is stopped, and is
not shown while anything is written. A suggestion that carries more than
text is not shown. The controller's state holds it as `suggestion`, and
`suggestionText` reads the text the composer would offer.

## The prompt input

The text of a prompt is written in an input: the built-in one, or one the
host gives in `promptInput`, as [the prompt input](prompt.md) describes.
Completion, tokens, images, recall, the keys and sending are the Chat's
whatever the input, so each gives the same prompt. An input given takes the
draft as it stands; the host keeps the input, and the Chat lets go of the
one before. The held prompts, the asks and the plan stay where they are.
When the given input closes, the Chat clears `promptInput` and goes back to
the built-in input, which takes the draft, and the focus if the closed
input had it, and dispatches `prompt-input-closed` with `{ input }`, the
input that closed.

How the session stands is readable on the element, for a host to draw
beside its input, and `input-state-change` is dispatched whenever any of
it changes:

| Property | What it is |
| --- | --- |
| `working` | The agent works in the foreground, or waits on the user |
| `commands` | The slash commands the agent offers |

`focusInput()` and `focusTranscript()` move the focus between the input and
the transcript.

A host that binds keys of its own scrolls the transcript with them:
`scrollTranscript(amount, direction)` moves it by a `"line"`, a `"half"` of
its view or a `"page"`, down for `1` and up for `-1`, and `scrollToStart()`
and `scrollToEnd()` take it to either end. They move it as the reader's own
scrolling does: away from the end the newest output is no longer kept in
view, and back at the end it is again.

A host that lists what a conversation holds shows where one of it is:
`showEntry(id)` takes the transcript to a message, a tool call or a subagent
by its id, opening a compaction that folds it, and resolves `false` when the
history told so far does not hold it. `showSubagent(sessionId)` opens a
subagent's transcript and `showTerminal(terminalId)` a shell's output, as a
click on their rows does. `promptInView` is the prompt whose part of the
conversation is being read, and a `prompt-in-view-change` event tells that it
is another.

### The transcript's keys

The focused transcript takes Vim's keys. A cursor, shown only while the
transcript has the focus, sits on one item: a message, a tool call, a
thought, a notice. The keys move it, scrolling it into view. They reach the
whole conversation, the rows not drawn yet among it, and a search keeps up
with what comes in while it is open.

| Keys | What they do |
| --- | --- |
| `j` `k`, ↓ ↑ | The next or the previous item, reading on a few lines at a time through one longer than the view shows |
| `gg`, `G` | The first item; the last, where the newest output is followed again |
| Ctrl+`d` Ctrl+`u`, Ctrl+`f` Ctrl+`b`, Ctrl+`e` Ctrl+`y` | Scroll half a page, a page, a line, keeping the cursor in view |
| `zz` `zt` `zb` | Put the cursor item at the center, the top, the bottom of the view |
| `]]` `[[` | The user's next or previous prompt |
| `/` `?` | Search down or up; Enter goes to the match and highlights every one |
| `n` `N` | The next match, the previous one |
| Enter, `l`, `zo` | Open what the item folds, or show its image |
| `h`, `zc` | Fold it |
| `za` | Open or fold it |
| `zR` `zM` | Open or fold every item |
| `yy` | Copy the item: a message as Markdown, a tool call as its command and output |
| `V` | Select whole items from the cursor; `j` `k` extend it, `y` copies them all |
| `i` `a` `o` `I` `A` | Go to the input |
| `q`, Escape | End the selection, or else clear the search, or else leave the cursor and follow the newest output |

Keys it does not take, Ctrl+Q among them, reach the host. An ask in the
transcript keeps its own keys, and selecting text with the mouse works as
before. With `transcriptKeys` set to `false` the transcript takes none of
these keys; `transcript` does the same for a host that binds its own:
`move(n)`, `first()`, `last()`, `scroll()`, `place()`, `prompt()`,
`search(query)`, `next()`, `clearSearch()`, `open()`, `fold()`, `toggle()`,
`openAll()`, `foldAll()`, `select()`, `yank()` and `leave()`.

## The host's card

A host can draw its own content in the composer's place, for a session
that takes no prompts: an element it appends to `<adroit-chat>` with
`slot="composer"` is drawn there instead of the composer, under the held
prompts and the plan, and is hidden as the composer is while an ask or a
sign-in takes the place. `focusInput()` moves the focus to that element when
no ask is shown, and the keys pressed in it are its own: the Chat acts on
none of them. Taking the element out brings the composer back, with the
draft it held.

A host can also draw its own content in a conversation where nothing is
said yet, such as where a session it starts from its first prompt will
start: an element it appends with `slot="empty"` is drawn there instead of
what the Chat says of an empty conversation, above the composer, until
something is said. A prompt not yet taken in, such as a first prompt the
host could not start the session with, is drawn under it.

## Completion

A word the composer's caret is in that starts, at the start of a line or
after whitespace, with a provider's trigger is completed from the
providers of that trigger: a list over the composer, filtered as the user types, moved
through with the arrow keys or Ctrl+N and Ctrl+P, taken with Tab or Enter
and closed with Escape; the mouse works too. Taking an item writes it in
the place of what was typed, with a space after; taking a folder goes on
completing inside it.

```ts
interface CompletionProvider {
  trigger: string | RegExp;
  prefix?: string; // the kind it answers: "s" answers "#s:"
  complete(query: string, context: { signal: AbortSignal }):
    CompletionItem[] | Promise<CompletionItem[]> | AsyncIterable<CompletionItem[]>;
  resolve?(item: CompletionItem, context: { signal: AbortSignal }):
    ContentBlock | ContentBlock[] | Promise<ContentBlock | ContentBlock[]>;
}

interface CompletionItem {
  label: string;
  insertText: string; // the trigger included
  detail?: string;
  kind: "command" | "skill" | "file" | "directory" | string;
  hint?: string;
  uri?: string;
}
```

The Chat's own provider completes `/` with the agent's commands
(`available_commands_update`), skills among them as acp-adapter sends
them, a command's input hint listed beside its name. Accepting a command
writes its name and a space, never the hint: the hint shows faint after
it until something is written there. An empty list says
whether the agent has sent no commands yet or none match.

The Chat runs `/context` itself where the connection offers `readContext`,
and `/mcp` where it offers `mcp`: they are never sent to the agent, and stand
in place of an agent's command of the same name.

A host adds commands it runs itself with `hostCommands`, in the agent's
command shape: `/` offers them before the others, in place of an agent's
or the Chat's command of the same name. A prompt that is one of them, its name and what
is written after it, is never sent to the agent: the composer is emptied
and `host-command` is dispatched with `{ name, input }`.

A host adds its own completions with `completionProviders`; `@` paths come only from a host, since the
Chat reads no files itself. A provider is asked once typing settles, and a
query typing has passed is aborted through its signal and its answer never
shown; a provider may stream its items. `complete(trigger, query)` asks the
same providers for a host that shows them its own way.

Several providers may share a trigger, each answering one kind: every one
of them is asked, and their items are listed together, grouped by kind. A
provider that declares a `prefix` is asked alone once the query starts with
the prefix and a colon (`#s:` for `prefix: "s"`), with what follows the
colon; after the bare trigger every provider is asked, and each item shows
its kind.

An item taken from a completion is sent as written, `@path` or
`#s:fix-login` in the text, and, while it is still written there, with what
it stands for after it: what its provider's `resolve` returns, such as an
embedded `resource` with a session's transcript, or else, when the item
names a `uri`, a `resource_link`; a link to a PNG, JPEG, GIF or WebP
file, by its extension, carries that image type. `resolve` is called when
the prompt is sent, never while completing.

An accepted item still written in the composer is drawn as a token, and
Backspace or Delete that reaches into it takes the whole token out. An
accepted item edited inside, or run into the text around it, is plain text
again and is not sent as a mention.

While mentions are being read the composer says so, keeps the text as it
is, and Stop, or the stop key, stops the reading. A read that fails, takes
longer than `RESOLVE_TIMEOUT_MS`, or brings more in all than
`RESOLVED_MAX_BYTES` leaves the prompt unsent: the text stays in the
composer and the reason shows above it, so the user can take the mention
out or send again. A read stopped, by the user, by the session closing or
by the Chat leaving the page, is aborted through its signal and leaves the
text unsent too, without a reason.

The links and resources under a sent message are labelled as the mention
was written, `#s:fix-login` or `@src/main.ts`.

## Opening files and links

The Chat never opens a file or navigates. What the user clicks, or presses
Enter on, goes to the host:

- a path in a tool call's box, a changed file's name, an `@path` the user
  wrote, a link in Markdown whose target is a file (relative, absolute or
  `file://`), and, unless `linkifyPaths` is false, inline code in a reply
  that names a file under the session's folder and an absolute path written
  in a reply, in its text or its code blocks (see below): an `open-location` event,
  or `openLocation(location)`, with the path as written (a Markdown link's
  percent-decoded: `My%20Notes.md` is `My Notes.md`; an `@../path` sent with
  its file is that file's own path), `absolutePath`
  resolved against `cwd` when it can be, `line` and `column` when known,
  `source` (`tool`, `diff`, `mention`, `link` or `code`; an absolute path
  written in text is a `link`) and `toolCallId`;
- a web or mail link: an `open-link` event, or `openLink(url)`.

Both events bubble out of the element and can be cancelled; a handler
that returns true, or cancels the event, has handled it. Unhandled, nothing
happens. Paths are drawn as links only when the host opens files: it sets
`openLocation`, or says it listens with `openLocationEnabled`.

A host that can look at the session's files may also give a `fileFinder`:
which paths exist, and which files under the session's folder end with a
path. With one, a relative path the user clicks is resolved before it goes
to the host, since agents write a file's bare name (`controller.ts:42`), or
a path relative to a worktree below the session's folder. It names the
files the session's tool calls read, edited or moved that end with it, most
recent first, even when the session's folder holds a file at that path;
failing those, the path under the folder the agent's tools last ran in, or
under the session's folder, when it exists there; failing that, the files
the finder finds under the session's folder. One file goes to the host as
`absolutePath`, with the path as written, line and column kept. Several
are offered in a menu at the path, by their paths from the session's
folder, to choose from with the pointer or the keys. None is said beside
the path for a moment. An absolute path, and every path without a finder,
goes to the host as written.

A fragment at the end of a Markdown link is not part of the file's name:
`notes.md#part` opens `notes.md`, and `main.rs#L10` opens `main.rs` with
`line` 10. With a finder, a file whose name does hold the `#` is opened
instead when it is there.

With a finder, an absolute path written in a reply, in text, in inline
code or in a code block, is a link when the finder says it is there, inside
or outside the session's folder. Spaces and Japanese may be part of it: it
is as long as the longest path that is there, and what follows it in the
sentence stays text. A path in a code block is one link however the
highlighter colours its parts, and stays one once the block is coloured.
The links come in once the finder has answered, and moving nothing;
a path not there yet is looked for again when the turn ends. What the
finder does not find, or fails to answer, stays text. URLs and
the text of other links are left alone, and a Windows share
(`\\server\share`) is never looked for, since asking would sign in to the
server it names.

## Opening what the host knows by name

A host may know things by names a text can hold, such as another session by
its code, `#k2m4`. It gives them in `references`:

```ts
interface TextReferences {
  find(text: string): readonly { from: number; to: number; title?: string }[];
  open(reference: string): void;
}
```

What `find` finds in a message, the user's or the agent's, in text or in
inline code, is a link, and clicking it, or pressing Enter on it, asks the
host to `open` the name as written. The Chat shows `title` beside the
pointer. Code blocks and the text of other links are left alone, and a name
at the end of a reply still being written waits until what follows it shows
that it is whole. `find` is asked at every key and every word that streams
in, so it answers at once, from what the host holds.

In the draft, such a name is drawn as a token that opens on a plain click or
tap. A click with a modifier key, a double click after the first, and a
selection are the text's as ever. The name stays text the user wrote: it is
sent as written, and Backspace takes one character of it.

Giving another object in `references` has the messages and the draft looked
through again, so a host gives a new one when what it knows has changed, and
only then. A link that still holds stays in place. This needs neither
`openLocation` nor a finder.

## Images

When the agent takes images (ACP's prompt capabilities, the connection's
`promptCapabilities.image`), images can be attached to the next prompt:
with the composer's attach button (the host's `pickImages`, or the page's
file chooser without one), by dropping files on the Chat, which shows
where they go while they are dragged over it, and by pasting. PNG, JPEG,
GIF and WebP are taken; any other file is listed as refused, saying why,
until dismissed. An image larger than `imageMaxDimension` on its longer
side (1568 by default) is scaled down before it is sent. When the agent
takes no images, the attach button is turned off and says so, files dragged
over the Chat are told so, and an image dropped or pasted, or given to
`attach`, is not attached: the composer says for a few seconds that the
agent takes no images.

The attached images are shown under the text, each with its name and
size and a way to take it off, in one row that never grows past five
images: past that, the last place stands for the rest and opens a list of
them all, where each can be taken off too; Backspace in an empty text leaves
them. They are sent as ACP image content after the text, and
taken off once sent. `attachments`, `attach(files)`, `removeAttachment(id)`
and `clearAttachments()` reach them for the host, and `attachments-change`
says when they change; `send(text)` sends them as
the composer does, unless `images` are given.

Images in the agent's messages and in a tool's content are drawn as
thumbnails; those in the user's, as the composer lays them out, the last
place opening a list of them all. An image clicked there, an attached
one, one the Markdown policy let into a message, or a diagram drawn in one
goes to the host as an `open-image` event, or `openImage(image)`: its `data` and
`mimeType` (a diagram as SVG, in the colours it was drawn in), or its `src`,
with `path` when it is a local image the host serves, `name` when known and `source` (`attachment`, `message`, `tool` or
`markdown`). The event bubbles out of the element and can be cancelled,
as `open-location` can; unhandled, the Chat shows the image over itself, in the viewer below,
until Escape, its close button or a click beside it.

`<adroit-image-viewer>` shows one image on its own. It starts fitted, never
enlarged; the wheel or a pinch zooms about the pointer, a drag pans, two
fingers on a touch screen zoom about the point between them and pan with it, a
double click switches between fitted and its own size, and its buttons and
keys (+, -, 0, 1, with or without Cmd) do the same. It copies the image, as
the host's `actions.copyImage` does or else as PNG through the page's
clipboard, and its More menu offers what the host's `actions` do: open in
the system's app, show in the file manager, the share sheet, and the
image's path to copy when it has one. Those three need the image's file or
its bytes, so an image shown only by its address offers none of them. A
host whose `actions.local` is false says that an image's path is not a
file where the user is: the path is not offered to copy and does not count
as the image's file. Shown over the Chat, it has a button
to move the image to a window of its own when the host's
`actions.openInWindow` does. Where the viewer itself is narrow, as on a
phone, every control stays within reach and large enough for a finger,
copying and the move to a window from the More menu. Given the `images`
its image came with, as the Chat gives it a prompt's, it says which of them
it shows and steps through them with its buttons, the arrow keys or a strip
of them all; the host's `open-image` still carries the one image clicked.

## Asks

A permission request or a form the agent waits on takes the composer's
place, whatever its input, until it is answered: the question,
what it is about, and its options numbered, answered by their buttons or
their numbers, Enter taking the first. A permission that can be rejected
takes a reason too, which goes with the answer in `_meta.reason` and to the
agent as the next prompt. A form's number field takes what its schema
allows: fractions unless it asks for an integer, within its bounds. A form
scrolls when it is taller than the space it has. Several open asks are shown one at a time, with a way between them.

The composer's draft is kept while an ask is shown, and "Write a message
instead" shows the composer without answering. The transcript keeps a
trace, laid out as a tool's row: what the ask is about as its title, and
how it stands at the right. The tool call an open ask is about, or the
ask's own row, says it is waiting for you; an answered ask says how it was
answered, with the answers or the reason after the title; and an ask the
agent no longer waits on says it is no longer asked. An
answered form opens to the form as it was asked, read only: what was
entered in each field, and whether it was submitted, declined or
cancelled.

`openAsks` counts the asks waiting, `asking` says one is shown in the
composer's place, and both come with `input-state-change`.
`composeInstead()` shows the composer without answering, and
`composeInstead(false)` the ask again.

## Signing in

When the agent needs the user to sign in, its ways to sign in take the
composer's place, as asks do: when the session could not open for want of
it, and when a prompt fails for want of it. A way the agent handles is
signed in through the connection's `auth.authenticate`; a way that runs in
a terminal goes to the host's `terminalSignIn`, which runs it or gives back
a command for the user to run, and the user continues once it is done. A
turn that failed for want of sign-in is recorded as such, and once signed
in the prompt it failed on is offered again, sent under its own
idempotency key.

The ways to sign in also go when the sign-in came about without the Chat:
when the host calls the controller's `signedIn()`, as once the terminal it
opened has ended with the user signed in, and when the agent speaks, thinks
or uses a tool in a turn after the one that failed. A turn that only begins
does not count, since it may fail the same way. The same failure told again
does not ask again; another turn that fails for want of sign-in does. When
the agent goes on by itself, a prompt it had taken in is not offered again,
and one it had refused still is.

A way the agent marks with `api-key` in its `_meta` asks for an API key in
a password field, and the key goes to the agent with that one sign-in, as
`_meta["api-key"]`. The Chat never shows the key back, keeps it in no
state, and leaves it out of why a sign-in failed; the host is given it only
to pass on with the request.

A connection that offers sign-in carries `auth` (ACP's `authMethods` and
`authenticate`, given the request's `_meta` when there is one) and, when
the session could not open, `signInRequired`; its client hears
`authStatus`.

## Rendering policy

| Option | Values | Default |
| --- | --- | --- |
| `rawHtml` | `escape`, `filter`, `allow` | `escape` |
| `remoteImages` | `block`, `load` | `block` |
| `localImages` | `block`, `defer`, `inline` | `block` |
| `highlight` | `off`, `common`, `all` | `common` |
| `math` | boolean | off |
| `mermaid` | boolean | on |
| `svg` | boolean | on |
| `htmlEmbed` | boolean | off |

Punctuation is shown as it was typed: a double dash, straight quotes or three dots in a path, a command or a sentence are never replaced with a dash, curly quotes or an ellipsis. A fenced `svg` block is drawn as an image of its markup, never put in the page as markup, with a switch to its code. A blocked image is shown by its alt text, with why it is not shown and which option of the policy would show it. A local image the policy lets in but the host did not read is shown the same way, with the reason the host gives beside its `files`: nothing is at the path, the path is outside the folders the host reads images from, the file is larger than the host shows, the host is still reading it, or the read failed in the host's own words; given none, only that it could not be read, never which setting to change. A deferred image is asked for at `imageBaseUrl`, then `/`, then its absolute path, with `.` and `..` resolved, percent-encoded. Nothing is fetched to render a
message unless the host loosens the policy.

While a message streams in, a fenced block whose closing fence has not
arrived is not drawn yet: a diagram holds its place with a box saying it is
being drawn, and code is shown as plain text, uncoloured. Each is drawn
once, when its fence closes or the message ends, whatever it then holds.
A block already drawn stays as it is while the rest of the message
arrives. In a message that is not streaming, every block is drawn, its
fence closed or not.

## Tool calls

`toolRenderer` is shown each call — its ACP kind, title, status, content,
locations, raw input and output, and their text — and returns how its input
and output are drawn: `plain`, `code` in a language, `json`, `markdown`
(under the policy, with options over it), `diff`, labelled `fields`,
questions and their `answers`, a `group` of these, `none`, or an `element` the host built. A rendering that
takes text may bring its own in place of the part's.

The Chat's own presentation is `defaultToolRenderer`, a renderer like any
host's, built from per-kind renderers (`toolRenderers`) that a host can
compose with its own through `composeToolRenderers`. What a host's renderer
leaves out is drawn as `defaultToolRenderer` draws it, and the Chat with no
renderer set draws exactly as with `defaultToolRenderer` set. By default a
call is drawn by its kind and what its input carries:

- a command as shell, whatever the kind;
- an edit or a write as its file and its change, a diff; when the agent sent
  the change as ACP diff content, that diff alone, with no input of its own;
- a read, a search, a fetch, a move or a delete as their paths, line ranges,
  patterns, options and URLs in labelled rows;
- thinking and plans as their text;
- questions asked of the user (Claude Code's AskUserQuestion, by its
  `rawInput.questions`) as the form that asked them, read only: each
  question, its options with the chosen checked, what was written, and whether it was
  submitted; the row titled by the questions, with the answers after them
  and, at its right, whether they were answered, not answered or cancelled; the answers come from the call's
  `rawOutput.answers` or from the form the Chat answered for it;
- any other input as labelled rows when it is flat and JSON when it is not;
- what a read gave back as the file it read, by the file's name: code
  highlighted in its language, Markdown rendered, an SVG as its image,
  each with its code to switch to, and an image as the image, with any
  text the read gave beside it where it gave it; the line
  numbers the tool put before each line left out. A read of part of a
  file says which lines it holds, as those numbers say; its Markdown opens
  on its code and its SVG is only code, since a fragment rendered looks
  like the whole. A part whose lines carry no numbers, and a failed read,
  are drawn as any output is;
- a tool's text content as Markdown under the policy, as ACP says text
  is wherever it appears; an embedded resource as Markdown only when its
  type says so; raw output with no content as JSON when it parses and plain
  otherwise. Titles, labels and other plain-text fields are never Markdown.

### Progress

A tool call whose `_meta` carries `adroitChat.progress` is drawn as a
progress row in place of the plain one, and rewritten in place as updates
come. A host tells it with a tool call of its own, for work it follows on
the agent's behalf, such as a script that goes through many items:

```ts
// `_meta.adroitChat.progress` of a tool call, or of an update to one.
interface Progress {
  done: number;           // items that succeeded, a whole number
  failed: number;         // items that failed; done + failed are handled
  total: number | null;   // how many there are, above 0; null when not known
  now: string | null;     // what is being handled
  at: number;             // when the work last told of itself, ms since the epoch
  startedAt?: number;     // when it started, ms since the epoch
  failures?: string[];    // the names of what failed, as many as the host tells
  stopped?: boolean;      // it ended before all of it was handled
}
```

Each update carries the whole object: the last one holds, and nothing is
merged but `startedAt`, which holds once told. An object that does not read
as this is ignored, and a call that never had a readable one stays a plain
tool row. How the work ends is the call's own `status`: `completed`, or
`failed`, with `stopped` when it was cut short rather than ended with
failures. With `startedAt`, the row says how long the work took up to its
last `at`, in a replay too; without it, the row is timed as any other call.

- While it runs, the row shows how many items are handled of how many, how
  many of them failed, how long it has run, a bar, and what is being handled.
  Without a total it shows the count alone, and a bar that only says that
  it goes on.
- Where the width leaves the title too little room, the counts and the times
  go on a line below it.
- Once every item is handled the row is one line, with its count. One that
  ended with failures is marked failed. Opened, a row lists what failed.
- One that stopped, or was cut off by the connection closing, keeps its bar
  where it was, grey.
- When nothing new has been told for two minutes, the row stops moving and
  says for how long, until an update comes.
- While the row of work in progress is out of view, a line over the composer
  stands for it, in the list of work in the background. Pressing it goes to
  the row.
- Progress is told beside the agent's work. It never shows an idle session
  as working, is not one of a turn's tools, and does not count as the agent's
  answer to a prompt.

### Messages between sessions

A host whose sessions write to each other tells the Chat which prompts and
which tool calls are such messages, in `_meta.adroitChat.message` of a
`user_message` or `user_message_chunk`, of a tool call, or of an update to
one:

```ts
interface PeerMessage {
  direction: "in" | "out";                          // received, or sent
  peer: { id: string; code: string; name: string | null }; // the other session; its code without "#"
  text: string;                                     // what was said, as Markdown
  label?: string;                                   // what kind of message it is, such as "Finished"
  state?: "asks" | "quiet" | "failed" | "queued";
  words?: true;                                     // the user's own words, which the peer passed on
}
```

Each update carries the whole object, and the last one holds. An object that
does not read as this is ignored, and an entry that never had a readable one
is drawn as the prompt or the tool call it is. `words` is only of a prompt.

- The message is one row among the tool rows: which way it went, the peer's
  code and name, the label and the first line of the text, and when it was
  taken or sent, when it has a time. Only a peer that asks, went quiet or
  failed colours the row. While a call that sends one runs, fails, or waits
  on the user, its row says so as any tool's does.
- Opened, it holds the whole text, a switch to what the agent saw — the
  prompt as it was given, or the call's input and output — and, when the host
  gave `openPeer`, a button that calls it with the peer.
- One received is not the user's prompt: it is not recalled, never titles the
  session, is not counted among a compaction's prompts, and neither
  `promptInView` nor the keys for the next and previous prompt stop at it. It
  begins a turn as a prompt does; one that comes while the agent works is a
  row of the turn under way.
- To the transcript's keys, a search, `openTools` and a copy it is a tool
  row, whose copy is its text.
- With `words`, it stays the user's prompt in all of these, shown as `text`
  under a line that names the session that passed it on.

## What the user can rely on


- The transcript is what the agent reported, in the order it first reported
  each thing; reopening a session shows the same.
- The newest output stays in view while the user reads there. Once they
  scroll away from the end, however little, what they read stays where it is
  on the screen, whatever is added, removed or resized in the transcript:
  only their own scrolling moves it, until it brings them back to the end.
  Where what they read is itself gone, as a thought that folds, what is left
  below it stays. Output that comes meanwhile is marked, with a way back down.
  Opening a part does not move the view.
- Every scrollbar of the Chat and its views looks the same, and is in sight
  only while the reader scrolls what it belongs to, and a moment after. A
  page around the Chat gives its own the same with `scrollbarStyles` and
  `revealScrollbars(root)`.
- Only the end of a long conversation is drawn, as much as fills the view
  at least; earlier rows are drawn a few at a time, ahead of
  the view as it is scrolled up, without moving what is read, and let go
  once the view follows the newest output again. `scrollToStart()` draws
  them all. Rows not drawn are not in the page, for its find to reach.
  While the view is scrolled by touch, its momentum included, no earlier row
  is drawn above; they are once it rests.
- Where the host holds the session's earlier history, it is asked for
  as the view is scrolled up towards the first row, ahead of reaching it, or
  when what is shown does not fill the view, and drawn above without moving
  what is read.
  Where what came folds away and adds nothing to the view, more is asked
  for until something does or the start is reached. A Chat that is not
  shown asks for none. A
  line at the top says while it loads, when the conversation's start is
  reached, and why it could not be loaded, with a way to try again.
- A prompt is sent when it is written, even while the agent works. One
  sent while nothing runs or waits is shown at once as the user's message,
  marked as being sent until the agent takes it in. Prompts sent while the
  agent works, or behind one not yet taken in, wait at the end of the
  conversation, where they will land, as faint copies of the user's
  message with the time each was written, until the agent takes them in;
  whatever the agent writes meanwhile goes above them. Where the agent side
  can (`abilities.withdraw`), each can be taken back, which puts its
  text and images back in the composer, after what is written there. Where
  it delivers per prompt (`abilities.delivery`, through `deliver`), each
  shows how it will go, and offers only what the agent honours: sending it
  now, which ends the turn where the agent does that and otherwise sends it
  into the work under way, and holding it until the turn ends. A prompt the
  agent was given and cannot give back offers neither, nor taking it back.
  A press turns the prompt's buttons off
  until the agent side answers, so it is never sent twice. A prompt the
  agent did not take in waits there with why, to send again or take back.
- While the agent works, the end of the conversation always shows it: a
  row under way moves by itself, and where none does, one line where the
  next row will land says what the agent is doing and for how long. It says
  that the agent thinks, with how much it has thought when that is known,
  which file it writes or that it writes a command, with how many lines so
  far, or which tool it prepares. Where the agent tells nothing of it, and
  from the moment a prompt is sent while nothing runs, the line says only
  that the agent works, once nothing has come for a moment, so that quick
  steps do not make it flicker; what the agent told it did until then stays
  as long, so that the line does not blink between two activities. There is no such line while the agent waits
  on the user, once its turn is over or the connection to it closed.
- Whatever fails, a turn, a prompt, a sign-in or a change to a setting,
  says why in a line: the reason the agent gave in the error's data when
  JSON-RPC's own message is only the generic one ("Internal error"),
  otherwise that message. The whole error, its code, message and data,
  opens from that line, to read and copy, and wraps long lines as tool
  output does.
- The stop key, Ctrl+C by default, stops the work running. Between turns it
  stops what the agent runs but cannot name (acp-adapter's unreported work),
  never the shells, subagents and tasks listed by name. That line says that
  the agent was asked, until it leaves the list; where the agent lost track
  of its work, it says that only closing the session is sure to end it.
- A prompt is shown as it was written, every line break kept, its Markdown
  drawn. Each folds to its first line from the chevron in its corner, which
  then says how many lines and images it holds; the folded prompt opens
  again on a click anywhere on it or a key.
- A compaction under way shows as a moving line where it will end. Once it
  finishes, what came since the compaction before it folds into that line,
  which says how many prompts it holds; a click or a key opens it on that
  conversation as it was, followed by the summary the agent carried forward.
  A session loaded or forked from another folds the same way.
- The agent's thinking is drawn fainter than its replies. A block is open
  while the agent thinks it and folds to its header once done, unless
  `foldThinking` keeps it folded throughout; a click or a key opens or folds
  it, and it stays as the user left it.
  Thinking the agent only counted is no block of its own: the turn's count
  shows, small, under its last reply.
- Every tool call is a row of its own; a row, once drawn, keeps its place.
- Every row shares one grid: a status column, an icon column, then its text.
  A tool row says what the call is for only when that adds to its title,
  and how long it took: by the agent's own times when it gives them
  (`_meta.acpAdapter.startedAt` and `endedAt`), otherwise as the Chat saw
  it, counting on while it runs; a call first seen finished, as in a
  replay, shows no time unless the agent gave one.
- Every time the Chat keeps of what happened, when a prompt was taken, how
  long the agent thought, compacted, ran a subagent or a turn, follows the
  same rule: the agent's own time when it tells one (`_meta.acpAdapter`),
  otherwise when the Chat saw it happen live; what is replayed without the
  agent's time has none, never one made up.
- A prompt shows when it was taken, when it has a time. A finished turn
  says under it how long it took, how many tools it ran and when it ended,
  as far as it has times; one with none has no such line.
- A subagent is a row on the same grid: its name, its task, how many steps
  it has taken and, when it has a time, how long it has run. While it runs, its latest three steps hang under it,
  the earlier ones counted, and opened from that count; once it is done,
  it is the row alone. A click on the row lays the subagent's own
  transcript over the conversation, from the task it was given to its
  report, with the conversation dimmed behind it; Esc or the sheet's
  Conversation button goes back.
- Work the agent lists as running in the background, after its turn or
  beside it (ACP's `background`), is listed over the composer, a line each
  under a title that counts what still runs: its name, what it is doing now
  and, when it has a time, how long it has run. Every piece of work listed
  has a line, so the count is the one a host shows, but for progress rows out
  of view, which the list also holds: work the Chat has not
  heard of yet, or of a kind it has no view for, is a line named by what it
  carries, or by its kind, and timed from when it was first listed. A task
  acp-adapter lists is timed from when its run started, when it says so, and
  shows what the task last reported doing, with what it has spent on hover;
  work acp-adapter cannot account for says why, when it gives a reason the
  Chat knows. An agent that lists no background has the subagents
  still working once its turn is over listed instead.
  A long list scrolls inside rather than pushing the conversation up. A
  subagent's line opens its sheet, a shell's its output, and the line of
  what is open is marked. A subagent or shell that leaves the list turns
  its line to a check for a moment, and a quiet line in the conversation
  keeps where it finished, how long it ran and when, and opens what it did;
  other work, whose end the Chat cannot tell, leaves its line at once.
  `showBackground()` brings the list into view, for a host's count of it.
- Once the connection to the agent has closed, nothing is shown or counted
  as running, and no time counts on; the same holds for a closed session
  opened to read. Work still running then is said to be cut off, never
  finished, with no length of time made up for it; a subagent or shell that
  ran in the background keeps a quiet line in the conversation that says so.
- Text can be selected and copied anywhere in the transcript; code blocks
  have a copy button.
