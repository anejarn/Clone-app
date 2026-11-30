import Link from "next/link";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { ActionForm, fieldClass, labelClass } from "@/components/quality/ActionForm";
import { fill, staffMad, staffMessages, type StaffMessages } from "@/lib/i18n/staff";
import { isolate } from "@/lib/i18n/staff/text";
import { centimesToDirhams } from "@/lib/money";
import { isoNight } from "@/lib/pricing";
import { bpsToSignedPercent } from "@/lib/revenue/form";
import { staffToday } from "@/lib/server/admin/bookings";
import { requireAdminPage } from "@/lib/server/authz";
import { listRevenueEvents } from "@/lib/server/revenue/settings";
import { addProvisionalEventsAction, createRevenueEventAction, deleteRevenueEventAction, updateRevenueEventAction } from "../actions";
import { staffTitle } from "@/lib/server/staff-metadata";

export const generateMetadata = staffTitle("Événements");


type EventRow = Awaited<ReturnType<typeof listRevenueEvents>>[number];

/** The calendar of local events of the revenue management (Lot 12, associés): add, change, delete, provisional list. */
export default function Page() {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content />
    </Suspense>
  );
}

function EventFields({ e, t }: { e?: EventRow; t: StaffMessages["revenue"] }) {
  const x = t.events;
  const value = e ? (e.adjustmentType === "FIXED" ? (e.amountCents! < 0 ? "-" : "") + centimesToDirhams(Math.abs(e.amountCents!)) : bpsToSignedPercent(e.percentBps!)) : "";
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      <label className="block">
        <span className={labelClass}>{x.name}</span>
        <input name="name" required defaultValue={e?.name} className={fieldClass} />
      </label>
      <label className="block">
        <span className={labelClass}>{x.category}</span>
        <select name="category" defaultValue={e?.category ?? "FESTIVAL"} className={fieldClass}>
          {Object.entries(t.eventCategory).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </label>
      <label className="block">
        <span className={labelClass}>{x.start}</span>
        <input name="startDate" type="date" required defaultValue={e ? isoNight(e.startDate) : undefined} className={fieldClass} />
      </label>
      <label className="block">
        <span className={labelClass}>{x.end}</span>
        <input name="endDate" type="date" required defaultValue={e ? isoNight(e.endDate) : undefined} className={fieldClass} />
      </label>
      <label className="block">
        <span className={labelClass}>{x.type}</span>
        <select name="type" defaultValue={e?.adjustmentType ?? "PERCENT"} className={fieldClass}>
          <option value="PERCENT">{x.percent}</option>
          <option value="FIXED">{x.fixed}</option>
        </select>
      </label>
      <label className="block">
        <span className={labelClass}>{x.value}</span>
        <input name="value" required defaultValue={value} className={fieldClass} />
      </label>
      <label className="block sm:col-span-2">
        <span className={labelClass}>{x.notes}</span>
        <input name="notes" defaultValue={e?.notes} className={fieldClass} />
      </label>
      <label className="flex items-center gap-2 self-end">
        <input type="checkbox" name="toVerify" defaultChecked={e?.toVerify ?? false} className="size-5" />
        {x.verify}
      </label>
    </div>
  );
}

async function Content() {
  const { organizationId, user } = await requireAdminPage("/admin/revenus");
  const locale = user.locale ?? "fr";
  const st = staffMessages(locale);
  const rv = st.revenue;
  const x = rv.events;
  const fr = (d: Date) => isolate(isoNight(d).split("-").reverse().join("/"), locale);
  const formatMad = (c: number) => staffMad(c, locale);
  const today = staffToday();
  const events = await listRevenueEvents(organizationId, { from: isoNight(new Date(today.getTime() - 30 * 86_400_000)) });
  return (
    <AdminPage title={rv.home.events} intro={x.intro} locale={locale}>
      <Link href="/admin/revenus" className="mb-4 inline-block font-medium underline underline-offset-2">
        {rv.back}
      </Link>
      <div className="mb-6">
        <ActionForm action={addProvisionalEventsAction} submit={x.provisional} variant="outline" className="space-y-2" testId="add-provisional" />
      </div>
      <section aria-labelledby="new-event" className="rounded-lg border border-line bg-white p-4 md:p-6">
        <h2 id="new-event" className="text-title-s font-semibold">
          {x.new}
        </h2>
        <ActionForm action={createRevenueEventAction} submit={x.add} className="mt-3 space-y-3" testId="new-event-form">
          <EventFields t={rv} />
        </ActionForm>
      </section>
      <section aria-labelledby="events" className="mt-6 rounded-lg border border-line bg-white p-4 md:p-6">
        <h2 id="events" className="text-title-s font-semibold">
          {fill(x.list, { n: events.length })}
        </h2>
        {events.length === 0 ? (
          <p className="mt-2 text-ink-muted">{x.none}</p>
        ) : (
          <ul className="mt-3 divide-y divide-line" data-testid="revenue-events">
            {events.map((e) => (
              <li key={e.id} className="py-3" data-testid="revenue-event">
                <details>
                  <summary className="cursor-pointer">
                    <span className="font-medium">{e.name}</span>
                    <span className="text-ink-muted">
                      {fill(x.dates, { category: rv.eventCategory[e.category], from: fr(e.startDate), to: fr(e.endDate) })}
                      {e.adjustmentType === "FIXED"
                        ? fill(x.perNight, { amount: `${e.amountCents! >= 0 ? "+" : ""}${formatMad(e.amountCents!)}` })
                        : isolate(`${e.percentBps! >= 0 ? "+" : ""}${bpsToSignedPercent(e.percentBps!)} %`, locale)}
                    </span>
                    {e.toVerify && <span className="ms-2 rounded-pill bg-surface-3 px-2 py-0.5 text-micro font-semibold">{x.toVerify}</span>}
                  </summary>
                  <div className="mt-3 space-y-3">
                    <ActionForm action={updateRevenueEventAction.bind(null, e.id)} submit={x.save} className="space-y-3">
                      <EventFields e={e} t={rv} />
                    </ActionForm>
                    <ActionForm action={deleteRevenueEventAction.bind(null, e.id)} submit={x.delete} variant="link" className="space-y-2" confirmText={x.confirmDelete} />
                  </div>
                </details>
              </li>
            ))}
          </ul>
        )}
      </section>
    </AdminPage>
  );
}
