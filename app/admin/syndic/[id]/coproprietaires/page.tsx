import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { AccessForm } from "@/components/admin/syndic/AccessForm";
import { box, SyndicTabs } from "@/components/admin/syndic/SyndicTabs";
import { ActionForm, fieldClass, labelClass } from "@/components/quality/ActionForm";
import { staffNumber } from "@/lib/i18n/staff";
import { coproStructure } from "@/lib/server/syndic/setup";
import { requireAdminPage } from "@/lib/server/authz";
import { staffCopro } from "@/lib/server/syndic/staff-context";
import { staffTitle } from "@/lib/server/staff-metadata";
import { bpsText } from "@/lib/syndic/votes";
import { DOC_LOCALES } from "@/lib/i18n/documents";
import { giveAccessAction, saveOwnerAction, setCouncilAction } from "../../actions";

export const generateMetadata = staffTitle("Copropriété");

/**
 * The copropriétaires of a copropriété (V2-5): contact, lots, conseil syndical, access to their portal (an invitation
 * with role COOWNER for this copropriétaire, or an existing copropriétaire account linked at once).
 */
export default function Page(props: PageProps<"/admin/syndic/[id]/coproprietaires">) {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content {...props} />
    </Suspense>
  );
}

function OwnerFields({ o, l, prefix }: { o: { name: string; email: string | null; phone: string | null; locale: string } | null; l: Awaited<ReturnType<typeof staffCopro>>["t"]["owners"]; prefix: string }) {
  return (
    <>
      <div>
        <label htmlFor={`${prefix}-name`} className={labelClass}>
          {l.name}
        </label>
        <input id={`${prefix}-name`} name="name" required maxLength={120} defaultValue={o?.name} className={fieldClass} />
      </div>
      <div>
        <label htmlFor={`${prefix}-email`} className={labelClass}>
          {l.email}
        </label>
        <input id={`${prefix}-email`} name="email" type="email" maxLength={254} defaultValue={o?.email ?? ""} className={fieldClass} />
      </div>
      <div>
        <label htmlFor={`${prefix}-phone`} className={labelClass}>
          {l.phone}
        </label>
        <input id={`${prefix}-phone`} name="phone" maxLength={30} defaultValue={o?.phone ?? ""} className={fieldClass} />
      </div>
      <div>
        <label htmlFor={`${prefix}-locale`} className={labelClass}>
          {l.locale}
        </label>
        <select id={`${prefix}-locale`} name="locale" defaultValue={o?.locale ?? "fr"} className={fieldClass}>
          {DOC_LOCALES.map((x) => (
            <option key={x} value={x}>
              {l.localeName[x]}
            </option>
          ))}
        </select>
        <p className="mt-1 text-micro text-ink-muted">{l.localeHelp}</p>
      </div>
    </>
  );
}

async function Content({ params }: PageProps<"/admin/syndic/[id]/coproprietaires">) {
  const { id } = await params;
  const { access, locale, t, copro } = await staffCopro(await requireAdminPage("/admin/syndic"), id);
  const s = await coproStructure(access.organizationId, id);
  const l = t.owners;
  return (
    <AdminPage title={copro.name} locale={locale}>
      <SyndicTabs coproId={id} active="owners" t={t} />
      <p className="mb-4 rounded-sm border border-line bg-surface-2 p-3 text-caption text-ink-muted" data-testid="syndic-one-role">
        {l.oneRole}
      </p>
      {s.owners.length === 0 ? (
        <p className={`${box} mb-4`}>{l.none}</p>
      ) : (
        <ul className="mb-6 space-y-3" data-testid="syndic-owners">
          {s.owners.map((o) => (
            <li key={o.id} className={box} data-testid="syndic-owner" data-name={o.name}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="font-semibold">{o.name}</p>
                  <p className="text-caption text-ink-muted">{[o.email, o.phone].filter(Boolean).join(" · ")}</p>
                  <p className="text-caption">
                    {l.lots} : {o.lots.length ? o.lots.map((x) => (x.shareBps < 10_000 ? `${x.number} (${staffNumber(bpsText(x.shareBps), locale)})` : x.number)).join(", ") : l.noLots}
                  </p>
                  {o.council && <p className="text-caption font-semibold">{l.councilYes}</p>}
                  <p className="text-caption">{o.hasAccount ? l.access.linked : o.invitationPending ? l.access.pending : l.access.none}</p>
                </div>
                <div className="flex flex-col items-end gap-2">
                  <ActionForm action={setCouncilAction.bind(null, id, o.id, !o.council)} submit={o.council ? l.removeCouncil : l.makeCouncil} variant="link" />
                  {!o.hasAccount && o.email && <AccessForm action={giveAccessAction.bind(null, id, o.id)} label={l.invite} whatsappLabel={l.whatsapp} />}
                </div>
              </div>
              <details className="mt-2">
                <summary className="cursor-pointer text-caption underline">{l.edit}</summary>
                <ActionForm action={saveOwnerAction.bind(null, id, o.id)} submit={l.save} variant="outline" className="mt-2 grid gap-2 sm:grid-cols-3">
                  <OwnerFields o={o} l={l} prefix={o.id} />
                </ActionForm>
              </details>
            </li>
          ))}
        </ul>
      )}
      <details className={box}>
        <summary className="cursor-pointer font-semibold">{l.add}</summary>
        <ActionForm action={saveOwnerAction.bind(null, id, null)} submit={l.add} className="mt-3 grid gap-2 sm:grid-cols-3" testId="syndic-add-owner">
          <OwnerFields o={null} l={l} prefix="new" />
        </ActionForm>
      </details>
    </AdminPage>
  );
}
