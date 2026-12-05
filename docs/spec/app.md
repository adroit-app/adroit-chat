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

Started with no agent, as from Finder, it opens a window that says how to
start it, and prints the same.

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

```json
{
  "keymap": {
    "send": ["Enter"],
    "newline": ["Shift+Enter"]
  }
}
```

## Embedding the Chat in another Tauri app

The `adroit-chat` crate is a Tauri plugin. A host starts an agent with
`AgentSpec::start`, registers `adroit_chat::plugin::init` with the session,
grants its window `adroit-chat:default`, and opens `plugin::page_url()` in a
webview. A program that runs Claude Code this way calls
`adroit_chat::serve_permission_tool` first thing in `main`, since Claude
Code starts the program again to ask its permissions.

A page of the host's own builds its connection with
`@adroit-app/chat-tauri`'s `tauriConnection()` and hands it to the Chat
through `fromV1`.
