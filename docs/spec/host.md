# What a host of the Chat runs

A program that shows `<adroit-chat>` is its host. The `adroit-chat` crate
and `@adroit-app/chat-core/host` give any host what the Chat needs of it, in
parts it takes without the others, wherever its agents run and however its
page reaches them.

## The crate's parts

- **Agents.** An agent the host sets up, of any kind the crate knows, is an
  ACP connection any client connects to, started as it is set up each time
  one does. The host may run its own ACP client over it. An agent's
  program starts in the folder its session works in, or that its
  sessions are listed in, not the host's. A host that runs its own client
  over an agent of kind `acp` names that folder; without one, the program
  starts where the host runs.
- **An in-process client.** The crate's own client runs one session of an
  agent in the host's process, for a host that shows it in one page. It
  tells the agent the page offers the prompts it suggests next, so an
  agent that suggests them sends them to the page.
  It says whether the agent is given a prompt's context, and passes it
  to the agent with the prompt.
- **The host's services.** Every request below, answered by name. Those
  that need the page's window take it as any windowing library gives it,
  and come with the `window` feature, which brings the GUI libraries they
  use; without it they are refused, as a host away from the user would.
- **Neovim prompts.** With the `neovim` feature, the crate runs the Neovim a
  page writes its prompt in, and answers the page's requests of it (see
  [prompt.md](prompt.md)).

## Requests

The page asks its host through a transport the host supplies: a request
by name with its arguments, answered once. A host passes a request it does
not answer itself to the crate's services; one the crate adds is then
served without code of the host's.

| Request | Arguments | Answer |
| --- | --- | --- |
| `complete_path` | `root`, `query`, `hidden` (`typed` or `always`, optional) | the Chat's completion items: the entries that complete `query`, a path relative to `root` that may lead above it with `..`, leaving out what Git ignores; nothing for an absolute path |
| `existing_files` | `paths`, absolute | those of them that are there |
| `find_files` | `root`, `path` | the absolute paths under `root` that end with `path` |
| `open_location` | `path`, absolute | nothing, once the system opened it |
| `open_link` | `url`, a web or mail link | nothing, once the system opened it; any other link is refused |
| `image_open` | `image`, as the Chat gives an image it shows | nothing, once the system opened it |
| `image_reveal` | `image` | nothing, once the file manager shows it |
| `pick_images` | | `images`, each a `name`, `mimeType` and base64 `data`, and `refused`, why each other file was not read, or why the system could not open the dialog; the file dialog stands in front of the page's window |
| `image_actions` | | `share`: whether the system has a share sheet |
| `image_share` | `image`, `anchor` (`x`, `y`, `width`, `height`) | nothing, once the share sheet shows beside `anchor` in the page's window; refused without a window |
| `copy_image` | `width`, `height`, base64 `rgba` | nothing, once it is on the clipboard |
| `copy_text` | `text` | nothing, once it is on the clipboard |

Requests that need the page's window run where the user is: the clipboard,
the dialog and the share sheet are that machine's.

`complete_path`, `existing_files` and `find_files` only read paths, and
are answered where the files are; every other request acts for the user,
and is answered where the user is. The crate says which sort each request
is, and answers path requests on their own, with no image cache and no
window, refusing every other request: a host whose session runs on another
machine than its page hands the page's path requests to that machine as
they come.

`open_image` asks the host to show an image in a window of its own; how
is the host's, and the crate does not answer it.

## Image actions

`systemImageActions` gives `<adroit-chat>` and `<adroit-image-viewer>` the
image requests above as their `actions`. A host on another machine than
the session's takes them with `local: false`: an image then goes to the
host without its path, for the host to work from its bytes, it is not
shown in the file manager, and its path is not offered to copy.

`pageImageActions` gives a page with no host the browser's share sheet,
through the Web Share API, where the browser shares files: the image is
shared as a file of its bytes, with its type and name. A page reads no
file by its path, so it too counts no path as a file where the user is.
