import Link from "next/link";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { TicketList } from "@/components/admin/syndic/TicketList";
import { staffMessages } from "@/lib/i18n/staff";
import { requireAdminPage } from "@/lib/server/authz";
import { staffTickets } from "@/lib/server/syndic/tickets";
import { staffTitle } from "@/lib/server/staff-metadata";

export const generateMetadata = staffTitle("Tickets des parties communes");

/** Every common-area ticket of the organization's copropriétés (V2-5): associés all of them, an agent those assigned to them. */
export default function Page(props: PageProps<"/admin/syndic/tickets">) {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content {...props} />
    </Suspense>
  );
}

async function Content({ searchParams }: PageProps<"/admin/syndic/tickets">) {
  const access = await requireAdminPage("/admin/syndic/tickets");
  const locale = access.user.locale ?? "fr";
  const t = staffMessages(locale).syndic;
  const all = (await searchParams).tous === "1";
  const rows = await staffTickets(access, { open: !all });
  return (
    <AdminPage title={t.tickets.title} intro={access.user.role === "ADMIN" ? t.tickets.intro : t.tickets.agentIntro} locale={locale}>
      <nav className="mb-4 flex gap-2" aria-label={t.tickets.title}>
        <Link href="/admin/syndic/tickets" aria-current={!all ? "page" : undefined} className={`rounded-full px-3 py-1 text-caption font-semibold ${!all ? "bg-ink text-white" : "border border-line bg-white"}`}>
          {t.tickets.open}
        </Link>
        <Link href="/admin/syndic/tickets?tous=1" aria-current={all ? "page" : undefined} className={`rounded-full px-3 py-1 text-caption font-semibold ${all ? "bg-ink text-white" : "border border-line bg-white"}`}>
          {t.tickets.all}
        </Link>
      </nav>
      <TicketList rows={rows} t={t} locale={locale} showCopro />
    </AdminPage>
  );
}
