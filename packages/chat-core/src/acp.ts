/**
 * The ACP types the Chat is built on: protocol v2 with its unstable
 * features, as the official SDK defines them. Imported as types only, so
 * nothing of the SDK's runtime reaches a bundle.
 */
export type {
  AvailableCommand,
  BackgroundWork,
  ContentBlock,
  Cost,
  CreateElicitationRequest,
  CreateElicitationResponse,
  ElicitationPropertySchema,
  ElicitationSchema,
  NoticeSeverity,
  PermissionOption,
  PlanEntry,
  PlanUpdateContent,
  PromptResponse,
  RequestPermissionOutcome,
  RequestPermissionRequest,
  RequestPermissionResponse,
  SessionConfigOption,
  SessionUpdate,
  StateUpdate,
  TerminalExitStatus,
  ToolCallContent,
  ToolCallLocation,
  ToolCallStatus,
  ToolCallUpdate,
  ToolKind,
  UpdateSessionNotification,
  Usage,
} from "@agentclientprotocol/sdk/experimental/v2/unstable";

import type { SessionUpdate } from "@agentclientprotocol/sdk/experimental/v2/unstable";

/**
 * The known variant of `SessionUpdate` tagged `tag`. The SDK's unions keep a
 * catch-all for variants a later protocol adds, which a `switch` on the tag
 * cannot narrow away.
 */
export type UpdateOf<Tag extends string> = Extract<SessionUpdate, { sessionUpdate: Tag }>;

import type { ToolCallContent } from "@agentclientprotocol/sdk/experimental/v2/unstable";

/** The known variant of `ToolCallContent` tagged `tag`. */
export type ContentOf<Tag extends string> = Extract<ToolCallContent, { type: Tag }>;

/** ACP v1 with its unstable features, which agents speak today. */
export type * as V1 from "@agentclientprotocol/sdk/unstable";
