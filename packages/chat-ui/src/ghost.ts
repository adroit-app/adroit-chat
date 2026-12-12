import type { Abilities, AttachedImage, PromptDelivery, Submission } from "@adroit-app/chat-core";

/** What a ghost button does: send now, hold until the turn ends, take back, or send again. */
export type GhostAction = "now" | "later" | "back" | "retry";

/** What a queued prompt's ghost shows: how it stands, when it was written, and its buttons. */
export interface Ghost {
  state: "queued" | "later" | "sending" | "failed";
  time: string;
  buttons: Array<{ action: GhostAction; disabled: boolean }>;
  /** What sending it now comes to with this agent: `now`, or `next` where now is taken as next. */
  now?: PromptDelivery;
}

/**
 * The ghost of `prompt` as the agent side delivers: a prompt it was given can
 * be changed or taken back only where the agent gives one back (`recall`);
 * sending now is offered where the agent takes a prompt in during a turn and
 * it would change how this one goes, and holding until the turn ends where
 * the agent takes any prompt in during a turn.
 */
export function ghostOf(prompt: Submission, abilities: Abilities): Ghost {
  const time = clockTime(prompt.at);
  if (prompt.error !== null) {
    return {
      state: "failed",
      time,
      buttons: [
        { action: "retry", disabled: false },
        { action: "back", disabled: false },
      ],
    };
  }
  const delivering = abilities.delivery;
  const given = prompt.delivery === "now" || prompt.delivery === "next";
  const changeable = !given || delivering?.recall !== false;
  const sending = prompt.delivery === "now";
  const off = prompt.asking || sending;
  const buttons: Ghost["buttons"] = [];
  const offersNow =
    delivering !== undefined &&
    changeable &&
    delivering.now !== "later" &&
    (delivering.now === "now" || prompt.delivery !== delivering.now);
  if (offersNow) buttons.push({ action: "now", disabled: off });
  if (delivering !== undefined && changeable && delivering.next !== "later") {
    buttons.push({ action: "later", disabled: off || prompt.delivery === "later" });
  }
  if (abilities.withdraw && changeable) buttons.push({ action: "back", disabled: off });
  const state = sending ? "sending" : prompt.delivery === "later" ? "later" : "queued";
  return { state, time, buttons, ...(offersNow ? { now: delivering.now } : {}) };
}

/** `at` as the hour and minute on a 24-hour clock, in local time. */
export function clockTime(at: number): string {
  const date = new Date(at);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${two(date.getHours())}:${two(date.getMinutes())}`;
}

/** A taken-back prompt's images, attached to the composer again. */
export function reattached(images: Array<{ mimeType: string; data: string }>): AttachedImage[] {
  return images.map(({ mimeType, data }) => {
    const padding = data.endsWith("==") ? 2 : data.endsWith("=") ? 1 : 0;
    return {
      id: crypto.randomUUID(),
      name: "image",
      mimeType,
      data,
      size: Math.floor((data.length * 3) / 4) - padding,
    };
  });
}
