/** The state every Lot 11 form action returns (components/quality/ActionForm.tsx shows it). */
export interface FormState {
  error?: string;
  message?: string;
  /** Bumped on success, to reset the form. */
  saved?: number;
}

/** "12" → 12, "" → fallback; null when not a whole number in [min, max]. */
export function intField(v: FormDataEntryValue | null, min: number, max: number, fallback: number | null = null): number | null {
  const s = typeof v === "string" ? v.trim() : "";
  if (!s) return fallback;
  if (!/^-?\d+$/.test(s)) return null;
  const n = Number(s);
  return n >= min && n <= max ? n : null;
}

export const str = (v: FormDataEntryValue | null) => (typeof v === "string" ? v : "");
