import type { StaffLocale } from "..";
import { errors as ar } from "./ar";
import { errors as en } from "./en";
import { errors as fr } from "./fr";
import { knownFieldErrorText } from "../fields";
import { templatedErrorText } from "./templates";

/**
 * lib/server's business errors for the team (keyed by the French message), then the messages built with values
 * (./templates.ts), then the field validation messages « Libellé : 1 à 160 caractères. » thrown by lib/server's own
 * forms (the syndic's and the residents' services' `text()` helpers: ../fields.ts translates the label and the rule);
 * a message matching none stays French.
 */
export const STAFF_ERRORS: Record<StaffLocale, Record<string, string>> = { fr, ar, en };

export function staffErrorText(message: string, locale: StaffLocale): string {
  return STAFF_ERRORS[locale]?.[message] ?? templatedErrorText(message, locale) ?? knownFieldErrorText(message, locale) ?? message;
}
