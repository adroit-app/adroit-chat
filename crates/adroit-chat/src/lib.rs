//! The Chat, `<adroit-chat>`, connected to a coding agent run in-process
//! through acp-adapter, inside a Tauri webview.
//!
//! - [`chat::Chat`] runs an agent and is its ACP client, with one session.
//! - [`bridge`] is what crosses between that client and the webview.
//! - [`agent::AgentSpec`] names the agent: Claude Code, Codex, Gemini CLI,
//!   OpenCode, Goose, Qwen Code, Antigravity CLI, Pi, or any ACP agent.
//! - [`plugin`] is the Tauri plugin a window shows the Chat with: its
//!   commands, and the Chat's page served under `adroit-chat://`.

pub mod agent;
pub mod bridge;
pub mod chat;
mod chat_v2;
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
