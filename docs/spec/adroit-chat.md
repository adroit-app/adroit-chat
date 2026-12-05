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
| `files` | — | The host's files, for a policy that reads local images |
| `imageBaseUrl` | `image-base-url` | Where the host serves local images, for a policy that defers them |
| `openTools` | `open-tools` | Tool calls start opened, folds included |

`send(text, { delivery, images })` sends a prompt, with any images, as the
composer does: `after` (the default) lets the agent take it in when it can,
`steer` stops the work running and runs it first when the agent side can.
`stop()` stops the work running, as Escape does.

```ts
interface ChatConnection {
  readonly sessionId: string;
  readonly abilities?: { steer?: boolean; withdraw?: boolean };
  prompt(request: { prompt: ContentBlock[]; idempotencyKey: string; steer?: boolean }): Promise<{ messageId: string }>;
  cancel(): Promise<void>;
  withdraw?(idempotencyKey: string): Promise<boolean>;
  connect(client: ChatClient): () => void;
}

interface ChatClient {
  sessionUpdate(notification: UpdateSessionNotification): void;
  requestPermission(request: RequestPermissionRequest): Promise<RequestPermissionResponse>;
  createElicitation(request: CreateElicitationRequest): Promise<CreateElicitationResponse>;
}
```

The types are those of `@agentclientprotocol/sdk/experimental/v2/unstable`.
For v1, `V1Connection` takes the v1 SDK's types and, when the agent side is
acp-adapter, its `queue.remove` and the `queueChanged` notification.

## A host's own input

An element the host puts in the `composer` slot takes the composer's place;
the held prompts, the asks and the plan stay where they are. With the slot
empty the Chat shows its own composer.

What an input needs is readable on the element, and `input-state-change`
is dispatched whenever any of it changes:

| Property | What it is |
| --- | --- |
| `working` | The agent works in the foreground, or waits on the user |
| `canSteer` | A prompt sent with `delivery: "steer"` would stop the work and run first |
| `commands` | The slash commands the agent offers |

Keys typed in the slotted element are its own: the Chat does not act on
them, Escape and the numbers of a permission ask included.
`focusInput()` and `focusTranscript()` move the focus between the input and
the transcript.

## Rendering policy

| Option | Values | Default |
| --- | --- | --- |
| `rawHtml` | `escape`, `filter`, `allow` | `escape` |
| `remoteImages` | `block`, `load` | `block` |
| `localImages` | `block`, `defer`, `inline` | `block` |
| `highlight` | `off`, `common`, `all` | `common` |
| `math` | boolean | off |
| `mermaid` | boolean | on |
| `htmlEmbed` | boolean | off |

A blocked image is shown by its alt text. Nothing is fetched to render a
message unless the host loosens the policy.

## Tool calls

`toolRenderer` is shown each call — its ACP kind, title, status, content,
locations, raw input and output, and their text — and returns how its input
and output are drawn: `plain`, `code` in a language, `json`, `markdown`
(under the policy, with options over it), `diff`, or an `element` the host
built. What it leaves out is drawn the default way: a command as shell,
other input as JSON, output as JSON when it parses and plain otherwise,
never as Markdown.

## What the user can rely on

- The transcript is what the agent reported, in the order it first reported
  each thing; reopening a session shows the same.
- The newest output stays in view while the user reads there; output that
  comes while they read further up is marked, with a way back down. Opening
  a part does not move the view.
- A prompt is sent when it is written, even while the agent works. Prompts
  the agent holds are listed until it takes them in; when the agent side
  can, each can be withdrawn or sent at once, stopping the work running.
- Escape stops the work running. A permission ask is answered by its
  buttons or by the number on them.
- Text can be selected and copied anywhere in the transcript; code blocks
  have a copy button.
