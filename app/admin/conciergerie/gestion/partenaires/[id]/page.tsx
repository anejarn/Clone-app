import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { DeleteButton, PartnerForm } from "@/components/admin/concierge/ConciergeForms";
import { PartnerPortalPanel } from "@/components/admin/concierge/PartnerPortalPanel";
import { AuditList } from "@/components/admin/users/AuditList";
import { recentAudit } from "@/lib/server/audit";
import { requireAdminPage } from "@/lib/server/authz";
import { getPartner } from "@/lib/server/concierge/admin";
import { partnerPortalAdmin } from "@/lib/server/partner/admin";
import { ID_RE } from "@/lib/server/schemas";
import { fill, staffDateTime, staffMad, staffMessages, staffMonth } from "@/lib/i18n/staff";
import { staffTitle } from "@/lib/server/staff-metadata";

export const generateMetadata = staffTitle("Partenaire");

/** One partner (associés): contacts, preferred channel, notes, active; deleted only when it has no service nor request. */
export default function Page({ params }: PageProps<"/admin/conciergerie/gestion/partenaires/[id]">) {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: { params: Promise<{ id: string }> }) {
  const access = await requireAdminPage("/admin/conciergerie/gestion");
  const { id } = await params;
  // Another organization's partner: not found, like an unknown one.
  const partner = ID_RE.test(id) ? await getPartner(access, id) : null;
  if (!partner) notFound();
  // V2-2: the partner's own entries and those naming it (requests assigned, answered, paid; its accesses).
  const [audit, portal] = await Promise.all([recentAudit(access.organizationId, { partnerId: partner.id, take: 30 }), partnerPortalAdmin(access, partner.id)]);
  const locale = access.user.locale ?? "fr";
  const st = staffMessages(locale);
  const c = st.concierge;
  const mad = (n: number) => staffMad(n, locale);
  return (
    <AdminPage title={partner.name} locale={locale}>
      <p className="mb-4">
        <Link href="/admin/conciergerie/gestion" className="font-semibold underline underline-offset-2">
          {c.partners.back}
        </Link>
      </p>
      <div className="max-w-3xl space-y-6">
        <PartnerForm
          partner={{
            id: partner.id,
            name: partner.name,
            type: partner.type,
            phone: partner.phone ?? "",
            whatsapp: partner.whatsapp ?? "",
            email: partner.email ?? "",
            preferredChannel: partner.preferredChannel,
            notes: partner.notes,
            active: partner.active,
          }}
          t={c.forms}
          labels={c}
        />
        <PartnerPortalPanel
          partnerId={partner.id}
          partnerActive={partner.active}
          accounts={portal.accounts.map((a) => ({ id: a.id, name: a.name, email: a.email, lastSignIn: a.lastSignInAt && staffDateTime(a.lastSignInAt, locale), deactivated: !!a.deactivatedAt }))}
          invitations={portal.invitations.map((i) => ({ id: i.id, email: i.email, status: st.users.invitationStatus[i.status], expires: staffDateTime(i.expiresAt, locale), open: i.status === "PENDING" || i.status === "EXPIRED" }))}
          months={portal.months.map((m) => ({ month: m.month, label: staffMonth(new Date(`${m.month}-01T00:00:00Z`), locale), count: m.count, total: mad(m.totalCents), paid: mad(m.paidCents), due: mad(m.dueCents), hasDue: m.dueCents > 0 }))}
          t={c.portal}
          u={st.users.forms}
        />
        {partner.serviceCount === 0 && partner.requestCount === 0 && portal.accounts.length === 0 && portal.invitations.length === 0 && <DeleteButton kind="partner" id={partner.id} label={c.partners.delete} confirm={fill(c.partners.confirmDelete, { name: partner.name })} />}
        <section aria-labelledby="journal-title">
          <h2 id="journal-title" className="mb-3 text-title-s font-semibold">
            {c.portal.activity}
          </h2>
          <AuditList entries={audit} locale={locale} />
        </section>
      </div>
    </AdminPage>
  );
}
