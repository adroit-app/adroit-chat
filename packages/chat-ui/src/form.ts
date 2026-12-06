/** What a form's number field takes, as the attributes of its `<input type="number">`. */
export interface NumberInput {
  step: string;
  min?: string;
  max?: string;
}

/** The input attributes for an elicitation's `number` or `integer` field. */
export function numberInput(field: {
  type: string;
  minimum?: unknown;
  maximum?: unknown;
}): NumberInput {
  const integer = field.type === "integer";
  // The browser counts an integer's steps from `min`, so a fractional one
  // would shift them off the whole numbers.
  const min = typeof field.minimum === "number" ? field.minimum : null;
  const max = typeof field.maximum === "number" ? field.maximum : null;
  const inMin = min !== null && integer ? Math.ceil(min) : min;
  const inMax = max !== null && integer ? Math.floor(max) : max;
  return {
    step: integer ? "1" : "any",
    ...(inMin === null ? {} : { min: String(inMin) }),
    ...(inMax === null ? {} : { max: String(inMax) }),
  };
}
