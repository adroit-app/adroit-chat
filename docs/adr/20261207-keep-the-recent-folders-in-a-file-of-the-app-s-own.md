# Keep the recent folders in a file of the app's own

Status: Accepted

## Context

The start form asked for the folder every time, though most sessions start
in a few folders the user has worked in before. Offering them needs a list
the app keeps between runs. The configuration folder already holds
`settings.json`, which the user edits by hand and may keep in a dotfiles
repository, and which holds only what the user chose.

## Decision

The app keeps the folders it started sessions in, with the agent that ran
there, in a file of its own in the configuration folder, apart from the
settings. Only the app writes it, by replacing it whole, and a file it
cannot read counts as no folders. The start form offers these folders
merged with those the chosen agent reports sessions in.

## Alternatives considered

- Keep them in `settings.json`. Every session started would rewrite the
  user's own file, and a history is not a choice the user made.
- Keep them only in the system's recent documents. Only macOS has them for
  folders, and only for an app that declares folders as documents it opens.
- Offer only the folders the agent reports. Not every agent lists its
  sessions without a folder, and an ACP agent's command is not known to it.

## Consequences

- Losing or corrupting the file loses only the list, never a setting.
- The list is the app's, not the agent's: a folder worked in from the
  agent's own command line shows only through the agent's sessions.
