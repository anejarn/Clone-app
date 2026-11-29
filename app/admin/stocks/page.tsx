import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { ActionForm, fieldClass } from "@/components/quality/ActionForm";
import { fill, staffMessages } from "@/lib/i18n/staff";
import { requireAdminPage } from "@/lib/server/authz";
import { listStock } from "@/lib/server/quality/stocks";
import { countStockAction } from "./actions";
import { staffTitle } from "@/lib/server/staff-metadata";

export const generateMetadata = staffTitle("Stocks");

/**
 * Stocks and consumables (Lot 11): every home's items, the ones to restock first; the team types what it counted (a
 * restock task is created at or below the minimum). Associés add and remove items from each home's Qualité sheet.
 */
export default function Page() {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content />
    </Suspense>
  );
}

async function Content() {
  const access = await requireAdminPage("/admin/stocks");
  const locale = access.user.locale ?? "fr";
  const t = staffMessages(locale);
  const s = t.stocks;
  const items = (await listStock(access.organizationId)).sort((a, b) => Number(b.low) - Number(a.low));
  return (
    <AdminPage title={s.title} intro={s.intro} locale={locale}>
      {items.length === 0 ? (
        <p className="text-ink-muted">{s.empty}</p>
      ) : (
        <ul className="divide-y divide-line-soft rounded-lg border border-line bg-white" data-testid="stocks">
          {items.map((i) => (
            <li key={i.id} className="flex flex-wrap items-end justify-between gap-3 p-3" data-low={i.low}>
              <span>
                <strong>{i.name}</strong> · {i.listingTitle}
                <span className="block text-caption text-ink-muted">
                  {t.qualityLabels.stockCategory[i.category]} · {fill(s.quantity, { quantity: i.quantity, unit: i.unit, min: i.minQuantity })}
                  {i.low && <strong className="text-error">{s.toRestock}</strong>}
                </span>
              </span>
              <ActionForm action={countStockAction.bind(null, i.id)} submit={s.count} variant="outline" className="flex items-end gap-2" label={fill(s.countLabel, { name: i.name })}>
                <input name="quantity" defaultValue={i.quantity} aria-label={fill(s.quantityLabel, { name: i.name })} inputMode="numeric" className={`${fieldClass} w-24`} />
              </ActionForm>
            </li>
          ))}
        </ul>
      )}
    </AdminPage>
  );
}
