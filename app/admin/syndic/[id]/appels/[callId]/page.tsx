import Link from "next/link";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { SyndicTabs, tableClass, td, th } from "@/components/admin/syndic/SyndicTabs";
import { staffDate, staffMad } from "@/lib/i18n/staff";
import { db } from "@/lib/server/db";
import { coproAccounts } from "@/lib/server/syndic/accounts";
import { lotCollator } from "@/lib/server/syndic/common";
import { requireAdminPage } from "@/lib/server/authz";
import { staffCopro } from "@/lib/server/syndic/staff-context";
import { staffTitle } from "@/lib/server/staff-metadata";

export const generateMetadata = staffTitle("Appel de charges");

/** One call (V2-5): its items per lot and copropriétaire, what each has settled (payments to the oldest calls first). */
export default function Page(props: PageProps<"/admin/syndic/[id]/appels/[callId]">) {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content {...props} />
    </Suspense>
  );
}

async function Content({ params }: PageProps<"/admin/syndic/[id]/appels/[callId]">) {
  const { id, callId } = await params;
  const { access, locale, t, copro } = await staffCopro(await requireAdminPage("/admin/syndic"), id);
  const c = t.calls;
  const call = await db.coproCall.findFirst({
    where: { id: callId, coproprieteId: id, organizationId: access.organizationId },
    select: { label: true, kind: true, issueDate: true, dueDate: true, totalCents: true, items: { select: { id: true, amountCents: true, budgetCents: true, worksFundCents: true, lot: { select: { number: true } }, owner: { select: { name: true } } } } },
  });
  if (!call) {
    return (
      <AdminPage title={copro.name} locale={locale}>
        <SyndicTabs coproId={id} active="calls" t={t} />
        <p>{c.notFound}</p>
      </AdminPage>
    );
  }
  const acc = await coproAccounts(access.organizationId, id);
  const state = new Map(acc.owners.flatMap((o) => o.account.debts.map((d) => [d.id, d] as const)));
  const items = [...call.items].sort((a, b) => lotCollator.compare(a.lot.number, b.lot.number) || a.owner.name.localeCompare(b.owner.name));
  return (
    <AdminPage title={call.label} intro={`${t.callKind[call.kind]} · ${c.issue} ${staffDate(call.issueDate, locale)} · ${c.due} ${staffDate(call.dueDate, locale)} · ${staffMad(call.totalCents, locale)}`} locale={locale}>
      <SyndicTabs coproId={id} active="calls" t={t} />
      <Link href={`/admin/syndic/${id}/appels`} className="mb-3 inline-block underline">
        {c.back}
      </Link>
      <div className="overflow-x-auto rounded-lg border border-line bg-white">
        <table className={`${tableClass} min-w-[720px]`} data-testid="syndic-call-items">
          <thead>
            <tr className="border-b border-line">
              <th className={th}>{c.lot}</th>
              <th className={th}>{c.owner}</th>
              <th className={`${th} text-end`}>{c.budgetPart}</th>
              <th className={`${th} text-end`}>{c.fundPart}</th>
              <th className={`${th} text-end`}>{c.total}</th>
              <th className={`${th} text-end`}>{c.paid}</th>
              <th className={`${th} text-end`}>{c.left}</th>
            </tr>
          </thead>
          <tbody>
            {items.map((i) => {
              const d = state.get(i.id);
              return (
                <tr key={i.id} className="border-b border-line-soft">
                  <td className={td}>{i.lot.number}</td>
                  <td className={td}>{i.owner.name}</td>
                  <td className={`${td} text-end`}>{staffMad(i.budgetCents, locale)}</td>
                  <td className={`${td} text-end`}>{staffMad(i.worksFundCents, locale)}</td>
                  <td className={`${td} text-end font-semibold`}>{staffMad(i.amountCents, locale)}</td>
                  <td className={`${td} text-end`}>{staffMad(d?.paidCents ?? 0, locale)}</td>
                  <td className={`${td} text-end ${d?.overdue ? "font-semibold text-error" : ""}`}>{staffMad(d?.outstandingCents ?? 0, locale)}</td>
                </tr>
              );
            })}
            <tr className="font-semibold">
              <td className={td} colSpan={4}>
                {c.total}
              </td>
              <td className={`${td} text-end`}>{staffMad(items.reduce((s, i) => s + i.amountCents, 0), locale)}</td>
              <td colSpan={2} />
            </tr>
          </tbody>
        </table>
      </div>
    </AdminPage>
  );
}
