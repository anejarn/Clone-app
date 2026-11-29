import { staffErrorText } from "@/lib/i18n/staff/errors";
import { requestStaffLocale } from "./request-locale";

/**
 * Domain error with an HTTP-friendly status; API routes turn it into a JSON response. Its message is written in French
 * and, when the request serves a team member (checkAccess binds their language, lib/server/request-locale.ts), in
 * that member's language (lib/i18n/staff/errors); guests, owners, the worker and the tests get the French.
 */
export class AppError extends Error {
  constructor(
    public readonly status: 400 | 401 | 403 | 404 | 409 | 413 | 415 | 422 | 429 | 502 | 503,
    public readonly code: string,
    message: string,
  ) {
    super(staffErrorText(message, requestStaffLocale()));
    this.name = "AppError";
  }
}
