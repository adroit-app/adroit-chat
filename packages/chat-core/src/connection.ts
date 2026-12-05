import type {
  ContentBlock,
  CreateElicitationRequest,
  CreateElicitationResponse,
  PromptResponse,
  RequestPermissionRequest,
  RequestPermissionResponse,
  UpdateSessionNotification,
} from "./acp.ts";

/**
 * What the Chat calls on the agent's side of one ACP (v2) session. A host
 * builds it from its ACP connection: `prompt` and `cancel` are
 * `session/prompt` and `session/cancel` for `sessionId`.
 */
export interface ChatConnection {
  readonly sessionId: string;
  /**
   * Sends a prompt. Resolves with the user message's id once the agent has
   * inserted it, which may wait until work running ends; rejects with the
   * JSON-RPC error when the agent did not insert it.
   */
  prompt(request: { prompt: ContentBlock[]; idempotencyKey: string }): Promise<PromptResponse>;
  /** Asks the agent to stop the foreground work and drop the prompts it holds. */
  cancel(): Promise<void>;
  /**
   * Routes the agent's calls on this session, and on the subagent sessions
   * it owns, to `client` until the returned function is called. A host that
   * resumes the session replays its history through the same client.
   */
  connect(client: ChatClient): () => void;
}

/** The ACP client methods the Chat answers; a host forwards them from its connection. */
export interface ChatClient {
  sessionUpdate(notification: UpdateSessionNotification): void;
  requestPermission(request: RequestPermissionRequest): Promise<RequestPermissionResponse>;
  createElicitation(request: CreateElicitationRequest): Promise<CreateElicitationResponse>;
}
