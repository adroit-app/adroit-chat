import type { AvailableCommand, ContentBlock } from "./acp.ts";
import { openAsks } from "./asks.ts";
import type { Abilities } from "./connection.ts";
import { isWorking } from "./reduce.ts";
import type { ChatState } from "./state.ts";

/** What an input in the composer's place needs to know of the session. */
export interface InputState {
  /** A session is connected, so a prompt can be sent. */
  connected: boolean;
  /** The agent is working, or waiting on the user, in the foreground. */
  working: boolean;
  /** A prompt can be sent now to stop the work running and run first. */
  canSteer: boolean;
  /** The slash commands the agent last reported. */
  commands: AvailableCommand[];
  /** How many asks the agent waits on the user's answer to. */
  openAsks: number;
}

/** An image sent with a prompt, as ACP's image content carries it. */
export interface ImageAttachment {
  /** Base64 of the image's bytes. */
  data: string;
  mimeType: string;
  uri?: string;
}

/** How a prompt is sent. */
export interface SendOptions {
  /**
   * `after` (the default) lets the agent take it in when the work running
   * allows; `steer` stops the work running and takes it first, when the
   * agent side can.
   */
  delivery?: "after" | "steer";
  images?: ImageAttachment[];
  /** More content to send after the text and images, such as `resource_link`s for paths. */
  resources?: ContentBlock[];
}

export function inputStateOf(state: ChatState | null, abilities: Abilities): InputState {
  const working = state ? isWorking(state) : false;
  return {
    connected: state !== null,
    working,
    canSteer: working && abilities.steer === true,
    commands: state?.commands ?? [],
    openAsks: state ? openAsks(state).length : 0,
  };
}

export function sameInputState(a: InputState, b: InputState): boolean {
  return (
    a.connected === b.connected &&
    a.working === b.working &&
    a.canSteer === b.canSteer &&
    a.commands === b.commands &&
    a.openAsks === b.openAsks
  );
}

/** The prompt `text` and `options` make, and whether it steers; none when there is nothing to send. */
export function promptOf(
  text: string,
  options: SendOptions,
  input: InputState,
): { prompt: ContentBlock[]; steer: boolean } | null {
  const prompt: ContentBlock[] = [];
  if (text.trim()) prompt.push({ type: "text", text });
  for (const image of options.images ?? []) {
    prompt.push({
      type: "image",
      data: image.data,
      mimeType: image.mimeType,
      ...(image.uri !== undefined ? { uri: image.uri } : {}),
    } as ContentBlock);
  }
  prompt.push(...(options.resources ?? []));
  if (prompt.length === 0) return null;
  return { prompt, steer: options.delivery === "steer" && input.canSteer };
}

type Block<Tag extends string> = Extract<ContentBlock, { type: Tag }>;

/**
 * What a prompt sent was written as, to write it again: its text, which
 * `promptOf` puts first, and its images. What its mentions were read into
 * is left out, since the text names them and they are read again on sending.
 */
export function draftOf(prompt: readonly ContentBlock[]): {
  text: string;
  images: Array<{ mimeType: string; data: string }>;
} {
  const first = prompt[0];
  const text = first?.type === "text" ? (first as Block<"text">).text : "";
  const images = prompt.flatMap((b) => {
    if (b.type !== "image") return [];
    const { mimeType, data } = b as Block<"image">;
    return [{ mimeType, data }];
  });
  return { text, images };
}

/** The composer's text once `text`, taken back, is written after what it holds. */
export function restoredDraft(current: string, text: string): string {
  if (!text) return current;
  return current.trim() ? `${current}\n\n${text}` : text;
}
