import Link from "next/link";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { ResidentTabs } from "@/components/admin/resident/ResidentTabs";
import type { ResidentRequestStatus, ResidentServiceKind } from "@/lib/generated/prisma/enums";
import { fill, staffDate, staffMad, staffMessages } from "@/lib/i18n/staff";
import { RESIDENT_KINDS } from "@/lib/resident/offers";
import { requireAdminPage } from "@/lib/server/authz";
import { db } from "@/lib/server/db";
import { staffCounts, staffRequests, STAFF_LIST_LIMIT } from "@/lib/server/resident/views";
import { staffTitle } from "@/lib/server/staff-metadata";

export const generateMetadata = staffTitle("Services aux résidents");

const STATUSES: ResidentRequestStatus[] = ["NEW", "QUOTED", "ACCEPTED", "SCHEDULED", "DONE", "DECLINED", "CANCELLED"];

/** The residents' requests (V2-6), associés only: filters by status, service and copropriété. */
export default function Page(props: PageProps<"/admin/services-residents">) {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content {...props} />
    </Suspense>
  );
}

async function Content({ searchParams }: PageProps<"/admin/services-residents">) {
  const access = await requireAdminPage("/admin/services-residents");
  const locale = access.user.locale ?? "fr";
  const t = staffMessages(locale).resident;
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");
  const statusParam = one(sp.statut);
  const status = statusParam === "tous" ? undefined : (STATUSES as string[]).includes(statusParam) ? (statusParam as ResidentRequestStatus) : "OPEN";
  const kind = (RESIDENT_KINDS as readonly string[]).includes(one(sp.service)) ? (one(sp.service) as ResidentServiceKind) : undefined;
  const coproprieteId = /^[A-Za-z0-9_-]{1,64}$/.test(one(sp.copro)) ? one(sp.copro) : undefined;
  const who = one(sp.demandeur);
  const owners = who === "proprietaires" ? true : who === "coproprietaires" ? false : undefined;
  const [list, counts, copros] = await Promise.all([
    staffRequests(access.organizationId, { status, kind, coproprieteId, owners }),
    staffCounts(access.organizationId),
    db.copropriete.findMany({ where: { organizationId: access.organizationId }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);
  return (
    <AdminPage title={t.title} intro={t.intro} locale={locale}>
      <ResidentTabs t={t} active="requests" />
      <p className="mb-4 text-caption text-ink-muted" data-testid="resident-counts">
        {fill(t.list.counts, { new: counts.NEW ?? 0, quoted: counts.QUOTED ?? 0, accepted: counts.ACCEPTED ?? 0, scheduled: counts.SCHEDULED ?? 0 })}
      </p>
      <form className="mb-4 flex flex-wrap items-end gap-3" method="get">
        <label className="text-caption">
          <span className="mb-1 block font-medium">{t.filters.status}</span>
          <select name="statut" defaultValue={statusParam || "OPEN"} className="h-10 rounded-sm border border-ink-faint bg-white px-2">
            <option value="OPEN">{t.filters.open}</option>
            <option value="tous">{t.filters.all}</option>
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {t.status[s]}
              </option>
            ))}
          </select>
        </label>
        <label className="text-caption">
          <span className="mb-1 block font-medium">{t.filters.kind}</span>
          <select name="service" defaultValue={kind ?? ""} className="h-10 rounded-sm border border-ink-faint bg-white px-2">
            <option value="">{t.filters.allKinds}</option>
            {RESIDENT_KINDS.map((k) => (
              <option key={k} value={k}>
                {t.kind[k]}
              </option>
            ))}
          </select>
        </label>
        <label className="text-caption">
          <span className="mb-1 block font-medium">{t.filters.copro}</span>
          <select name="copro" defaultValue={coproprieteId ?? ""} className="h-10 rounded-sm border border-ink-faint bg-white px-2">
            <option value="">{t.filters.allCopros}</option>
            {copros.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <label className="text-caption">
          <span className="mb-1 block font-medium">{t.billing.who}</span>
          <select name="demandeur" defaultValue={who} className="h-10 rounded-sm border border-ink-faint bg-white px-2">
            <option value="">{t.billing.everyone}</option>
            <option value="coproprietaires">{t.billing.coowners}</option>
            <option value="proprietaires">{t.billing.owners}</option>
          </select>
        </label>
        <button type="submit" className="h-10 rounded-sm bg-ink px-4 text-caption font-semibold text-white">
          {t.filters.apply}
        </button>
      </form>
      {list.items.length === 0 ? (
        <p className="rounded-lg border border-line bg-white p-4">{t.list.empty}</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-line bg-white">
          <table className="w-full min-w-[900px] text-caption" data-testid="resident-requests">
            <thead className="bg-surface-2 text-start">
              <tr>
                {[t.list.ref, t.list.created, t.list.resident, t.list.where, t.list.service, t.list.status, t.list.planned, t.list.amount, t.list.margin, t.list.who, t.list.paid].map((h) => (
                  <th key={h} className="px-3 py-2 text-start font-semibold">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {list.items.map((r) => (
                <tr key={r.id} className="border-t border-line-soft" data-testid="resident-request-row" data-status={r.status} data-kind={r.kind}>
                  <td className="px-3 py-2">
                    <Link href={`/admin/services-residents/${r.id}`} className="font-semibold underline">
                      {r.reference}
                    </Link>
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap">{staffDate(new Date(r.createdAt.slice(0, 10) + "T00:00:00Z"), locale)}</td>
                  <td className="px-3 py-2">
                    {r.resident}
                    {r.ownerRequest && <span className="ms-1 rounded-full border border-line px-2 text-micro">{t.billing.ownerTag}</span>}
                  </td>
                  <td className="px-3 py-2">{r.ownerRequest ? r.copropriete : `${r.copropriete} · ${r.lot}`}</td>
                  <td className="px-3 py-2">
                    {t.kind[r.kind]} · <bdi>{r.title}</bdi>
                  </td>
                  <td className="px-3 py-2 font-semibold">{t.status[r.status]}</td>
                  <td className="px-3 py-2 whitespace-nowrap">{r.serviceDate ? `${staffDate(new Date(`${r.serviceDate}T00:00:00Z`), locale)} ${r.window ?? ""}` : "—"}</td>
                  <td className="px-3 py-2 text-end whitespace-nowrap">{r.saleTotalCents !== null ? staffMad(r.saleTotalCents, locale) : "—"}</td>
                  <td className="px-3 py-2 text-end whitespace-nowrap">{r.marginCents !== null ? staffMad(r.marginCents, locale) : "—"}</td>
                  <td className="px-3 py-2">{r.partner ?? r.assignee ?? "—"}</td>
                  <td className="px-3 py-2">{r.paid ? "✓" : r.billing === "OWNER_STATEMENT" ? t.billing.onStatement : ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {list.truncated && <p className="mt-2 text-caption text-ink-muted">{fill(t.list.truncated, { n: STAFF_LIST_LIMIT })}</p>}
    </AdminPage>
  );
}
