# The adroit-chat window

`adroit-chat` opens a window with one coding agent's session in the Chat,
working in a folder. The agent runs inside the program through acp-adapter;
nothing else needs to be installed but the agent itself.

## Starting it

```sh
adroit-chat claude [--model <model>] [--resume <session>]
adroit-chat --acp -- <agent that speaks ACP>…
```

- `claude` runs the user's own Claude Code, signed in as it is, with what
  acp-adapter adds: prompts written while it works are held and can be
  withdrawn or sent at once, and its permission asks come to the window.
- `--acp -- <command>…` runs any agent that speaks ACP, as it is.
- The agent works in the current folder, or in the one `--cwd <dir>` names.
- The window's title is the folder's name and the agent's.
- `--resume <session>` continues one of Claude Code's sessions in the folder:
  the window shows what was said in it before it takes a prompt.
- Closing the window ends the session: the agent is told, and stops.
- About, in the app's menu, says which ACP the agent speaks: its version
  and, with acp-adapter, the revision and the SDK.

Started with no agent, as from Finder, it opens a window that says how to
start it, and prints the same.

## Signing in

When Claude Code is not signed in, the window opens with the Chat asking
for a sign-in instead of a session: with a Claude subscription or an
Anthropic Console account. Either opens a terminal window that runs
Claude Code's own login (`claude auth login`); on a platform where no
terminal can be opened, the Chat shows the command to run instead. Once
the login is done, Continue opens the session. A session whose sign-in
ends between turns asks the same way, and offers the failed prompt again
after.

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

The file is read when the window opens. A missing file means the defaults;
a file that is not a JSON object is ignored, with a warning on the
terminal. Keys it does not know are ignored.

| Key | Value |
| --- | --- |
| `keymap` | The composer's keys: an object with any of `send`, `newline`, `steer` and `stop`, each a list of chords as `<adroit-chat>`'s `keymap` takes them |
| `foldThinking` | `true` starts the agent's thinking folded to its header; it is open by default |
| `toolWrap` | `"scroll"` starts long lines in tool boxes scrolling; they wrap by default |
| `fontScale` | How large the Chat's text is drawn: a number, 1 as designed |

```json
{
  "keymap": {
    "send": ["Enter"],
    "newline": ["Shift+Enter"]
  }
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

## Embedding the Chat in another Tauri app

The `adroit-chat` crate is a Tauri plugin. A host starts an agent with
`AgentSpec::start`, registers `adroit_chat::plugin::init` with the session,
grants its window `adroit-chat:default`, and opens `plugin::page_url()` in a
webview. The plugin closes the session as the app exits; a host that
closes the Chat earlier calls `Chat::close`. A program that runs Claude
Code this way calls
`adroit_chat::run_claude_login` and `adroit_chat::serve_permission_tool`
first thing in `main`, since Claude Code's sign-in and its permission asks
start the program again.

A page of the host's own builds its connection with
`@adroit-app/chat-tauri`'s `tauriChat()`: ACP v2 with acp-adapter, an agent
that speaks only v1 through `fromV1`. Its `terminalSignIn` runs terminal sign-in methods through the
plugin.
