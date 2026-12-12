# What a host of the Chat runs

A program that shows `<adroit-chat>` is its host. The `adroit-chat` crate
and `@adroit-app/chat-core/host` give any host what the Chat needs of it, in
parts it takes without the others, wherever its agents run and however its
page reaches them.

## The crate's parts

- **Agents.** An agent the host sets up, of any kind the crate knows, is an
  ACP connection any client connects to, started as it is set up each time
  one does. The host may run its own ACP client over it.
- **An in-process client.** The crate's own client runs one session of an
  agent in the host's process, for a host that shows it in one page.
- **The host's services.** Completing and finding paths under a folder the
  request names, opening a file or a link, and opening or revealing an image
  shown in the Chat, answered by name as below. They need no window and no
  Tauri.
- **The Tauri plugin**: the services, the requests
  that need a window, and the in-process sessions, each bound to the window
  that shows it, carried to a webview. It serves the
  Chat's built page too.

## Requests

The page asks its host through a transport the host supplies: a request
by name with its arguments, answered once. The Tauri plugin's commands are
one such transport; a host that serves its page from elsewhere answers the
same requests over its own.

Served anywhere, with the crate's services:

| Request | Arguments | Answer |
| --- | --- | --- |
| `complete_path` | `root`, `query`, `hidden` (`typed` or `always`, optional) | the Chat's completion items: the entries of `root` that complete `query`, leaving out what Git ignores |
| `existing_files` | `paths`, absolute | those of them that are there |
| `find_files` | `root`, `path` | the absolute paths under `root` that end with `path` |
| `open_location` | `path`, absolute | nothing, once the system opened it |
| `open_link` | `url`, a web or mail link | nothing, once the system opened it; any other link is refused |
| `image_open` | `image`, as the Chat gives an image it shows | nothing, once the system opened it |
| `image_reveal` | `image` | nothing, once the file manager shows it |

Served beside a window, by the Tauri plugin:

| Request | Arguments | Answer |
| --- | --- | --- |
| `pick_images` | | `images`, each a `name`, `mimeType` and base64 `data`, and `refused`, why each other file was not read |
| `image_actions` | | `share`: whether the system has a share sheet |
| `image_share` | `image`, `anchor` (`x`, `y`, `width`, `height`) | nothing, once the share sheet shows |
| `open_image` | `image` | nothing, once a window of its own shows it |
| `copy_image` | `width`, `height`, base64 `rgba` | nothing, once it is on the clipboard |
| `copy_text` | `text` | nothing, once it is on the clipboard |
