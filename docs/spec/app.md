# Adroit Chat

Adroit Chat, started as `adroit-chat`, opens windows that each hold one
coding agent's session in the Chat, working in a folder. The agent runs inside the program through acp-adapter;
nothing else needs to be installed but the agent itself.

## Starting it

```sh
adroit-chat claude [--model <model>] [--resume <session> [--fork]]
adroit-chat codex [--model <model>] [--resume <thread> [--fork]]
adroit-chat gemini|qwen|pi [--model <model>] [--resume <session> [--fork]]
adroit-chat opencode|goose [--resume <session> [--fork]]
adroit-chat --acp -- <agent that speaks ACP>…
```

- `claude` runs the user's own Claude Code, signed in as it is, with what
  acp-adapter adds: prompts written while it works are held and can be
  withdrawn or sent at once, and its permission asks come to the window.
- `codex` runs the user's own Codex the same way, with the user's Codex
  configuration; its approvals come to the window as permission asks.
- `gemini`, `opencode`, `goose`, `qwen` and `pi` run the user's own Gemini
  CLI, OpenCode, Goose, Qwen Code and Pi the same way, with their own
  settings; OpenCode's and Goose's models are their own configuration's, or
  chosen in the session.
- `--acp -- <command>…` runs any agent that speaks ACP, as it is.
- The agent works in the current folder, or in the one `--cwd <dir>` names.
- The window's title is the session's, as the Chat shows it, then the
  folder's name and the agent's; before the session opens, the folder's
  and the agent's.
- The Chat's header names the agent, with the model and permission mode
  it was started with (from the command line or the settings) until the
  agent reports its own.
- `--resume <session>` continues one of the agent's sessions in the
  folder (`codex --resume <thread>` one of Codex's threads): the window
  shows what was said in it before it takes a prompt. A session whose
  history changed in the last few minutes may still be running elsewhere,
  as in a terminal, and two programs continuing it corrupt it: such a
  session opens the start form filled in with it instead, which says so.
- `--fork` with `--resume` continues a copy of the session, under an id
  of its own, and leaves the session itself as it is, for an agent that
  forks its sessions; one that does not says so in the window.
- Closing a window ends its session: the agent is told, and stops. The
  other windows' sessions go on.
- Started while it already runs, the program opens the window in the
  app that runs, with the agent working in the folder it was started
  from, and returns; what is wrong with the command line is still said
  where it was started. The agent then runs with that app's environment.
- A session runs in one window at most: `--resume` with a session that a
  window already holds brings that window to the front instead.
- About Adroit Chat, in the app's menu, opens Settings on About: the
  app's version, which agent the window in front runs and which ACP it speaks (its version and,
  with acp-adapter, the revision and the SDK), and the folder the settings
  are kept in.

## Resuming a session from a link

```text
adroit-chat://resume?agent=<agent>&cwd=<folder>&session=<session id>
```

Opening this link, as another program hands a session over, opens a
window continuing that session, as `adroit-chat <agent> --cwd <folder>
--resume <session id>` would, or brings forward the window that already
holds it. Each value is percent-encoded. `agent` is one the command line
names by itself (`claude`, `codex`, `gemini`, `opencode`, `goose`, `qwen`
or `pi`), `cwd` an absolute path to a folder that exists, and `session`
a session id of letters, digits, `-`, `_`, `.` and `:`. A link that holds
anything else, or leaves one out, starts nothing: it opens a window with
the start form saying why. The installed app is registered for these
links on macOS, Windows and Linux.

## Starting a session from a window

