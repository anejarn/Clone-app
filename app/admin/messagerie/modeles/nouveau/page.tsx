import Link from "next/link";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { TemplateForm } from "@/components/admin/messaging/MessagingPanels";
import type { AutoMessageTrigger } from "@/lib/generated/prisma/enums";
import { staffMessages } from "@/lib/i18n/staff";
import { TRIGGERS } from "@/lib/messaging/labels";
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
  const access = await requireAdminPage("/admin/messagerie");
  const locale = access.user.locale ?? "fr";
  const st = staffMessages(locale);
  const m = st.messaging;
  const label = st.bookings.autoTrigger;
  const sp = await searchParams;
  const trigger = typeof sp.moment === "string" && (TRIGGERS as readonly string[]).includes(sp.moment) ? (sp.moment as AutoMessageTrigger) : null;
  return (
    <AdminPage title={trigger ? label[trigger] : m.templates.newReply} locale={locale}>
      <p className="mb-4">
        <Link href="/admin/messagerie/modeles" className="font-semibold underline underline-offset-2">
          {m.templates.back}
        </Link>
      </p>
      <TemplateForm
        t={{ id: null, trigger, name: trigger ? label[trigger] : "", enabled: true, sendAt: trigger ? formatTimeOfDay(DEFAULT_SEND_MINUTES[trigger] ?? 600) : "", channel: "AUTO", bodies: {}, subjects: {} }}
        texts={m.panels.form}
        channels={m.templateChannel}
        placeholders={m.placeholders}
      />
    </AdminPage>
  );
}
