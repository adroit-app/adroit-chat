/**
 * What the composer's border says: `busy`, a light running round it while the
 * agent works; `awaiting`, a grey breath when the next move is the user's;
 * `still` otherwise, as before the session is up, while a prompt is on its way,
 * or while an ask or a sign-in waits, which breathes in its own place.
 */
export type ComposerCue = "busy" | "awaiting" | "still";

export function composerCue(at: {
  ready: boolean;
  working: boolean;
  asking: boolean;
  sending: boolean;
}): ComposerCue {
  if (at.working) return "busy";
  return at.ready && !at.asking && !at.sending ? "awaiting" : "still";
}