Started with no agent named, it opens a window with a start form instead
of a session: the agent (any of those the command line names, or another
ACP agent's command), the folder it works in, chosen in the system's dialog or
written, and a session or thread to continue. The folder field offers the
folders sessions were last started in and those the chosen agent has
sessions in, newest first, narrowed by what is typed, and completes a
typed path one folder at a time; `~` stands for the home folder, and
folders whose names start with a dot are offered once a dot is typed.
The session field offers
the sessions the chosen agent has in the chosen folder, narrowed by what is
typed, each with its title and how long ago it was used; picking one fills
in its id, and an agent that lists none leaves the id to be written. A
session another window holds is marked as open there, and picking it
brings that window to the front; started anyway, the form says it is
open there and brings that window forward. A session that may still be
running elsewhere, as `--resume` above tells it, is marked with a warning
when it is the one to continue; for an agent that forks its sessions the
form then continues a copy of it, unless the user chooses to continue it
anyway, having stopped it where it ran. What
the command line gave
is filled in: `--cwd`, or the current folder from a terminal; `defaultAgent`
picks the agent when started from Finder. Start runs the agent in that
window; one that cannot start says why in the form, which can be sent
again. Claude Code's and Codex's model and permission mode come from
the settings, the other agents' from their own configuration, and are
changed in the session.

File › New Window (Cmd+N) opens another window with the form, filled in
with what the window in front was started with. File › Open Recent lists
the folders sessions were last started in, each with its agent; one
picked opens a window with the form filled in with it, and Clear Menu
forgets them. The app keeps them in a file of its own in the
configuration folder, apart from the settings; a file it cannot read
leaves the list empty. Each window is its own
session; Sign Out signs out the agent of the window in front.

## Signing in

When Claude Code is not signed in, the window opens with the Chat asking
for a sign-in instead of a session: with a Claude subscription or an
Anthropic Console account. Either opens a terminal window that runs
Claude Code's own login (`claude auth login`); on a platform where no
terminal can be opened, the Chat shows the command to run instead. Once
the login is done, Continue opens the session. A session whose sign-in
ends between turns asks the same way, and offers the failed prompt again
after.

Codex asks the same way when it has no account it needs: with a ChatGPT
account in the browser, or by a code entered on another device. Either
runs Codex's own login (`codex login`) in a terminal window.

Gemini CLI asks with its own ways to sign in, such as a Google login,
which it carries out itself when one is chosen, or a Gemini API key, which
the window asks for and gives Gemini CLI with the sign-in. The window
writes the key nowhere: not to its settings, its logs or the screen. Gemini
CLI holds it in memory for that window's session. Qwen Code asks the same
way with its sign-ins that run in a terminal window. Goose has no account:
without a provider it asks to be set up, which runs `goose configure` in a
terminal window. OpenCode and Pi are used as they are already signed in.

Sign Out, in the app's menu, signs the agent out (ACP's `auth/logout`); the
next prompt then asks for a sign-in. An agent that cannot sign out leaves
the menu item doing nothing.

## Settings

The user's settings are a JSON object in `settings.json`, in the app's
configuration folder:

