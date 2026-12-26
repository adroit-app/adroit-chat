# Adroit Chat

Adroit Chat, started as `adroit-chat`, opens windows that each hold one
coding agent's session in the Chat, working in a folder. The agent runs inside the program through acp-adapter;
nothing else needs to be installed but the agent itself.

Antigravity CLI runs the user's `agy acp` behind the shared adapter,
with the user's settings and cached credentials. Its session options select
the model. Its ACP sign-in methods are available in the window; terminal
sign-in runs `agy acp --login` with the agent's configured arguments and
environment. Sessions can be listed, continued and forked when the running
agent advertises those capabilities.

## Starting it

```sh
adroit-chat <agent set up> [--continue | --resume [<session>]] [--fork]
adroit-chat claude [--model <model>] [--continue | --resume [<session>]] [--fork]
adroit-chat codex [--model <model>] [--continue | --resume [<thread>]] [--fork]
adroit-chat gemini|qwen|pi [--model <model>] [--continue | --resume [<session>]] [--fork]
adroit-chat opencode|goose|antigravity [--continue | --resume [<session>]] [--fork]
adroit-chat --acp -- <agent that speaks ACP>…
```

- An agent set up in `agents.toml` (see `agents-and-folders.md`) is started
  by its `id`, as it is set up; a kind's name that is not the id of an
  agent set up runs that kind as it runs by itself.
- `claude` runs the user's own Claude Code, signed in as it is, with what
  acp-adapter adds: prompts written while it works go into the work at its
  next step and can be sent now, held until the turn ends or withdrawn,
  and its permission asks come to the window.
- `codex` runs the user's own Codex the same way, with the user's Codex
  configuration: prompts written while it works go into the work at its
  next step, where Codex cannot give them back, and its approvals come to
  the window as permission asks.
- `gemini`, `opencode`, `goose`, `qwen` and `pi` run the user's own Gemini
  CLI, OpenCode, Goose, Qwen Code and Pi the same way, with their own
  settings; OpenCode's and Goose's models are their own configuration's, or
  chosen in the session.
- `--acp -- <command>…` runs any agent that speaks ACP, as it is.
- The agent works in the current folder, or in the one `--cwd <dir>` names.
  Started from the Dock or Finder with no `--cwd`, it works in the scratch
  folder (see below), an agent named or not.
- Opened from the Dock, Finder or a launcher rather than a terminal, the
  app finds agents and commands on the `PATH` the user's login shell sets,
  as a terminal would.
- The window's title is the session's, as the Chat shows it, then the
  folder's name and the agent's; before the session opens, the folder's
  and the agent's.
- A header over the Chat names the session, renamed in place on a click,
  Enter or F2. A mark before the name and words after it say how the work
  stands, and for how long when it has a time to count from, and
  "Signed out" when the user is. While work runs in the background, a
  count of it sits beside them, which brings the Chat's list of it into
  view. The rest is in the header's menu: the
  agent, by name alone, the account, the folder, what the last turn used,
  what the session has cost, and Stop while the agent works. The model and
  mode the agent was started with (from the command line or as the agent
  is set up), and those it offers, are read in the Chat's composer.
