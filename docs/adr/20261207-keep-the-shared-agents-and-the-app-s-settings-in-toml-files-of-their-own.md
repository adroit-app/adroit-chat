# Keep the shared agents and the app's settings in TOML files of their own

Status: Accepted. Supersedes
20261206-keep-settings-in-one-json-file-the-preferences-window-writes.md.

## Context

Adroit Chat and Adroit both start agents, and a person who uses both runs
the same agents, signed in the same way. Adroit Chat kept per-kind agent
settings in its own `settings.json`, so an agent set up there was unknown
to Adroit. The settings also hold what is each app's alone, such as its
keys, how it looks, the folders it offers and the agent it starts by
default. People edit these files by hand, and JSON takes no comments and
was written back whole, losing how a person laid the file out.

## Decision

The agents set up are one file of their own, the only thing Adroit Chat
and Adroit share, which both read and write by the rules the
specification gives rather than through code one of them takes from the
other. Everything else that is the app's own, its folder sources and
default agent included, is the app's settings file. Files people edit are
TOML, each naming its JSON Schema for editors, and a program writing one
back changes only what it changes, keeping the rest as it was written,
comments included.

## Alternatives considered

- Keep the agents in each app's own settings. The same account would be
  set up twice and drift apart.
- Share all of the settings in one file. Keys, appearance, folder sources
  and the default agent are each app's own, and each app would carry keys
  only the other reads.
- Have one app read the other's settings. One app would follow the other's
  file layout and releases.
- Keep JSON and add comments through JSONC or JSON5. Editors and
  languages read them unevenly, and the schema tooling for them is thin.
- YAML. Its implicit typing turns values people write into something
  else, and indentation errors are easy to make by hand.
- Write the files back whole. A person's comments and layout would be lost
  on the first change from Preferences.

## Consequences

- An agent set up in one app is offered in the other.
- Two apps write the shared file; each reads it again just before writing,
  so it does not write back what the other changed.
- Adroit reads and writes the shared agents by the specification, and
  keeps what it adds in files of its own.
- A program writing a file back needs a TOML library that keeps a
  document as it was written.
