//! What any host of the Chat, `<adroit-chat>`, needs, in parts a host takes
//! without the others.
//!
//! - [`agent::AgentSpec`] names the agent: Claude Code, Codex, Gemini CLI,
//!   OpenCode, Goose, Qwen Code, Antigravity CLI, Pi, or any ACP agent; its
//!   [`connection`](agent::AgentSpec::connection) is that agent for any ACP
//!   client to connect to.
//! - [`chat::Chat`] runs an agent in the host's process and is its ACP
//!   client, with one session; [`bridge`] is what crosses between that client
//!   and a page.
//! - [`host`] serves every request the Chat's page makes of its host, by name,
//!   over whatever carries them, with the page's window where one needs it; [`paths`], [`images`],
//!   [`opener`] and [`terminal`] are those services, each a function of what
//!   it is given.
//! - `dialog`, with the `window` feature, is the system's file dialog, which
//!   tells a dialog the system could not open from one the user cancelled.
//! - `neovim`, with the `neovim` feature, runs the prompts the page has
//!   written in Neovim.

pub mod agent;
pub mod bridge;
pub mod chat;
mod chat_v2;
#[cfg(feature = "window")]
pub mod dialog;
pub mod host;
pub mod images;
#[cfg(feature = "neovim")]
pub mod neovim;
pub mod opener;
pub mod paths;
pub mod terminal;

pub use agent::{
    Agent, AgentConnection, AgentSpec, Kind, PastSession, SessionFolder, SessionList, SignIn,
    permission_helper, run_antigravity_login, run_claude_login, run_codex_login, run_goose_login,
    run_qwen_login, serve_permission_tool,
};
pub use chat::{Chat, SessionInfo};