- `--resume <session>` continues one of the agent's sessions in the
  folder (`codex --resume <thread>` one of Codex's threads): the window
  shows what was said in it before it takes a prompt. A session whose
  history changed in the last few minutes may still be running elsewhere,
  as in a terminal, and two programs continuing it corrupt it: such a
  session opens the start screen on it instead, which says so.
- `--continue` continues the session last active in the folder, as
  `--resume` would, and starts a new one when there is none; an agent that
  cannot list its sessions opens the start screen on them, which says why.
- `--resume` with no session opens the start screen on the agent's
  sessions in the folder, to choose one.
- `--fork` with `--resume <session>` or `--continue` continues a copy of the session, under an id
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
names: the `id` of an agent set up, or a kind it names by itself
(`claude`, `codex`, `gemini`, `opencode`, `goose`, `qwen`, `antigravity` or `pi`), `cwd` an absolute path to a folder that exists, and `session`
a session id of letters, digits, `-`, `_`, `.` and `:`. A link that holds
anything else, or leaves one out, starts nothing: it opens a window with
the start form saying why. The installed app is registered for these
links on macOS, Windows and Linux.

## Starting a session from a window

Started from the Dock or Finder with no agent named, or from a terminal
with none named and none found, it opens a window with the start screen
instead of a session: the folder it works in, the agent, one of those set up
in `agents.toml`, the session it continues, if any, and the first prompt.
The prompt is written in the Chat's own composer, as in a session: with its
keys, images, `@` completion and, where the settings say so, Neovim. Sending
the prompt starts the session in that window and sends it; an agent that
takes no images leaves it unsent in the composer. The screen works from the
keyboard alone.

The mode, model and effort the session would start with are picked in the
composer before it starts, for an agent that tells them then (Claude Code,
Codex, and an ACP agent that does); the session starts with them as they
are shown, over the agent's defaults. Those the agent last offered are shown while it is
asked again. A prompt sent meanwhile waits for the answer. When something
picked is no longer offered, the prompt is refused once with that, and starts
the session without it when sent again.

A session with no folder chosen works in the scratch folder: one folder of
the app's own, shared by every such session, made readable by the user
alone the first time a session starts there. It is `adroit-chat/scratch`
in the user's data folder, or the folder the settings' `folders.scratch`
names.

The folders offered are the scratch folder and those sessions started in
lately; the scratch folder is never recorded as one used lately. What is
typed narrows them, by name or path; a typed path is itself the folder,
and the folders that complete it are offered one level at a time; `~`
stands for the home folder, and folders whose names start with a dot are
offered once a dot is typed. A folder can still be chosen in the system's
dialog. The folder is `--cwd`, or else the scratch folder; the agent is the
one the last session started with, or the settings' `defaultAgent`.

The screen offers the chosen agent's sessions in the chosen folder to
continue with the prompt, in place of a new conversation; for an agent that
forks its sessions, a copy can be continued instead, which is what is
offered first of one that may still be running elsewhere. One another window
holds is shown there instead.

Asked for, or sent `/resume` as the first prompt, which starts nothing, the
screen lists the chosen agent's sessions in the chosen folder, newest first, each with its title and how long ago it was used;
typing narrows them. One picked is continued in the window, or a copy of
it, for an agent that forks its sessions. One another window holds brings
that window to the front. One that may still be running elsewhere, as
`--resume` above tells it, is marked with a warning, and for an agent that
forks its sessions picking it continues a copy. A screen opened for a
session lists the sessions at once, that session first. An agent that
cannot list its sessions says why.

Starting runs the agent in that window, as it is set up, and records the
folder as used lately; one that cannot start says why on the screen, and the
prompt can be sent again.

In a session's window, `/resume` in the composer lists the agent's
sessions in the session's folder the same way; the one picked replaces the
session the window shows. A session started with `--acp` has no `/resume`.

File › New Window (Cmd+N) opens another window with the start screen,
filled in with what the window in front was started with. File › Open
Recent lists the folders sessions were last started in, each with its
agent; one picked opens a window with the start screen filled in with it, and Clear Menu
forgets them. They are the folders used lately that the settings' `folders.recent` keeps,
shared with Adroit; a file that cannot be read leaves the list empty. Each window is its own
session; Sign Out signs out the agent of the window in front.

### What the form's page calls

The start form's page and the Preferences page are the app's own, built
on `@adroit-app/session-start` and `@adroit-app/preferences`. They call the
app's Tauri commands, with arguments and results as JSON; an agent is
always named by its `id`, a kind by itself by its kind's name.

| Command | Arguments | Result |
| --- | --- | --- |
| `start_defaults` | — | `{ agent, cwd, resume, pick, scratch, home, problem }`: what the screen starts with, `cwd` `null` for the scratch folder, `pick` whether it opens on the sessions in the folder, and why what the window was opened for did not start |
| `start_agents` | — | The agents offered, in order: `[{ id, name, kind, label }]`, `name` `null` when the agent has none and `label` how it is named |
| `recent_folders` | — | The folders sessions started in lately, the latest first, each with the agent it started with: `[{ path, agent, usedAt }]`, `usedAt` in RFC 3339 |
| `complete_folder` | `{ typed }` | The folders that complete the typed path, as strings |
| `pick_folder` | `{ from }` | The folder chosen in the system's dialog, in front of the window, or `null`; refused with why, as a string, when the system could not open the dialog |
| `list_sessions` | `{ agent, cwd }`, `cwd` `null` for the scratch folder | `{ sessions: [{ id, title, updatedAt, open, live }], forks }`; refused with why, as a string |
| `session_options` | `{ agent, cwd, resume }`, `cwd` `null` for the scratch folder, `resume` a session to continue or `null` | The settings the session would start with, the agent's defaults applied, as ACP v2's `configOptions`, without starting one; `null` when the agent does not tell them before a session; refused with the agent's error |
| `show_session` | `{ agent, session }` | Whether a window held the session and was brought to the front |
| `start_session` | `{ choice: { agent, cwd, resume, fork, options, prompt } }`, `cwd` `null` for the scratch folder, `options` the settings picked, their values as strings by option id, `prompt` ACP content blocks or `null`, other keys of the choice ignored | Starts the session in the calling window in place of what it shows, which then shows the Chat and sends `prompt`; refused with why, as a string, the window left as it was |
| `first_prompt` | — | The prompt the window's session was started with, as ACP content blocks, once; `null` after |
| `agents_load` | — | `agents.toml` for Preferences: `{ path, file, problems, readable }`, `file` as JSON |
| `agents_save` | `{ agents }` | Sets `agents` in `agents.toml`, on the file as it is then, keeping the rest as it was written; resolves as `agents_load`, or is refused with the problems and writes nothing |
| `find_programs` | `{ agents }`, each `{ kind, program?, command? }` as `agents.toml` sets it, a draft too | For each, the program it runs and where it is on the `PATH`: `[{ program, path }]`, `path` `null` when it is not found, both when it names no program |
| `agent_sign_in_state` | `{ agent }`, as `agents.toml` sets it, a draft too | Whether it is signed in, in its own account, as its program says: `"signedIn"`, `"signedOut"` or `"unknown"`; `null` for a kind whose sign-in is not read (all but Claude Code and Codex) |
| `agent_sign_in` | `{ id }`, an agent added in `agents.toml` | Opens a terminal window running its login in its own account, as the Chat's terminal sign-in does: the app started again for the agent by its `id`, which reads how it is set up, so nothing it is set up with is on the command line or in a file; refused with why, as a string, with the command to run when no terminal can be opened |
| `open_start_form` | `{ agent }`, an agent's `id` | Opens a window with the start form, that agent chosen, in the folder sessions last started in |

A session is `open` when
another window holds it, and `live` when it may still be running
elsewhere; `forks` says the agent can continue a copy of one, which
`fork: true` in the choice asks for. A setting picked that the agent does not
offer once the session opens is left as the agent has it. A problem is `{ path, message }`, the
place in the file as a JSON Pointer.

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

A sign-in run in a terminal runs the agent's login as the agent is set
up — its program, its configuration folder or home, and its environment —
so it signs in the account the agent's sessions run in.

Sign Out, in the app's menu, signs the agent out (ACP's `auth/logout`); the
next prompt then asks for a sign-in. An agent that cannot sign out leaves
the menu item doing nothing.

