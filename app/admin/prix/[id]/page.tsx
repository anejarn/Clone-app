import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { DeleteRuleForm, RuleForm } from "@/components/admin/prices/RuleForm";
import { ruleToValues } from "@/lib/admin/price-rule-form";
import { fill, staffDateTime, staffMessages } from "@/lib/i18n/staff";
import { getPriceRule, ruleListingOptions } from "@/lib/server/admin/prices";
import { requireAdminPage } from "@/lib/server/authz";
import { ID_RE } from "@/lib/server/schemas";
import { deleteRuleAction, updateRuleAction } from "../actions";
import { staffTitle } from "@/lib/server/staff-metadata";

export const generateMetadata = staffTitle("Règle de prix");

export default function Page({ params }: PageProps<"/admin/prix/[id]">) {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: { params: Promise<{ id: string }> }) {
  const { organizationId, user } = await requireAdminPage("/admin/prix");
  const locale = user.locale ?? "fr";
  const st = staffMessages(locale);
  const p = st.prices;
  const { id } = await params;
  // Another organization's rule is "not found", as an unknown one.
  const rule = ID_RE.test(id) ? await getPriceRule(organizationId, id) : null;
  if (!rule) notFound();
  const listings = await ruleListingOptions(organizationId);
  return (
    <AdminPage
      title={rule.name}
      locale={locale}
      intro={
        <>
          <Link href="/admin/prix" className="underline underline-offset-2">
            {st.titles["Prix"]}
          </Link>
          {fill(p.rule.changedOn, { kind: p.kind[rule.kind], date: staffDateTime(rule.updatedAt, locale) })}
        </>
      }
    >
      <div className="space-y-6">
        <RuleForm
          action={updateRuleAction.bind(null, rule.id)}
          listings={listings}
          initial={ruleToValues({ ...rule, listingIds: rule.listings.map((l) => l.id) })}
          submitLabel={p.rule.save}
          t={p}
          locale={locale}
        />
        <DeleteRuleForm action={deleteRuleAction.bind(null, rule.id)} t={p.form} />
      </div>
    </AdminPage>
  );
}
