# Keep settings in one JSON file the Preferences window writes

Status: Superseded by
20261207-keep-the-shared-agents-and-the-app-s-settings-in-toml-files-of-their-own.md.

## Context

The window's settings were a hand-written `settings.json`, read once when
the window opened; a value it could not use was dropped without a word.
The settings grew to keys, appearance, rendering and how agents run, and a
window to set them was wanted without losing the file people already edit
by hand.

## Decision

The settings stay one JSON file, `settings.json`, which is the only place
they are kept. The Preferences window reads it and writes it back whole;
a JSON Schema the file names in `$schema` describes it, the app checks the
file against that schema, and the Preferences window shows each value that
does not hold where it is, while that value takes its default. A change
from the window, or from the View menu's zoom, is sent to every open Chat
and applies at once.

## Alternatives considered

- A store of the app's own behind the window, with the file only exported.
  Hand edits and keeping the file in a dotfiles repository would stop
  working.
- Refuse a file with any value that does not hold, as a whole. One typo
  would undo every other setting.
- Check the settings with code of the app's own. The schema editors read
  and the checks would drift apart.

## Consequences

- The file holds only what the user chose; a value set back to its
  default is taken out.
- Writing from the window rewrites the file's layout; it holds no
  comments to lose, being JSON.
- A setting added to the app is added to the schema, the window and the
  page that applies it.
