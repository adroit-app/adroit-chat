# Check the design in Storybook against a scripted fake agent

Status: Accepted

## Context

The Chat's look has to be reviewed and kept from regressing without a real
agent, which is slow, costs money and never says the same thing twice.
Tests that open a browser open a local port, which must not happen on the
owner's workstation.

## Decision

A scripted fake agent speaks ACP through the same connection a host gives
the Chat, and plays each case the Chat must draw. Storybook shows every
scenario, at its end or played live, in either theme. The stories run as
Vitest browser tests in CI, and are compared with screenshots in a vitro VM,
in the image the baselines were taken in.

## Alternatives considered

- A gallery page of our own. Storybook already gives controls, themes and a
  test runner for the same stories.
- Screenshot tests on the workstation. They open a port, and their fonts
  differ from machine to machine.

## Consequences

- Screenshots compare only in the VM image they were taken in.
- `just shots` takes screenshots from the static build without a port, for
  a person to look at.
