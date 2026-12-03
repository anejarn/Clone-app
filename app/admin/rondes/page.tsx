import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { PatrolJournal } from "@/components/admin/syndic/PatrolJournal";
import { box } from "@/components/admin/syndic/SyndicTabs";
import { fill, staffDateTime, staffMessages } from "@/lib/i18n/staff";
import { requireAdminPage } from "@/lib/server/authz";
import { staffTitle } from "@/lib/server/staff-metadata";
import { JOURNAL_DAYS, patrolResidences, patrolScans } from "@/lib/server/syndic/patrols";

export const generateMetadata = staffTitle("Rondes de sécurité");

/**
 * Rondes de sécurité, for the guards (agents) and the associés: the residences' checkpoints with their last passage,
 * and the journal — an agent their own passages, an associé everyone's. A passage is recorded from the page a
 * checkpoint's QR code opens (/admin/rondes/<token>), not from here.
 */
export default function Page() {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content />
    </Suspense>
  );
}

async function Content() {
  const access = await requireAdminPage("/admin/rondes");
  const locale = access.user.locale ?? "fr";
  const t = staffMessages(locale).syndic.rounds;
  const [residences, scans] = await Promise.all([patrolResidences(access), patrolScans(access)]);
  const mine = access.user.role !== "ADMIN";
  return (
    <AdminPage title={t.title} intro={t.guardIntro} locale={locale}>
      {residences.length === 0 ? (
        <p className="text-ink-muted">{t.none}</p>
      ) : (
        <div className="space-y-4">
          {residences.map((r) => (
            <section key={r.id} className={box} data-testid="patrol-residence">
              <h2 className="font-semibold">{r.name}</h2>
              <ul className="mt-2 divide-y divide-line">
                {r.points.map((p) => (
                  <li key={p.id} className="flex flex-col gap-0.5 py-2 sm:flex-row sm:items-center sm:justify-between">
                    <span className="font-medium">{p.name}</span>
                    <span className="text-caption text-ink-muted">{p.lastScan ? fill(t.lastScan, { date: staffDateTime(new Date(p.lastScan.at), locale), name: p.lastScan.by }) : t.never}</span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
      <section className="mt-8">
        <h2 className="mb-3 font-semibold">{fill(mine ? t.myJournal : t.journal, { days: JOURNAL_DAYS })}</h2>
        <PatrolJournal rows={scans} t={t} locale={locale} showGuard={!mine} showCopro />
      </section>
    </AdminPage>
  );
}
