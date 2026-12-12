/**
 * The custom properties the Chat's styles animate. An unregistered custom
 * property cannot be interpolated, and `@property` in a shadow root is
 * ignored, so they are registered on the document from script.
 */
export const ANIMATED_PROPERTIES: readonly PropertyDefinition[] = [
  /** Where the light running round the composer while the agent works has got to. */
  { name: "--orbit", syntax: "<angle>", inherits: false, initialValue: "0deg" },
  /** How far a long draft fades out at its top and its bottom, where more of it lies. */
  { name: "--fade-top", syntax: "<length>", inherits: false, initialValue: "0px" },
  { name: "--fade-bottom", syntax: "<length>", inherits: false, initialValue: "0px" },
];

/** What of `CSS` the registration needs. */
export interface PropertyRegistry {
  registerProperty(definition: PropertyDefinition): void;
}

/** Registers `ANIMATED_PROPERTIES` with `css`, leaving any already registered as they are. */
export function registerAnimatedProperties(
  css: PropertyRegistry | undefined = globalThis.CSS,
): void {
  if (typeof css?.registerProperty !== "function") return;
  for (const definition of ANIMATED_PROPERTIES) {
    try {
      css.registerProperty(definition);
    } catch {
      // Registered already, by an earlier Chat or by the page: a registration cannot change.
    }
  }
}
