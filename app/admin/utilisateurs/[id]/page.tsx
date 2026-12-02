import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { AuditList } from "@/components/admin/users/AuditList";
import { RoleBadge, TwoFactorBadge } from "@/components/admin/users/Badges";
import { OwnerDocuments } from "@/components/admin/users/OwnerDocuments";
import { SupervisionForm } from "@/components/admin/users/SupervisionForm";
import { ActiveForm, ResetTwoFactorForm, RoleForm } from "@/components/admin/users/UserActions";
import { isStaffRole } from "@/lib/admin/users";
import { fill, plural, staffDate, staffDateTime, staffMessages } from "@/lib/i18n/staff";
import { getOrgUser } from "@/lib/server/admin/users";
import { recentAudit } from "@/lib/server/audit";
import { requireAdminPage } from "@/lib/server/authz";
import { supervisedListingsOf } from "@/lib/server/operations/supervision";
import { taskListings } from "@/lib/server/operations/tasks";
import { ID_RE } from "@/lib/server/schemas";
import { db } from "@/lib/server/db";
import { listOwnerDocuments, OWNER_DOCUMENT_KINDS } from "@/lib/server/owner/documents";
import { staffTitle } from "@/lib/server/staff-metadata";

export const generateMetadata = staffTitle("Fiche utilisateur");

export default function Page({ params }: PageProps<"/admin/utilisateurs/[id]">) {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: { params: Promise<{ id: string }> }) {
  const { organizationId, user: me } = await requireAdminPage("/admin/utilisateurs");
  const { id } = await params;
  // A member of another organization is "not found", as an unknown id.
  const u = ID_RE.test(id) ? await getOrgUser(organizationId, id) : null;
  if (!u) notFound();
  const self = u.id === me.id;
  const locale = me.locale ?? "fr";
  const st = staffMessages(locale);
  const u0 = st.users;
  const x = u0.user;
  const roles = st.audit.roles;
  const formatDate = (d: Date) => staffDate(d, locale);
  const formatDateTime = (d: Date) => staffDateTime(d, locale);
  const agent = u.role === "AGENT" && !u.deactivatedAt;
  const [homes, supervised] = agent ? await Promise.all([taskListings(organizationId), supervisedListingsOf(organizationId, u.id)]) : [[], []];
  const [audit, docs, ownerListings] = await Promise.all([
    recentAudit(organizationId, { targetId: u.id, take: 20 }),
    u.role === "OWNER" ? listOwnerDocuments(organizationId, u.id) : [],
    u.role === "OWNER" ? db.listing.findMany({ where: { organizationId, ownerId: u.id }, select: { id: true, title: true }, orderBy: { title: "asc" } }) : [],
  ]);
  const rows: [string, string][] = [
    [x.email, u.email],
    [x.phone, u.phone ?? "—"],
    [x.created, formatDate(u.createdAt)],
    [x.lastSignIn, u.lastSignInAt ? formatDateTime(u.lastSignInAt) : x.never],
    [x.invitation, u.invitation?.acceptedAt ? `${fill(x.acceptedOn, { date: formatDate(u.invitation.acceptedAt) })}${u.invitation.invitedBy ? fill(x.sentBy, { name: u.invitation.invitedBy.name }) : ""}` : "—"],
    [x.sessions, String(u.sessionCount)],
  ];
  if (u.role === "OWNER" || u.listingCount > 0) rows.push([x.listings, plural(u0.list.listings, u.listingCount, locale)]);

  return (
    <AdminPage
      title={u.name}
      locale={locale}
      intro={
        <>
          <Link href="/admin/utilisateurs" className="underline underline-offset-2">
            {st.titles["Utilisateurs"]}
          </Link>{" "}
          · {u.email}
        </>
      }
    >
      <div className="space-y-5">
        <div className="flex flex-wrap gap-1.5" data-testid="user-badges">
          <RoleBadge role={u.role} label={roles[u.role]} />
          {isStaffRole(u.role) && <TwoFactorBadge enabled={u.twoFactorEnabled} on={u0.twoFactorOn} off={u0.twoFactorOff} />}
          {u.deactivatedAt && (
            <span className="inline-flex items-center rounded-pill bg-[#fdecea] px-2.5 py-0.5 text-micro font-semibold text-error">
              {fill(x.disabledOn, { date: formatDate(u.deactivatedAt) })}
            </span>
          )}
        </div>

        <section className="rounded-lg border border-line bg-white p-4 md:p-6">
          <h2 className="mb-3 text-title-s font-semibold">{x.account}</h2>
          <dl className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-x-4 gap-y-2">
            {rows.map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="text-ink-muted">{k}</dt>
                <dd className="break-words">{v}</dd>
              </div>
            ))}
          </dl>
          {u.role === "OWNER" && u.listingCount > 0 && (
            <p className="mt-3 text-caption text-ink-muted">{x.ownerKeeps}</p>
          )}
        </section>

        {u.role === "PARTNER" && u.partner ? (
          // V2-2: a partner's access is linked to its partner; it is managed (invited, removed) from the partner's page.
          <p className="rounded-lg border border-line bg-white p-4" data-testid="partner-access-note">
            {fill(st.concierge.portal.userNote, { partner: u.partner.name })}{" "}
            <Link href={`/admin/conciergerie/gestion/partenaires/${u.partner.id}`} className="font-semibold underline underline-offset-2">
              {st.concierge.portal.partnerPage}
            </Link>
          </p>
        ) : (
          <RoleForm userId={u.id} role={u.role} self={self} t={u0.forms} roles={roles} />
        )}
        {!self && u.twoFactorEnabled && <ResetTwoFactorForm userId={u.id} t={u0.forms} />}
        {self ? (
          <p className="rounded-lg border border-line bg-white p-4 text-ink-muted md:p-6">
            {x.ownTwoFactor}
            <Link href="/admin/securite" className="font-semibold text-link underline underline-offset-2">
              {x.security}
            </Link>
            .
          </p>
        ) : (
          <ActiveForm userId={u.id} active={!u.deactivatedAt} t={u0.forms} />
        )}

        {agent && <SupervisionForm userId={u.id} homes={homes} supervised={supervised} t={st.supervision} />}

        {u.role === "OWNER" && (
          <OwnerDocuments
            ownerId={u.id}
            listings={ownerListings}
            kinds={OWNER_DOCUMENT_KINDS.map((k) => ({ value: k, label: u0.documentKind[k] }))}
            docs={docs.map((d) => ({
              id: d.id,
              title: d.title,
              kindLabel: u0.documentKind[d.kind],
              listingTitle: d.listingTitle,
              added: formatDateTime(new Date(d.createdAt)),
              size: fill(x.kb, { size: Math.max(1, Math.round(d.sizeBytes / 1024)) }),
            }))}
            t={u0.forms}
          />
        )}

        <section aria-labelledby="user-audit-title">
          <h2 id="user-audit-title" className="mb-3 text-title-s font-semibold">
            {x.history}
          </h2>
          <AuditList entries={audit} locale={locale} />
        </section>
      </div>
    </AdminPage>
  );
}
