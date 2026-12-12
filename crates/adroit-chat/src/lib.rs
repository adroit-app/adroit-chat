//! What a host of the Chat, `<adroit-chat>`, needs:
//!
//! - [`agent::AgentSpec`] names the agent: Claude Code, Codex, Gemini CLI,
//!   OpenCode, Goose, Qwen Code, Antigravity CLI, Pi, or any ACP agent; its
//!   [`connection`](agent::AgentSpec::connection) is that agent for any ACP
//!   client to connect to.
//! - [`chat::Chat`] runs an agent in the host's process and is its ACP
//!   client, with one session; [`bridge`] is what crosses between that client
//!   and a page.
//! - [`host`] serves the requests the Chat's page makes of its host that need
//!   no window, by name, over whatever carries them; [`paths`], [`images`],
//!   [`opener`] and [`terminal`] are those services, each a function of what
//!   it is given.
//! - [`plugin`] is the Tauri plugin a window shows the Chat with: its
//!   commands, and the Chat's page served under `adroit-chat://`.

pub mod agent;
pub mod bridge;
pub mod chat;
mod chat_v2;
pub mod host;
pub mod images;
pub mod opener;
pub mod paths;
pub mod plugin;
pub mod share;
pub mod terminal;
mod windows;

pub use agent::{
    Agent, AgentSpec, Kind, PastSession, SessionFolder, SessionList, SignIn, permission_helper,
    run_antigravity_login, run_claude_login, run_codex_login, run_goose_login, run_qwen_login,
    serve_permission_tool,
};
pub use chat::{Chat, SessionInfo};
