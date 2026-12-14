# Offer working folders from sources that commands can add

Status: Superseded by
20261214-offer-only-the-folders-used-lately.md.

## Context

The start form asked for the folder an agent works in through the system's
dialog or a typed path, every time. The folders a person works in are few
and already known somewhere: the ones used lately, the ones they keep
coming back to, the ones a tool such as ghq lays out by a rule. Which tools
and rules a person uses is theirs, not the app's.

## Decision

The start form offers folders from sources, grouped by source and narrowed
by what is typed: the folders used lately, the folders the user lists,
the folders matching patterns the user writes, and the folders commands
the user names print. A command is how anyone adds a source: a program
that prints folders, run on the machine the agent will run on. Choosing a
folder in the system's dialog or writing its path stays.

## Alternatives considered

- Plugins loaded by the app, as script in the page or as WebAssembly. In
  Adroit the page is not on the machine the folders are on, and a plugin
  asks more of its author than a script that prints paths.
- Only sources built into the app. Each way of laying out folders would
  take a change to the app.
- Find source commands on the `PATH` by their name. The app would run
  programs the user never chose.

## Consequences

- A source command is a program the user named; one that fails or takes
  too long empties its own group and leaves the others.
- The folders sessions start in are recorded, to offer as used lately.
- A new layout of folders needs a command or a pattern, not a release.