## Settings

The user's settings are a TOML file, `settings.toml`, in the app's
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

Its Agents section lists the agents set up, in the order the start form
offers them, beside an editor for the one chosen; the list is reordered by
dragging an agent or from the keyboard. Adding one asks what it runs, saying of each kind whether its program is
found on the `PATH`, and opens a draft, which is written only once it is added; an agent already
added is saved as it is changed, and is made the default agent from its
editor, which says where the program the agent runs is found, or that it is
not and that its program can be set. For Claude Code and Codex the
editor says whether the agent's account, the kind's own or a folder of its
own, is signed in, and Sign in… runs its login in a terminal window in that
account; a draft is signed in once it is added. Start a session, in the
editor of an agent added, opens a window with the start form, that agent
chosen; `<adroit-preferences>` asks for it by a `start-session` event,
`{ agent }`. Its Folders section sets how many folders used lately are
offered. The agents are written to `agents.toml`, which Adroit shares, and
the default agent and the folders to the settings; what they change applies from the next session
started.

The settings file's first line names its JSON Schema (`#:schema`,
`crates/adroit-chat-app/settings.schema.json`), which editors can check
it with. A change from the Preferences window keeps the rest of the file
as it was written, comments included. Every key may be left out and takes
its default; a value set back to its default is taken out of the file. A value that does not hold to the
schema takes its default, and the Preferences window shows what is wrong
with it beside it; a file that is not TOML at all applies
nothing and is never written over. Keys the schema does not know are kept
and ignored.

