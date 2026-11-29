import Link from "next/link";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { TemplateForm } from "@/components/admin/messaging/MessagingPanels";
import type { AutoMessageTrigger } from "@/lib/generated/prisma/enums";
import { TRIGGER_LABEL, TRIGGERS } from "@/lib/messaging/labels";
import { DEFAULT_SEND_MINUTES } from "@/lib/messaging/schedule";
import { formatTimeOfDay } from "@/lib/operations/schedule";
import { requireAdminPage } from "@/lib/server/authz";
import { staffTitle } from "@/lib/server/staff-metadata";

export const generateMetadata = staffTitle("Nouveau modèle");

/** A new reply template, or the template of a moment that has none (?moment=BEFORE_ARRIVAL_1D). */
export default function Page({ searchParams }: PageProps<"/admin/messagerie/modeles/nouveau">) {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content searchParams={searchParams} />
    </Suspense>
  );
}

async function Content({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireAdminPage("/admin/messagerie");
  const sp = await searchParams;
  const trigger = typeof sp.moment === "string" && (TRIGGERS as readonly string[]).includes(sp.moment) ? (sp.moment as AutoMessageTrigger) : null;
  return (
    <AdminPage title={trigger ? TRIGGER_LABEL[trigger] : "Nouvelle réponse"}>
      <p className="mb-4">
        <Link href="/admin/messagerie/modeles" className="font-semibold underline underline-offset-2">
          ← Modèles
        </Link>
      </p>
      <TemplateForm
        t={{ id: null, trigger, name: trigger ? TRIGGER_LABEL[trigger] : "", enabled: true, sendAt: trigger ? formatTimeOfDay(DEFAULT_SEND_MINUTES[trigger] ?? 600) : "", channel: "AUTO", bodies: {}, subjects: {} }}
      />
    </AdminPage>
  );
}
