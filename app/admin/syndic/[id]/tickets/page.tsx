import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { box, SyndicTabs } from "@/components/admin/syndic/SyndicTabs";
import { TicketList } from "@/components/admin/syndic/TicketList";
import { ActionForm, fieldClass, labelClass } from "@/components/quality/ActionForm";
import { db } from "@/lib/server/db";
import { requireAdminPage } from "@/lib/server/authz";
import { staffCopro } from "@/lib/server/syndic/staff-context";
import { staffTickets, TICKET_AREAS } from "@/lib/server/syndic/tickets";
import { staffTitle } from "@/lib/server/staff-metadata";
import { createTicketAction } from "../../actions";

export const generateMetadata = staffTitle("Copropriété");

/** The copropriété's common-area tickets (V2-5) and the form for the team to report one. */
export default function Page(props: PageProps<"/admin/syndic/[id]/tickets">) {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content {...props} />
    </Suspense>
  );
}

async function Content({ params }: PageProps<"/admin/syndic/[id]/tickets">) {
  const { id } = await params;
  const { access, locale, t, copro } = await staffCopro(await requireAdminPage("/admin/syndic"), id);
  const [rows, buildings] = await Promise.all([staffTickets(access, { coproprieteId: id }), db.coproBuilding.findMany({ where: { coproprieteId: id, organizationId: access.organizationId }, orderBy: { name: "asc" }, select: { id: true, name: true } })]);
  const k = t.tickets;
  return (
    <AdminPage title={copro.name} locale={locale}>
      <SyndicTabs coproId={id} active="tickets" t={t} />
      <details className={`${box} mb-6`}>
        <summary className="cursor-pointer font-semibold">{k.create}</summary>
        <ActionForm action={createTicketAction.bind(null, id)} submit={k.create} className="mt-3 grid gap-2 sm:grid-cols-2">
          <div>
            <label htmlFor="area" className={labelClass}>
              {k.area}
            </label>
            <select id="area" name="area" className={fieldClass}>
              {TICKET_AREAS.map((a) => (
                <option key={a} value={a}>
                  {t.area[a]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="buildingId" className={labelClass}>
              {k.building}
            </label>
            <select id="buildingId" name="buildingId" className={fieldClass} defaultValue="">
              <option value="">{k.anyBuilding}</option>
              {buildings.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="title" className={labelClass}>
              {k.titleField}
            </label>
            <input id="title" name="title" required minLength={3} maxLength={160} className={fieldClass} />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="description" className={labelClass}>
              {k.description}
            </label>
            <textarea id="description" name="description" rows={3} maxLength={4000} className={`${fieldClass} h-auto py-2`} />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="photos" className={labelClass}>
              {k.photos}
            </label>
            <input id="photos" name="photos" type="file" accept="image/jpeg,image/png,image/webp" multiple className="block w-full text-caption" />
          </div>
        </ActionForm>
      </details>
      <TicketList rows={rows} t={t} locale={locale} showCopro={false} />
    </AdminPage>
  );
}
