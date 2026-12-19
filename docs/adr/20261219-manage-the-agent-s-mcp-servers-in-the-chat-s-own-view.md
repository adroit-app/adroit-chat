# Manage the agent's MCP servers in the Chat's own view

Status: Accepted

## Context

An MCP server that fails or waits for a sign-in leaves the agent without its
tools. Claude Code's `/mcp` mends that in a terminal; through the Chat it only
tells the user to open one. acp-adapter tells the servers as data and makes
the changes, for the agents that can.

## Decision

The Chat shows the agent's MCP servers itself and asks the agent for the
changes the user makes there. `/mcp` opens them and never reaches the agent.
A connection that cannot manage them has neither.

## Alternatives considered

- Open the agent's terminal for `/mcp`. It takes the conversation away from
  the Chat, and a host on another device may have no terminal.
- Leave the view to the host. Every host would build the same one, and the
  user types the command in the Chat.
- Open a sign-in's page as soon as the agent gives it. The address comes from
  the server being signed in to, and a browser blocks a page no press opened.

## Consequences

- `/mcp` is the Chat's where the connection can manage the servers, over an
  agent's command of the same name; a host's command of that name still
  stands over it.
- Adding and removing servers stays where the agent keeps its configuration.
