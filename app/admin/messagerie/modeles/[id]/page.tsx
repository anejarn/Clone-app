import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { DeleteTemplateButton, TemplateForm } from "@/components/admin/messaging/MessagingPanels";
import { TRIGGER_LABEL } from "@/lib/messaging/labels";
import { DEFAULT_SEND_MINUTES } from "@/lib/messaging/schedule";
import { formatTimeOfDay } from "@/lib/operations/schedule";
import { requireAdminPage } from "@/lib/server/authz";
import { getTemplate } from "@/lib/server/messaging/templates";
import { ID_RE } from "@/lib/server/schemas";
import { staffTitle } from "@/lib/server/staff-metadata";

export const generateMetadata = staffTitle("Modèle de message");

/** One template (associés): texts in French, Spanish and English, time and channel of an automatic message. */
export default function Page({ params }: PageProps<"/admin/messagerie/modeles/[id]">) {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: { params: Promise<{ id: string }> }) {
  const access = await requireAdminPage("/admin/messagerie");
  const { id } = await params;
  const t = ID_RE.test(id) ? await getTemplate(access.organizationId, id) : null;
  if (!t) notFound();
  return (
    <AdminPage title={t.trigger ? TRIGGER_LABEL[t.trigger] : t.name}>
      <p className="mb-4">
        <Link href="/admin/messagerie/modeles" className="font-semibold underline underline-offset-2">
          ← Modèles
        </Link>
      </p>
      <TemplateForm
        t={{
          id: t.id,
          trigger: t.trigger,
          name: t.name,
          enabled: t.enabled,
          sendAt: t.trigger ? formatTimeOfDay(t.sendAtMinutes ?? DEFAULT_SEND_MINUTES[t.trigger] ?? 600) : "",
          channel: t.channel,
          bodies: t.bodies,
          subjects: t.subjects,
        }}
      />
      <div className="mt-6">
        <DeleteTemplateButton templateId={t.id} />
      </div>
    </AdminPage>
  );
}
