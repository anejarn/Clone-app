import { workAsyncStorage } from "next/dist/server/app-render/work-async-storage.external";
import type { StaffLocale } from "@/lib/i18n/staff";

/**
 * The back-office language of the member the current request serves, bound by checkAccess (staff only) the way the
 * request is bound to its organization (lib/server/db-scope.ts: keyed by Next.js's per-request work store), so that
 * an AppError thrown afterwards speaks the member's language (lib/server/errors.ts). Outside a request (worker,
 * scripts, tests) or for guests and owners nothing is bound: messages stay French. No "server-only": errors.ts is
 * loaded by the worker and the tests too.
 */

const STATE_KEY = Symbol.for("sigma.request-locale");
const g = globalThis as unknown as { [STATE_KEY]?: WeakMap<object, StaffLocale> };
const requests: WeakMap<object, StaffLocale> = (g[STATE_KEY] ??= new WeakMap());

function requestKey(): object | undefined {
  try {
    return workAsyncStorage.getStore() ?? undefined;
  } catch {
    return undefined;
  }
}

export function bindRequestStaffLocale(locale: StaffLocale): void {
  const key = requestKey();
  if (key) requests.set(key, locale);
}

/** The bound language, French when none. */
export function requestStaffLocale(): StaffLocale {
  const key = requestKey();
  return (key && requests.get(key)) || "fr";
}
