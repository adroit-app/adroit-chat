# Agents and folders

The agents a user has set up are kept in a file Adroit Chat and Adroit
share, `agents.toml`, on the machine the agents run on. Both apps offer
the agents it holds in their start forms and write it from their
Preferences, by the rules this page gives; other programs may write it as
well. The folders sessions are offered to start in come from sources each
app sets in its own settings.

## Where it is

| Platform | File |
| --- | --- |
| macOS, Linux | `$XDG_CONFIG_HOME/adroit/agents.toml` (`~/.config/adroit/agents.toml`) |
| Windows | `%APPDATA%\adroit\agents.toml` |

The file is TOML. No file is the same as an empty one. Its first line
names its JSON Schema for editors that check TOML against one
(`#:schema`, `crates/adroit-chat-app/agents.schema.json`). It is checked as
an app's settings are: an agent that does not hold is left out, and is
shown with what is wrong with it in Preferences; a file that is not TOML
applies nothing and is never written over; keys the schema does not know
are kept and ignored. A program that writes it reads it again just before,
and keeps what it does not change as it was written, comments included.

In a path anywhere in the file, a leading `~` is the user's home folder.

## Agents

```toml
#:schema https://raw.githubusercontent.com/adroit-app/adroit-chat/main/crates/adroit-chat-app/agents.schema.json

[[agents]]
id = "claude-work"
name = "Claude (work)"
kind = "claude"
configDir = "~/.claude-work"
defaults = { model = "opus", mode = "plan" }

[[agents]]
id = "pi-gpt"
name = "Pi with GPT"
kind = "pi"
model = "openai/gpt-5.5"
defaults = { thinking = "high" }
```

`agents` is the list the start forms offer, in its order. Each agent has:

| Key | Value |
| --- | --- |
| `id` | How the agent is named on the command line and as the default agent; letters, digits, `-` and `_`, unique in the file |
| `name` | How the start forms and the window's header name it; the kind's name without one |
| `kind` | Which agent it runs: one of the kinds below |
| `defaults` | The values a session starts with that the session can change once it runs, by the id of the session option the agent reports: `mode`, `model`, or any other, such as `thinking` or `effort` |
| `program` | The agent's program, when it is not the kind's own command on the `PATH` |
| `args` | Arguments added to those the kind is started with |
| `env` | Environment variables set over the app's, as a table of strings |

and the values its kind is started with:

| Kind | Runs | Started with |
| --- | --- | --- |
| `claude` | Claude Code | `configDir`: the Claude Code configuration folder, which holds its sign-in |
| `codex` | Codex | `home`: Codex's home folder, which holds its sign-in and configuration |
| `gemini` | Gemini CLI | `model` |
| `qwen` | Qwen Code | `model` |
| `opencode` | OpenCode | — |
| `goose` | Goose | — |
| `antigravity` | Antigravity CLI (`agy acp`) | — |
| `pi` | Pi | `model`, required: a model as Pi names it |
| `acp` | Any agent that speaks ACP | `command`, required: the program and its arguments, as a list |

A `claude` agent runs with `CLAUDE_CODE_ARTIFACT = "1"`, so Claude Code
offers its Artifact tools as it does in a terminal, where its account and
settings allow them; an `env` that sets `CLAUDE_CODE_ARTIFACT` itself, such
as to `"0"`, decides instead.

A default the agent does not offer once the session runs, or a value of it
the agent does not list, is passed over. A value set in the session lasts
for that session.

With no agent in the file, the start forms offer each kind that needs no
value of the user's and whose program is found, as it runs by itself;
`pi` and `acp` are offered once set up.

## Folders

```toml
[folders]
pinned = ["~/notebook", "~/work/site"]
patterns = ["~/ghq/*/*/*"]
commands = [{ name = "ghq", run = ["ghq", "list", "--full-path"] }]
recent = 20
```

The adroit-chat window's start form offers folders from the sources
`folders` sets in its settings (`settings.toml`, see `app.md`), each in a
group of its own, and narrows them all by what is typed in the folder
field, against the path and the name:

| Key | Source |
| --- | --- |
| `recent` | The folders sessions started in lately, the latest first: how many to keep, 20 by default, 0 for none |
| `pinned` | The folders listed, in their order |
| `patterns` | The folders the patterns match: `*` and `?` match within one part of a path |
| `commands` | The folders each command prints, under its `name` |

Beside them, the start forms offer the folders the chosen agent has
sessions in, for an agent that lists them. A folder that is not there is
not offered, and a folder offered by more than one source is offered once.

The folders sessions started in are kept, with the `id` of the agent each
was started with, in `$XDG_STATE_HOME/adroit/recent.json`
(`~/.local/state/adroit/recent.json`; `%LOCALAPPDATA%\adroit\recent.json`
on Windows). Both apps add to it; it is theirs, not to be edited.

### A source command

A command is how anyone adds a source of folders. It is run on the
machine the agents run on, in the user's home folder, with nothing on its
standard input and the app's environment, each time a start form opens.

It prints one folder per line: a path, absolute or starting with `~`, or a
JSON object with `path` and, as it chooses, `name` (how the folder is
shown; its last part by default) and `description` (shown after it).
Blank lines and lines that are neither are skipped.

A command that exits with a failure, or has not finished in 5 seconds,
offers nothing; its group says it failed, with the last line of what it
printed to its standard error.

When a command ends, or is ended, so does every program it started that
is still running, except on Windows: there a program the command leaves
running keeps running after it, so a command for Windows ends what it
starts itself.

## Embedding

The adroit-chat window reads the file, lists the folders from the sources
and records a folder a session starts in. The `adroit-chat` crate takes an
agent in the shape of an entry of `agents` (`adroit_chat::Agent`) and runs
it, and is given the agents set up by the host that embeds it; it does not
read the file. `@adroit-app/session-start` is the start form
that offers them, and `@adroit-app/preferences` the sections that set them
up.