| Platform | Folder |
| --- | --- |
| macOS | `~/Library/Application Support/app.adroit.chat/` |
| Linux | `$XDG_CONFIG_HOME/app.adroit.chat/` (`~/.config/app.adroit.chat/`) |
| Windows | `%APPDATA%\app.adroit.chat\` |

Settings…, in the app's menu (Cmd+, or Ctrl+,), opens the Preferences
window, one at most: every setting in sections, each change saved to the
file and applied at once to the open Chat. Like a system settings window it
never goes full screen. The file can be edited by hand as well; the window
and a new Chat window read it as it is then.

The file names its JSON Schema in `$schema`
(`crates/adroit-chat-app/settings.schema.json`), which editors can check
it with. Every key may be left out and takes its default; a value set back
to its default is taken out of the file. A value that does not hold to the
schema takes its default, and the Preferences window shows what is wrong
with it beside it; a file that is not a JSON object at all applies
nothing and is never written over. Keys the schema does not know are kept
and ignored.

| Key | Value |
| --- | --- |
| `theme` | `"system"` (the default), `"light"` or `"dark"` |
| `fontScale` | How large the Chat's text is drawn: 0.5 to 2, 1 as designed |
| `keymap` | The composer's keys: an object with any of `send`, `newline`, `steer` and `stop`, each a list of chords as `<adroit-chat>`'s `keymap` takes them |
| `foldThinking` | `true` starts the agent's thinking folded to its header; it is open by default |
| `toolWrap` | `"scroll"` starts long lines in tool boxes scrolling; they wrap by default |
| `linkifyPaths` | `false` leaves inline code in replies that names a file as plain code |
| `completion` | `@` completes paths in the session's folder, leaving out what Git ignores, and names starting with a dot until a dot is typed: `{ "paths": false }` leaves `@` uncompleted, `{ "hiddenFiles": "always" }` offers those names with the rest |
| `markdown` | The rendering policy over the safe defaults: any of `<adroit-chat>`'s `rawHtml`, `remoteImages`, `localImages`, `highlight`, `math`, `mermaid`, `svg` and `htmlEmbed`; local images are shown unless `localImages` is `block`, served from disk by the plugin |
| `images` | `{ "maxDimension": 1568 }`: the longest side, in pixels, an attached image is sent at |
| `defaultAgent` | The name of an agent the command line takes, such as `"claude"` or `"gemini"`: started from a terminal with no agent named, `adroit-chat` runs that agent in the current folder |
| `claude` | How Claude Code runs when the command line does not say: `model`, and `permissionMode` (`default`, `acceptEdits`, `plan` or `bypassPermissions`); they apply from the next window |
| `codex` | How Codex runs when the command line does not say: `model`; it applies from the next window |

```json
{
  "$schema": "https://raw.githubusercontent.com/adroit-app/adroit-chat/main/crates/adroit-chat-app/settings.schema.json",
  "keymap": {
    "send": ["Enter"],
    "newline": ["Shift+Enter"]
  },
  "claude": { "model": "opus" }
}
```

## Zoom

View's Zoom In (Cmd+= or Cmd++), Zoom Out (Cmd+-) and Actual Size (Cmd+0)
make the Chat's text, and the spacing that goes with it, a tenth larger or
smaller, between half and twice the designed size, or the designed size
again; on Linux and Windows, Ctrl takes Cmd's place. They work wherever
the focus is, and the Chat's own keys never see them. The size is kept as
`fontScale` in the settings, so the window opens at it again.

## Opening what is clicked

A file clicked in the Chat opens in the app the system opens it with, and
a web or mail link in the browser; the window itself never navigates.

A relative path, such as a file's bare name an agent wrote, is resolved
first: to the files the session's tool calls touched that end with it,
then to the path under the agent's working folder or the session's, then
by searching the session's folder as Git sees it, leaving out hidden
folders and never leaving the folder. The search is bounded in time and
in the files it finds. One file opens; several are offered in a menu at
the path; none is said beside it.

## Images

The attach button opens the system's file dialog; images can be dropped on
the window and pasted too. An image file named with `@` reaches the agent
as the picture, when its bytes are one. An image clicked in the Chat opens over it, in
`<adroit-image-viewer>`, with a button to move it to a window of its own:
zoomed, panned and copied to the
system's clipboard, and from its More menu opened in the system's app
for it, shown in the file manager, offered to the share sheet (AirDrop,
Mail and the rest; macOS only), or its path copied. An image with no file
of its own, one the agent sent or a diagram, is kept in the app's cache
folder first.

## Embedding the Chat in another Tauri app

The `adroit-chat` crate is a Tauri plugin. A host starts an agent with
`AgentSpec::start`, registers `adroit_chat::plugin::init`, binds the session
to a window with `plugin::bind`, grants that window `adroit-chat:default`,
and opens `plugin::page_url()` in it. Each window shows the session bound
to it. The plugin closes a window's session as the window closes, and every
session as the app exits; a host that closes one earlier calls
`Chat::close`. It registers `tauri_plugin_dialog`
for the file dialog, disables the window's own drop handling so dropped
files reach the page, and grants `adroit-chat:default` to the `image-*`
windows images open in. A program that runs Claude
Code this way calls
`adroit_chat::run_claude_login` and `adroit_chat::serve_permission_tool`
first thing in `main`, since Claude Code's sign-in and its permission asks
start the program again; one that runs Codex calls
`adroit_chat::run_codex_login`, Goose `adroit_chat::run_goose_login` and
Qwen Code `adroit_chat::run_qwen_login`, since their terminal sign-ins do.

A page of the host's own builds its connection with
`@adroit-app/chat-tauri`'s `tauriChat()`: ACP v2 with acp-adapter, an agent
that speaks only v1 through `fromV1`. An ask the agent withdraws with
`$/cancel_request` is answered as ACP has a client answer a cancelled
request, and its signal is aborted, so the Chat shows it as no longer
asked and an answer given after it goes nowhere. Its `terminalSignIn`
runs terminal sign-in methods through the plugin, as ACP has them: the command the agent was started as, with the
method's arguments after its own and the method's `env` set over the
environment.

A request the plugin makes of the agent that fails is refused to the page
as the agent answered it, its JSON-RPC code, message and data; one the
plugin cannot make has a message of its own. Every such failure, and a
turn the agent ends in error, is logged once at debug (`tracing`, shown
with `RUST_LOG=adroit_chat=debug`), with its code, message and data and
never what the request carried; the old turns a resumed session replays
are not logged again.
