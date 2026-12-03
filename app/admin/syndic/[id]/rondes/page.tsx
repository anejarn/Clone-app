import { headers } from "next/headers";
import QRCode from "qrcode";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { PatrolJournal } from "@/components/admin/syndic/PatrolJournal";
import { box, SyndicTabs } from "@/components/admin/syndic/SyndicTabs";
import { ActionForm, fieldClass, labelClass } from "@/components/quality/ActionForm";
import { fill, staffDateTime } from "@/lib/i18n/staff";
import { requireAdminPage } from "@/lib/server/authz";
import { staffTitle } from "@/lib/server/staff-metadata";
import { JOURNAL_DAYS, patrolPoints, patrolScans, POINT_NAME_MAX } from "@/lib/server/syndic/patrols";
import { staffCopro } from "@/lib/server/syndic/staff-context";
import { addPatrolPointAction, resetPatrolPointAction, togglePatrolPointAction } from "../../../rondes/actions";

export const generateMetadata = staffTitle("Copropriété");

/** The public origin of the QR codes' links: BETTER_AUTH_URL (configured), else the request's host. */
async function origin() {
  const configured = process.env.BETTER_AUTH_URL?.replace(/\/+$/, "");
  if (configured) return configured;
  const h = await headers();
  return `${h.get("x-forwarded-proto") ?? "http"}://${h.get("x-forwarded-host") ?? h.get("host")}`;
}

/** A copropriété's security rounds (associés): its checkpoints with their QR codes, and the journal of passages. */
export default function Page(props: PageProps<"/admin/syndic/[id]/rondes">) {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content {...props} />
    </Suspense>
  );
}

async function Content({ params }: PageProps<"/admin/syndic/[id]/rondes">) {
  const { id } = await params;
  const { access, locale, t, copro } = await staffCopro(await requireAdminPage("/admin/syndic"), id);
  const k = t.rounds;
  const [points, scans, base] = await Promise.all([patrolPoints(access, id), patrolScans(access, { coproprieteId: id }), origin()]);
  const withQr = await Promise.all(points.map(async (p) => ({ ...p, url: `${base}/admin/rondes/${p.token}`, svg: await QRCode.toString(`${base}/admin/rondes/${p.token}`, { type: "svg", margin: 1, width: 180 }) })));
  return (
    <AdminPage title={copro.name} intro={k.intro} locale={locale}>
      <SyndicTabs coproId={id} active="rounds" t={t} />
      <div className={`${box} mb-6`}>
        <ActionForm action={addPatrolPointAction.bind(null, id)} submit={k.add} className="flex flex-col gap-2 sm:flex-row sm:items-end">
          <div className="grow">
            <label htmlFor="name" className={labelClass}>
              {k.name}
            </label>
            <input id="name" name="name" required maxLength={POINT_NAME_MAX} className={fieldClass} />
          </div>
        </ActionForm>
      </div>
      {withQr.length === 0 ? (
        <p className="text-ink-muted">{k.noPoints}</p>
      ) : (
        <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {withQr.map((p) => (
            <li key={p.id} className={box} data-testid="patrol-point" data-active={p.active}>
              <p className="font-semibold">
                {p.name}
                {!p.active && <span className="ms-2 text-caption font-normal text-error">({k.inactive})</span>}
              </p>
              <p className="text-caption text-ink-muted">{p.lastScan ? fill(k.lastScan, { date: staffDateTime(new Date(p.lastScan.at), locale), name: p.lastScan.by }) : k.never}</p>
              <p className="text-caption text-ink-muted">{p.located ? k.located : k.notLocated}</p>
              <p className="mt-3 text-micro font-medium text-ink-muted">{k.qr}</p>
              {/* The library's own SVG of the link: no user text in it. */}
              <div className="mt-1 size-44 bg-white" data-testid="patrol-qr" dangerouslySetInnerHTML={{ __html: p.svg }} />
              <a href={p.url} className="mt-2 inline-block break-all text-caption underline" data-testid="patrol-link">
                {k.link}
              </a>
              <div className="mt-3 flex flex-wrap gap-2">
                <ActionForm action={togglePatrolPointAction.bind(null, p.id, !p.active)} submit={p.active ? k.disable : k.enable} variant="outline" />
                {p.located && <ActionForm action={resetPatrolPointAction.bind(null, p.id)} submit={k.resetPosition} variant="outline" />}
              </div>
            </li>
          ))}
        </ul>
      )}
      <section className="mt-8">
        <h2 className="mb-3 font-semibold">{fill(k.journal, { days: JOURNAL_DAYS })}</h2>
        <PatrolJournal rows={scans} t={k} locale={locale} />
      </section>
    </AdminPage>
  );
}
