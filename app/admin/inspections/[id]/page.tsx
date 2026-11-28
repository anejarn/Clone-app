import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { ActionForm, fieldClass } from "@/components/quality/ActionForm";
import { ID_RE } from "@/lib/ids";
import { INSPECTION_KIND_LABEL } from "@/lib/quality/labels";
import { requireAdminPage } from "@/lib/server/authz";
import { getInspection } from "@/lib/server/quality/inspections";
import { completeInspectionAction, recordCheckAction } from "../actions";

export const metadata: Metadata = { title: "Inspection" };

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
  return (
    <AdminPage title={`${INSPECTION_KIND_LABEL[i.kind]} · ${i.listingTitle}`} intro={i.status === "DONE" ? `Terminée : ${i.score} % des pièces conformes.` : "Prenez chaque pièce en photo sous le même angle que la référence."}>
      <Link href="/admin/inspections" className="mb-4 inline-block font-medium underline underline-offset-2">
        Retour aux inspections
      </Link>
      <ul className="space-y-4" data-testid="inspection-rooms">
        {i.checks.map((c) => (
          <li key={c.id} className="space-y-3 rounded-lg border border-line bg-white p-4" data-room={c.roomName}>
            <h2 className="text-title-s font-semibold">{c.roomName}</h2>
            {c.instructions && <p className="text-caption text-ink-muted">À vérifier : {c.instructions}</p>}
            <div className="grid grid-cols-2 gap-3">
              <figure>
                {c.referenceUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={c.referenceUrl} alt={`Référence : ${c.roomName}`} className="aspect-video w-full rounded-sm object-cover" />
                ) : (
                  <p className="text-caption text-ink-muted">Pas de photo de référence.</p>
                )}
                <figcaption className="text-micro text-ink-muted">Comme il faut</figcaption>
              </figure>
              <figure>
                {c.photoUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={c.photoUrl} alt={`Inspection : ${c.roomName}`} className="aspect-video w-full rounded-sm object-cover" />
                ) : (
                  <p className="text-caption text-ink-muted">Pas encore de photo.</p>
                )}
                <figcaption className="text-micro text-ink-muted">Aujourd&apos;hui{c.conforms === true ? " · conforme" : c.conforms === false ? " · non conforme" : ""}</figcaption>
              </figure>
            </div>
            {i.canEdit && (
              <ActionForm action={recordCheckAction.bind(null, i.id, c.roomId)} submit="Enregistrer la pièce" label={`Contrôle ${c.roomName}`}>
                <input name="photo" type="file" accept="image/jpeg,image/png,image/webp" capture="environment" aria-label={`Photo ${c.roomName}`} className="block w-full text-body" />
                <fieldset className="flex gap-4">
                  <legend className="sr-only">Verdict</legend>
                  <label className="flex items-center gap-2">
                    <input type="radio" name="conforms" value="yes" defaultChecked={c.conforms === true} /> Conforme
                  </label>
                  <label className="flex items-center gap-2">
                    <input type="radio" name="conforms" value="no" defaultChecked={c.conforms === false} /> Non conforme
                  </label>
                </fieldset>
                <input name="note" defaultValue={c.note} aria-label={`Note ${c.roomName}`} placeholder="Ce qui ne va pas" className={fieldClass} maxLength={500} />
              </ActionForm>
            )}
            {!i.canEdit && c.note && <p>Note : {c.note}</p>}
          </li>
        ))}
      </ul>
      {i.canEdit && (
        <section className="mt-6 max-w-xl rounded-lg border border-line bg-white p-4">
          <ActionForm action={completeInspectionAction.bind(null, i.id)} submit="Terminer l'inspection" label="Terminer">
            <textarea name="notes" aria-label="Remarques générales" placeholder="Remarques générales" className="min-h-20 w-full rounded-sm border border-ink-faint p-3" maxLength={2000} />
          </ActionForm>
        </section>
      )}
      {i.notes && <p className="mt-4">Remarques : {i.notes}</p>}
    </AdminPage>
  );
}
