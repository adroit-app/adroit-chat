import type { AvailableCommand } from "./acp.ts";
import type { McpAction, McpServer } from "./connection.ts";
import type { ChatError } from "./errors.ts";

/** The Chat's own command that shows the agent's MCP servers. */
export const MCP_COMMAND: AvailableCommand = {
  type: "command",
  name: "mcp",
  description: "Manage the agent's MCP servers",
};

/** `text` is the MCP command and nothing else. */
export function isMcpCommand(text: string): boolean {
  return text.trim() === `/${MCP_COMMAND.name}`;
}

/** The agent's MCP servers, as last read, and how reading and changing them goes. */
export interface McpServers {
  /** They were asked for and the agent has not answered yet. */
  reading: boolean;
  /** What the agent last told; kept while it is read again. */
  servers: McpServer[] | null;
  /** Why the last reading failed. */
  error: ChatError | null;
  /** The change the agent was asked for and has not answered yet. */
  changing: { server: string; action: McpAction } | null;
  /** Why the last change was not made. */
  failed: { server: string; error: ChatError } | null;
  /** The sign-ins under way, at most one for each server, each going on at its `url`. */
  signIns: { server: string; url: string }[];
}

export type McpEvent =
  | { type: "mcp-asked" }
  | { type: "mcp-told"; servers: McpServer[] }
  | { type: "mcp-failed"; error: ChatError }
  | { type: "mcp-change-asked"; server: string; action: McpAction }
  | { type: "mcp-changed"; server: string; signInUrl: string | null }
  | { type: "mcp-change-failed"; server: string; error: ChatError };

const UNREAD: McpServers = {
  reading: false,
  servers: null,
  error: null,
  changing: null,
  failed: null,
  signIns: [],
};

export function reduceMcp(before: McpServers | null, event: McpEvent): McpServers {
  const state = before ?? UNREAD;
  switch (event.type) {
    case "mcp-asked":
      return { ...state, reading: true };
    case "mcp-told":
      return {
        ...state,
        reading: false,
        servers: event.servers,
        error: null,
        signIns: state.signIns.filter(({ server }) =>
          event.servers.some(
            (s) => s.name === server && s.status !== "connected" && s.status !== "disabled",
          ),
        ),
      };
    case "mcp-failed":
      return { ...state, reading: false, error: event.error };
    case "mcp-change-asked":
      return {
        ...state,
        changing: { server: event.server, action: event.action },
        failed: null,
      };
    case "mcp-changed": {
      // An address handed over leaves the sign-in under way until the server connects.
      if (state.changing?.action === "finish_sign_in") return { ...state, changing: null };
      const others = state.signIns.filter(({ server }) => server !== event.server);
      return {
        ...state,
        changing: null,
        signIns:
          event.signInUrl === null
            ? others
            : [...others, { server: event.server, url: event.signInUrl }],
      };
    }
    case "mcp-change-failed":
      return {
        ...state,
        changing: null,
        failed: { server: event.server, error: event.error },
      };
  }
}

/** A server is about to stand otherwise without being asked: it connects, or is signed in to. */
export function mcpSettles(state: McpServers | null): boolean {
  if (!state) return false;
  return state.signIns.length > 0 || (state.servers ?? []).some((s) => s.status === "connecting");
}

/** `url` is a page a browser opens: an MCP server chooses it, so no other scheme is followed. */
export function isSignInPage(url: string): boolean {
  return URL.canParse(url) && /^https?:$/.test(new URL(url).protocol);
}
