import type { Abilities, AttachedImage, Submission } from "@adroit-app/chat-core";

/** What a ghost button does: send now, hold until the turn ends, take back, or send again. */
export type GhostAction = "now" | "later" | "back" | "retry";

/** What a queued prompt's ghost shows: how it stands, when it was written, and its buttons. */
export interface Ghost {
  state: "queued" | "later" | "sending" | "failed";
  time: string;
  buttons: Array<{ action: GhostAction; disabled: boolean }>;
}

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
  const sending = prompt.delivery === "now";
  const off = prompt.asking || sending;
  const buttons: Ghost["buttons"] = [];
  if (abilities.delivery) {
    buttons.push({ action: "now", disabled: off });
    buttons.push({ action: "later", disabled: off || prompt.delivery === "later" });
  }
  if (abilities.withdraw) buttons.push({ action: "back", disabled: off });
  const state = sending ? "sending" : prompt.delivery === "later" ? "later" : "queued";
  return { state, time, buttons };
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
