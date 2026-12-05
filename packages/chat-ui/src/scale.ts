/** The CSS custom property the Chat's every length is scaled by. */
export const FONT_SCALE_PROPERTY = "--adroit-chat-font-scale";

/**
 * What `--adroit-chat-font-scale` is set to for `scale`; null leaves it to
 * the page, which may set it itself.
 */
export function fontScaleProperty(scale: number | null | undefined): string | null {
  return typeof scale === "number" && Number.isFinite(scale) && scale > 0 ? String(scale) : null;
}
