# Take a session handed over through a link that only resumes

Status: Accepted

## Context

Adroit runs agents' sessions itself, and hands one over to the app once it
has released it, for the user to go on with it in a window. Adroit needs a
way to name that session to the app whether the app runs or not, and on
every system, without knowing where the app is installed or how it was
started.

## Decision

The app registers the `adroit-chat://` scheme with the system, and takes
one link: `adroit-chat://resume`, naming an agent the command line runs by
name, an existing folder and a session id. It opens a window continuing
that session, or brings forward the window that holds it. A link that
does not hold to this exactly is refused in a start form that says why;
nothing it carries is run or passed on but the session id, as the agent's
session to continue.

## Alternatives considered

- Have Adroit start the program with `--resume`. It would have to find the
  program on each system, and a page or another app could not hand a
  session over at all.
- Take any command line through a link. Any web page can open a link, so
  a link that starts an ACP agent's command, or passes options on, would
  run whatever a page writes into it.
- A local socket or service the app listens on. A port or socket open on
  a workstation is a surface of its own, and it reaches only an app that
  already runs.

## Consequences

- Opening a link never does more than continuing one of the user's own
  sessions in one of their folders, with their own agent.
- A new agent is reachable by link once the command line names it.
- Installers register the scheme; an app run from a build of its own is
  not reachable by link until registered.
