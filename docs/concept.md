# Concept

This document describes what adroit-chat is for and the ideas every design
decision rests on. It is rewritten in place as the concept evolves; decisions
built on it are recorded as ADRs.

## What it is

A chat window for any coding agent that speaks the Agent Client Protocol
(ACP): one window, one session. The data is an ACP **Session**; the component
that shows it is the **Chat**, made of the **Transcript** (the record of what
was said and done), the **Composer** (where a prompt is written) and the
**Ask** (where the agent's questions and permission requests are answered).

The Chat is one web component, `<adroit-chat>`, whose only input is a
connection to an ACP session. The same component runs in a browser, in the
desktop app that opens a window per agent in the current directory, and inside
Adroit as its Chat.

## Who it is for

People who drive coding agents and want to read what the agent did rather
than scroll a terminal: what it said, what it ran and what came back, what it
changed, and what it is waiting for.

## Principles

- **The agent's words are what is read.** Its replies are drawn large and
  whole; its tools, thinking and machinery are quieter, folded, and open on a
  click.
- **What an agent wrote is not trusted.** Its Markdown is rendered with
  policies that keep it from restyling the window, running script or sending
  anything away; the host can loosen them, never silently.
- **The protocol is the contract.** State is built from ACP messages with the
  official SDK's types. Nothing is guessed from tool names that the protocol
  already says.
- **State has no UI.** The rules a transcript changes by live in a pure
  reducer that is tested without a browser; the component only draws it.
- **The design is checked without an agent.** A scripted fake agent plays
  every scenario, so the look can be reviewed and tested on its own.

## What it does not do

- Run an agent, manage sessions or spawn processes. The host connects the
  Chat to a session; in the desktop window that host is the `adroit-chat`
  crate, which runs the agent through acp-adapter.
- Show more than one session in a window.
- Edit files or run terminals itself; it shows what the agent reports.
