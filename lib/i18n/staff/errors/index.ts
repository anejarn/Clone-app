import type { StaffLocale } from "..";
import { errors as ar } from "./ar";
import { errors as en } from "./en";
import { errors as fr } from "./fr";

/** lib/server's business errors for the team (keyed by the French message); a message not listed stays French. */
export const STAFF_ERRORS: Record<StaffLocale, Record<string, string>> = { fr, ar, en };

export function staffErrorText(message: string, locale: StaffLocale): string {
  return STAFF_ERRORS[locale]?.[message] ?? message;
}
