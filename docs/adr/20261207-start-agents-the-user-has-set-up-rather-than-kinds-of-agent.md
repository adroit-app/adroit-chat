# Start agents the user has set up rather than kinds of agent

Status: Accepted

## Context

The start form offered kinds of agent: Claude Code, Codex, Pi, an ACP
command. A kind does not say how to run it: which of the user's Claude
accounts, which provider and model Pi uses, which command an ACP agent is.
The settings held one set of values per kind at most, so the rest had to be
filled in the form each time, and an agent the user runs two ways could be
set up only one way.

## Decision

An agent the user starts is one they have set up: a kind of agent with the
values that kind needs, under a name of the user's. Each kind declares its
parameters, split into those fixed when the agent starts and those the
session can change once it runs; the latter are the defaults a session
starts with. The start form offers the agents set up. With none set up, it
offers each kind that can start without any value of the user's, as it
runs by itself; a kind that cannot, such as Pi, is offered once set up.

## Alternatives considered

- Ask for the kind's values in the start form each time. Starting a
  session is the step that should take nothing but a choice.
- Keep one set of values per kind in the settings. Two Claude accounts or
  two Pi models cannot both be set up.
- Leave the values a session can change to the session. Every session
  would start where the agent's own configuration puts it, and be changed
  by hand from there each time.

## Consequences

- Each kind's parameters are described once, and the form that sets up an
  agent is built from that description.
- A default a session can change is applied once the session starts, and
  passed over when the agent does not offer it.
- The settings per kind give way to agents set up.
