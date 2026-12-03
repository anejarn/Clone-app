import Link from "next/link";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { PatrolScanForm } from "@/components/admin/syndic/PatrolScanForm";
import { box } from "@/components/admin/syndic/SyndicTabs";
import { staffMessages } from "@/lib/i18n/staff";
import { requireAdminPage } from "@/lib/server/authz";
import { staffTitle } from "@/lib/server/staff-metadata";
import { patrolPointByToken } from "@/lib/server/syndic/patrols";

export const generateMetadata = staffTitle("Point de passage");

/** The page a checkpoint's QR code opens: the guard, signed in, records their passage (time and position). */
export default function Page(props: PageProps<"/admin/rondes/[token]">) {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content {...props} />
    </Suspense>
  );
}

async function Content({ params }: PageProps<"/admin/rondes/[token]">) {
  const { token } = await params;
  const access = await requireAdminPage("/admin/rondes");
  const locale = access.user.locale ?? "fr";
  const t = staffMessages(locale).syndic.rounds;
  const point = await patrolPointByToken(access, token);
  return (
    <AdminPage title={point ? point.name : t.point} intro={point?.coproName} locale={locale}>
      <div className={`${box} max-w-xl`}>
        {!point ? (
          <p className="font-semibold text-error" data-testid="patrol-unknown">
            {t.unknown}
          </p>
        ) : !point.active ? (
          <p className="font-semibold text-error">{t.pointInactive}</p>
        ) : (
          <PatrolScanForm token={token} t={{ record: t.record, recording: t.recording, note: t.note, gpsNotice: t.gpsNotice }} />
        )}
      </div>
      <Link href="/admin/rondes" className="mt-4 inline-block text-caption underline">
        {t.back}
      </Link>
    </AdminPage>
  );
}