| Key | Value |
| --- | --- |
| `theme` | `"system"` (the default), `"light"` or `"dark"` |
| `fontScale` | How large the Chat's text is drawn: 0.5 to 2, 1 as designed |
| `keymap` | The composer's keys: an object with any of `send`, `newline` and `stop`, each a list of chords as `<adroit-chat>`'s `keymap` takes them |
| `foldThinking` | `true` starts the agent's thinking folded to its header; it is open by default |
| `toolWrap` | `"scroll"` starts long lines in tool boxes scrolling; they wrap by default |
| `linkifyPaths` | `false` leaves inline code in replies that names a file as plain code |
| `completion` | `@` completes paths in the session's folder, and above it from `@../`, leaving out what Git ignores, and names starting with a dot until a dot is typed: `{ paths = false }` leaves `@` uncompleted, `{ hiddenFiles = "always" }` offers those names with the rest |
| `markdown` | The rendering policy over the safe defaults: any of `<adroit-chat>`'s `rawHtml`, `remoteImages`, `localImages`, `highlight`, `math`, `mermaid`, `svg` and `htmlEmbed`; local images are shown unless `localImages` is `block`, served from disk by the app |
| `images` | `{ maxDimension = 1568 }`: the longest side, in pixels, an attached image is sent at |
| `prompt` | `{ editor = "neovim" }` writes the prompt in Neovim (see [The window's plugin](#the-windows-plugin)); `"builtin"`, the default, in the Chat's own input. `neovim = { program = "nvim", appName = "adroit-chat-prompt" }` names the program and the `NVIM_APPNAME` whose configuration prompts read |
| `defaultAgent` | The `id` of the agent `adroit-chat` runs when started from a terminal with no agent named, and the start form starts with when no session was started before |
| `folders` | `{ recent = 20 }`: how many folders used lately the start form offers (see `agents-and-folders.md`); `scratch`, the folder a session with no folder chosen works in, written whole or from `~`, in place of the app's own |

```toml
#:schema https://raw.githubusercontent.com/adroit-app/adroit-chat/main/crates/adroit-chat-app/settings.schema.json

foldThinking = true
defaultAgent = "claude-work"

[keymap]
send = ["Enter"]
newline = ["Shift+Enter"]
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

## The window's plugin

The window reaches its session and its host through a Tauri plugin of its
own, `adroit-chat`, which every window of the app is granted. Each window
shows the session bound to it; the plugin closes a window's session as the
window closes, and every session as the app exits. The plugin passes the
page's requests of its host (see [host.md](host.md)) to the crate's
services with the page's window, shows an image moved to a window of its
own in an `image-*` window, and lets files dropped on a window reach its
page.

With `prompt.editor = "neovim"` in the settings, the window's prompt, the
start screen's too, is written in Neovim, run by the plugin as [prompt.md](prompt.md) lays out
through its `neovim` command and `adroit-chat:neovim` event. A page reaches
only the editors it opened, and they close with its window. Neovim starts as
`prompt.neovim` names it then; when it cannot start, or quits, the window
writes the prompt in the Chat's own input, the draft kept, until the setting
is changed again.

The window's page builds its connection with `@adroit-app/chat-tauri`'s
`tauriChat()`: ACP v2 with acp-adapter, an agent that speaks only v1
through `fromV1`. An ask the agent withdraws with `$/cancel_request` is
answered as ACP has a client answer a cancelled request, and its signal is
aborted, so the Chat shows it as no longer asked and an answer given after
it goes nowhere. Its `terminalSignIn` runs terminal sign-in methods through
the plugin, as ACP has them: the command the agent was started as, with the
method's arguments after its own and the method's `env` set over the
environment.

A request the plugin makes of the agent that fails is refused to the page
as the agent answered it, its JSON-RPC code, message and data; one the
plugin cannot make has a message of its own. Every such failure, and a
turn the agent ends in error, is logged once at debug (`tracing`, shown
with `RUST_LOG=adroit_chat=debug`), with its code, message and data and
never what the request carried; the old turns a resumed session replays
are not logged again.

## Running Claude Code and terminal sign-ins

A program that runs Claude Code through the `adroit-chat` crate calls
`adroit_chat::run_claude_login` and `adroit_chat::serve_permission_tool`
first thing in `main`, since Claude Code's sign-in and its permission asks
start the program again; one that runs Codex calls
`adroit_chat::run_codex_login`, Goose `adroit_chat::run_goose_login` and
Qwen Code `adroit_chat::run_qwen_login` and Antigravity CLI
`adroit_chat::run_antigravity_login`, since their terminal sign-ins do.
Each takes a lookup that gives the agent the host has set up under an id:
a sign-in names the agent it was offered for by its `id`, and runs that
agent's login as it is set up, or the kind's own as it runs by itself when
the host gives none of that kind.

A host that signs an agent in outside a session asks
`AgentSpec::terminal_sign_in` for the command line: the program started
again, naming the agent by its `id`, for Claude Code, Codex, Goose, Qwen
Code and Antigravity CLI, and none for the other kinds. Qwen Code's line
names no method; the sign-in runs the first that Qwen Code offers to run
in a terminal. `AgentSpec::sign_in` says whether the agent is signed in
for Claude Code and Codex only; every other kind gives none, and asks for
a sign-in when a session opens.
