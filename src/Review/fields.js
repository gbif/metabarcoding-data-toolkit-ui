/** The metadata fields of the samples that can be used to compare them in the charts */

// More groups than this cannot be read in a chart
export const MAX_GROUPS = 30;

export const isBlank = value => value === null || value === undefined || `${value}`.trim() === "";
export const byName = new Intl.Collator("en", { numeric: true }).compare;

/**
 * Text like "5,27" is numbers with a decimal comma, if all values of the field can be. "1,234" could
 * also be a thousand, so at least one value must have a comma that is not followed by three digits.
 */
const readDecimalCommas = (values) => {
  const present = values.filter(v => !isBlank(v)).map(v => `${v}`.trim());
  const isDecimalComma = present.every(v => /^-?\d+(,\d+)?$/.test(v)) && present.some(v => /,(?!\d{3}$)/.test(v));
  return isDecimalComma ? values.map(v => isBlank(v) ? null : Number(`${v}`.trim().replace(",", "."))) : values;
};

/** Is the field numbers, or text that divides the samples into groups? Otherwise it cannot be used. */
const getFieldType = (values) => {
  const present = values.filter(v => !isBlank(v));
  const distinct = new Set(present.map(String)).size;
  if (distinct < 2) {
    return null;
  }
  if (present.every(v => typeof v === "number")) {
    return "number";
  }
  return distinct <= MAX_GROUPS ? "groups" : null;
};

/** The values and the type, "number" or "groups", of each field that can be used */
export const getFields = (samples) => Object.fromEntries(Object.entries(samples || {})
  .filter(([field]) => field !== "id")
  .map(([field, text]) => {
    const values = readDecimalCommas(text);
    return [field, { values, type: getFieldType(values) }];
  })
  .filter(([, { type }]) => type));
