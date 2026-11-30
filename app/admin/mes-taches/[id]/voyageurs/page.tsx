import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { CheckinCard } from "@/components/admin/declarations/CheckinCard";
import { TravelerCapture } from "@/components/admin/declarations/TravelerCapture";
import { countries } from "@/lib/declarations/countries";
import { requireAdminPage } from "@/lib/server/authz";
import { stayCheckin } from "@/lib/server/checkin/team";
import { travelersForCapture } from "@/lib/server/declarations/travelers";
import { AppError } from "@/lib/server/errors";
import { ID_RE } from "@/lib/server/schemas";
import { fill, staffMessages } from "@/lib/i18n/staff";
import { isolate } from "@/lib/i18n/staff/text";
import { staffTitle } from "@/lib/server/staff-metadata";

export const generateMetadata = staffTitle("Fiches voyageurs");

const jjmmaaaa = (iso: string) => iso.split("-").reverse().join("/");

/**
 * The check-in screen for the travellers' documents, on a phone: the agent of a welcome task (today or tomorrow, not
 * done) records the stay's fiches and photographs the documents. Not found for anyone else (lib/declarations/access.ts);
 * once the task is done, the agent no longer sees the fiches. No document photo is ever shown here.
 */
export default function Page({ params }: PageProps<"/admin/mes-taches/[id]/voyageurs">) {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: { params: Promise<{ id: string }> }) {
  const access = await requireAdminPage("/admin/mes-taches");
  const locale = access.user.locale ?? "fr";
  const t = staffMessages(locale);
  const d = t.declarations;
  const day = (iso: string) => isolate(jjmmaaaa(iso), locale);
  const { id } = await params;
  if (!ID_RE.test(id)) notFound();
  const data = await travelersForCapture(access, { taskId: id }).catch((e) => {
    if (e instanceof AppError && e.status === 404) return null;
    throw e;
  });
  if (!data) notFound();
  const { stay, travelers } = data;
  // Lot 9a: what the guest sent online, to check against the documents and validate here.
  const checkin = await stayCheckin(access, { taskId: id });
  return (
    <AdminPage
      title={fill(d.task.title, { listing: stay.listingTitle })}
      locale={locale}
      intro={
        <>
          <Link href={`/admin/mes-taches/${id}`} className="underline underline-offset-2">
            {d.task.back}
          </Link>{" "}
          · {stay.guestName ?? t.common.guestNoName} · {fill(d.stay, { from: day(stay.checkIn), to: day(stay.checkOut) })}
        </>
      }
    >
      <div className="space-y-5">
        <p className="rounded-lg border border-line bg-white p-4 text-caption text-ink-muted">{d.task.help}</p>
        <CheckinCard checkin={checkin} scope={{ taskId: id }} writable={stay.status === "CONFIRMED"} t={d} locale={locale} />
        <TravelerCapture
          scope={{ taskId: id }}
          stay={stay}
          travelers={travelers}
          countries={countries(locale)}
          t={d}
          locale={locale}
          canViewDocuments={false}
          writable={stay.status === "CONFIRMED"}
        />
      </div>
    </AdminPage>
  );
}
