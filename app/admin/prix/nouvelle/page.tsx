import Link from "next/link";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { RuleForm } from "@/components/admin/prices/RuleForm";
import { EMPTY_RULE_VALUES } from "@/lib/admin/price-rule-form";
import { staffMessages } from "@/lib/i18n/staff";
import { ruleListingOptions } from "@/lib/server/admin/prices";
import { requireAdminPage } from "@/lib/server/authz";
import { createRuleAction } from "../actions";
import { staffTitle } from "@/lib/server/staff-metadata";

export const generateMetadata = staffTitle("Nouvelle règle de prix");

export default function Page({ searchParams }: PageProps<"/admin/prix/nouvelle">) {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content searchParams={searchParams} />
    </Suspense>
  );
}

async function Content({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { organizationId, user } = await requireAdminPage("/admin/prix");
  const locale = user.locale ?? "fr";
  const st = staffMessages(locale);
  const [listings, sp] = await Promise.all([ruleListingOptions(organizationId), searchParams]);
  // From a listing's price calendar: ?bien=<id> starts with that listing selected.
  const bien = typeof sp.bien === "string" && listings.some((l) => l.id === sp.bien) ? sp.bien : null;
  const initial = bien ? { ...EMPTY_RULE_VALUES, scope: "SELECTED", listingIds: [bien] } : EMPTY_RULE_VALUES;
  return (
    <AdminPage
      title={st.titles["Nouvelle règle de prix"]}
      locale={locale}
      intro={
        <>
          <Link href="/admin/prix" className="underline underline-offset-2">
            {st.titles["Prix"]}
          </Link>
          {st.prices.rule.newIntro}
        </>
      }
    >
      <RuleForm action={createRuleAction} listings={listings} initial={initial} submitLabel={st.prices.rule.create} t={st.prices} locale={locale} />
    </AdminPage>
  );
}
