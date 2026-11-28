import type { Metadata } from "next";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { ActionForm, fieldClass } from "@/components/quality/ActionForm";
import { STOCK_CATEGORY_LABEL } from "@/lib/quality/labels";
import { requireAdminPage } from "@/lib/server/authz";
import { listStock } from "@/lib/server/quality/stocks";
import { countStockAction } from "./actions";

export const metadata: Metadata = { title: "Stocks" };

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
  const { organizationId } = await requireAdminPage("/admin/stocks");
  const items = (await listStock(organizationId)).sort((a, b) => Number(b.low) - Number(a.low));
  return (
    <AdminPage title="Stocks et consommables" intro="Linge, produits d'accueil, produits ménagers : comptez ce qui reste ; au minimum, une tâche de réapprovisionnement est créée.">
      {items.length === 0 ? (
        <p className="text-ink-muted">Aucun article : les associés les ajoutent depuis la fiche Qualité de chaque logement.</p>
      ) : (
        <ul className="divide-y divide-line-soft rounded-lg border border-line bg-white" data-testid="stocks">
          {items.map((i) => (
            <li key={i.id} className="flex flex-wrap items-end justify-between gap-3 p-3" data-low={i.low}>
              <span>
                <strong>{i.name}</strong> · {i.listingTitle}
                <span className="block text-caption text-ink-muted">
                  {STOCK_CATEGORY_LABEL[i.category]} · {i.quantity} {i.unit} (minimum {i.minQuantity}){i.low && <strong className="text-error"> · à réapprovisionner</strong>}
                </span>
              </span>
              <ActionForm action={countStockAction.bind(null, i.id)} submit="Compter" variant="outline" className="flex items-end gap-2" label={`Compter ${i.name}`}>
                <input name="quantity" defaultValue={i.quantity} aria-label={`Quantité ${i.name}`} inputMode="numeric" className={`${fieldClass} w-24`} />
              </ActionForm>
            </li>
          ))}
        </ul>
      )}
    </AdminPage>
  );
}
