/** For cards and columns without a value. */
export const NO_VALUE_COLOR = "#cbd5e1";

/** The text as a hex color, with or without transparency, or undefined when it is anything else. */
export function hexColor(input: unknown): string | undefined {
  const text = String(input ?? "").trim();
  return /^#(?:[\da-f]{2}){3,4}$/i.test(text) ? text : undefined;
}

/** Used in turn for choices that have no color in Dataverse. */
const PALETTE = ["#2563eb", "#7c3aed", "#d97706", "#16a34a", "#0891b2", "#db2777", "#4f46e5", "#65a30d"];
export const paletteColor = (i: number): string => PALETTE[i % PALETTE.length];
