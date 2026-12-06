# Read the shared file in the app, and hand the library the agents it runs

Status: Accepted

## Context

Adroit Chat shares the agents a user has set up with Adroit through a file
of their own. The `adroit-chat` crate, which Adroit and other programs
embed, runs agents and signs them in from a terminal, and a terminal
sign-in names the agent it is for. The crate is published to crates.io;
the adroit-chat window is not.

## Decision

The adroit-chat window reads and writes the shared file in its own crate.
The `adroit-chat` crate owns the description of an agent it runs, does not
read the file, and is handed the agents set up by the program that embeds
it, the agent a terminal sign-in names included.

## Alternatives considered

- Read the file in a crate of its own, published beside `adroit-chat` for
  Adroit to take too. A release publishes two crates in order for code
  only the two apps read, and the two apps share the file by its rules
  anyway.
- Read the file in the `adroit-chat` crate. Every program embedding the
  Chat would read a file only the two apps share, and the library would
  decide where a host keeps its settings.

## Consequences

- Adroit builds the agents it hands the crate from the shared file, read
  by the rules the specification gives.
- A host that embeds the Chat passes a lookup of the agents set up to each
  terminal sign-in entry point.
- A kind of agent the crate gains is offered once the window's reading of
  the file and its schema know it.
