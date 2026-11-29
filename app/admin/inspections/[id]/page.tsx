import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { ActionForm, fieldClass } from "@/components/quality/ActionForm";
import { ID_RE } from "@/lib/ids";
import { fill, staffMessages } from "@/lib/i18n/staff";
import { requireAdminPage } from "@/lib/server/authz";
import { getInspection } from "@/lib/server/quality/inspections";
import { completeInspectionAction, recordCheckAction } from "../actions";
import { staffTitle } from "@/lib/server/staff-metadata";

export const generateMetadata = staffTitle("Inspection");

/** An inspection (Lot 11): each room's reference photo next to the inspector's, the verdict, the note; then « Terminer ». */
export default function Page({ params }: PageProps<"/admin/inspections/[id]">) {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: { params: Promise<{ id: string }> }) {
  const access = await requireAdminPage("/admin/inspections");
  const { id } = await params;
  if (!ID_RE.test(id)) notFound();
  const i = await getInspection(access, id);
  if (!i) notFound();
  const locale = access.user.locale ?? "fr";
  const t = staffMessages(locale);
  const s = t.inspections;
  return (
    <AdminPage title={`${t.qualityLabels.inspectionKind[i.kind]} · ${i.listingTitle}`} intro={i.status === "DONE" ? fill(s.doneIntro, { score: String(i.score) }) : s.todoIntro} locale={locale}>
      <Link href="/admin/inspections" className="mb-4 inline-block font-medium underline underline-offset-2">
        {s.back}
      </Link>
      <ul className="space-y-4" data-testid="inspection-rooms">
        {i.checks.map((c) => (
          <li key={c.id} className="space-y-3 rounded-lg border border-line bg-white p-4" data-room={c.roomName}>
            <h2 className="text-title-s font-semibold">{c.roomName}</h2>
            {c.instructions && <p className="text-caption text-ink-muted">{fill(s.toCheck, { text: c.instructions })}</p>}
            <div className="grid grid-cols-2 gap-3">
              <figure>
                {c.referenceUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={c.referenceUrl} alt={fill(s.referenceAlt, { room: c.roomName })} className="aspect-video w-full rounded-sm object-cover" />
                ) : (
                  <p className="text-caption text-ink-muted">{s.noReference}</p>
                )}
                <figcaption className="text-micro text-ink-muted">{s.asItShouldBe}</figcaption>
              </figure>
              <figure>
                {c.photoUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={c.photoUrl} alt={fill(s.photoAlt, { room: c.roomName })} className="aspect-video w-full rounded-sm object-cover" />
                ) : (
                  <p className="text-caption text-ink-muted">{s.noPhoto}</p>
                )}
                <figcaption className="text-micro text-ink-muted">
                  {s.today}
                  {c.conforms === true ? s.conforms : c.conforms === false ? s.notConforms : ""}
                </figcaption>
              </figure>
            </div>
            {i.canEdit && (
              <ActionForm action={recordCheckAction.bind(null, i.id, c.roomId)} submit={s.saveRoom} label={fill(s.checkLabel, { room: c.roomName })}>
                <input name="photo" type="file" accept="image/jpeg,image/png,image/webp" capture="environment" aria-label={fill(s.photoLabel, { room: c.roomName })} className="block w-full text-body" />
                <fieldset className="flex gap-4">
                  <legend className="sr-only">{s.verdict}</legend>
                  <label className="flex items-center gap-2">
                    <input type="radio" name="conforms" value="yes" defaultChecked={c.conforms === true} /> {s.conform}
                  </label>
                  <label className="flex items-center gap-2">
                    <input type="radio" name="conforms" value="no" defaultChecked={c.conforms === false} /> {s.notConform}
                  </label>
                </fieldset>
                <input name="note" defaultValue={c.note} aria-label={fill(s.noteLabel, { room: c.roomName })} placeholder={s.notePlaceholder} className={fieldClass} maxLength={500} />
              </ActionForm>
            )}
            {!i.canEdit && c.note && <p>{fill(s.note, { text: c.note })}</p>}
          </li>
        ))}
      </ul>
      {i.canEdit && (
        <section className="mt-6 max-w-xl rounded-lg border border-line bg-white p-4">
          <ActionForm action={completeInspectionAction.bind(null, i.id)} submit={s.finish} label={s.finishLabel}>
            <textarea name="notes" aria-label={s.generalNotes} placeholder={s.generalNotes} className="min-h-20 w-full rounded-sm border border-ink-faint p-3" maxLength={2000} />
          </ActionForm>
        </section>
      )}
      {i.notes && <p className="mt-4">{fill(s.notes, { text: i.notes })}</p>}
    </AdminPage>
  );
}
