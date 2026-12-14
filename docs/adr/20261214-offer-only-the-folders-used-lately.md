# Offer only the folders used lately

Status: Accepted. Supersedes
20261207-offer-working-folders-from-sources-that-commands-can-add.md.

## Context

The start form offered folders from several sources: the folders used
lately, folders the user pinned, folders matching patterns, folders that
commands print, and the folders the chosen agent has sessions in. Setting
them up took a section of Preferences, and the form gave them a pane of its
own. The start screen now leads with the prompt; a folder is chosen from a
short list under the field, or typed, or picked in the system's dialog, and
a session needs no folder at all, since one with none starts in a scratch
folder.

## Decision

The start form offers the folders sessions started in lately, and no
other source. Any other folder is typed or picked in the system's dialog.

## Alternatives considered

- Keep the sources behind the folder field. The list under a field is
  narrowed as it is typed in, and grouping it by source makes it a pane
  again.
- Keep pinned folders only. A folder used often is among those used
  lately already.

## Consequences

- The settings keep how many folders used lately are offered, and nothing
  else about folders sessions start in.
- Commands are no longer run as the start form opens.
- A folder the user has never started a session in is reached by typing
  its path or through the system's dialog.
