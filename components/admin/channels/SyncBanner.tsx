import { AlertTriangle } from "lucide-react";
import Link from "next/link";
import { plural, STAFF_LOCALE_INFO, staffMessages } from "@/lib/i18n/staff";
import { checkAccess } from "@/lib/server/authz";
import { syncAlerts } from "@/lib/server/channels/conflicts";

/**
 * Red banner on every back-office page for the associés (Lot 7) while a double booking is open, a platform's
 * calendar can't be read (failing, or not read for over an hour) or a booking e-mail waits to be handled (lot 7b: its
 * dates may not be blocked). Agents don't see it (Synchronisation is ADMIN only).
 * Reads the session, so it sits behind <Suspense> in the layout.
 */
export async function SyncBanner() {
  const access = await checkAccess(["ADMIN"]);
  if (!access.ok) return null;
  const a = await syncAlerts(access.organizationId);
  const broken = a.failing + a.stale;
  if (!a.openConflicts && !broken && !a.emailsPending) return null;
  const locale = access.user.locale ?? "fr";
  const b = staffMessages(locale).sync.banner;
  return (
    <section aria-label={b.label} lang={locale} dir={STAFF_LOCALE_INFO[locale].dir} className="border-b-2 border-error bg-[#fdecea] px-4 py-3 text-error md:px-8" data-testid="sync-banner">
      <div className="mx-auto flex max-w-[1200px] flex-wrap items-center gap-x-4 gap-y-1">
        <AlertTriangle className="size-5 shrink-0" aria-hidden="true" />
        {a.openConflicts > 0 && (
          <Link href="/admin/synchronisation/conflits" className="font-semibold underline underline-offset-2">
            {plural(b.conflicts, a.openConflicts, locale)}
          </Link>
        )}
        {a.emailsPending > 0 && (
          <Link href="/admin/synchronisation/emails" className="font-semibold underline underline-offset-2">
            {plural(b.emails, a.emailsPending, locale)}
          </Link>
        )}
        {broken > 0 && (
          <Link href="/admin/synchronisation" className="font-semibold underline underline-offset-2">
            {plural(b.broken, broken, locale)}
          </Link>
        )}
      </div>
    </section>
  );
}
