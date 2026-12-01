import { fieldClass, labelClass } from "@/components/quality/ActionForm";
import type { StaffMessages } from "@/lib/i18n/staff";
import { bpsToPercent, centimesToDirhams } from "@/lib/money";
import type { PromoView } from "@/lib/server/promo";

/** The fields of a promo code (V2-3), inside an ActionForm: empty for a new code, the code's values to edit. */
export function PromoFields({ t, homes, promo }: { t: StaffMessages["direct"]["promo"]; homes: readonly { id: string; title: string }[]; promo?: PromoView }) {
  const value = promo ? (promo.kind === "PERCENT" ? bpsToPercent(promo.percentBps ?? 0) : centimesToDirhams(promo.amountCents ?? 0)) : "";
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="block">
        <span className={labelClass}>{t.code}</span>
        <input name="code" required maxLength={32} defaultValue={promo?.code ?? ""} autoComplete="off" className={`${fieldClass} uppercase`} />
      </label>
      <label className="block">
        <span className={labelClass}>{t.kind}</span>
        <select name="kind" defaultValue={promo?.kind ?? "PERCENT"} className={fieldClass}>
          <option value="PERCENT">{t.percent}</option>
          <option value="FIXED">{t.fixed}</option>
        </select>
      </label>
      <label className="block">
        <span className={labelClass}>{t.value}</span>
        <input name="value" required inputMode="decimal" defaultValue={value} className={fieldClass} />
      </label>
      <label className="block">
        <span className={labelClass}>{t.minNights}</span>
        <input name="minNights" inputMode="numeric" defaultValue={promo?.minNights ?? 1} className={fieldClass} />
      </label>
      <label className="block">
        <span className={labelClass}>{t.validFrom}</span>
        <input type="date" name="validFrom" defaultValue={promo?.validFrom ?? ""} className={fieldClass} />
      </label>
      <label className="block">
        <span className={labelClass}>{t.validUntil}</span>
        <input type="date" name="validUntil" defaultValue={promo?.validUntil ?? ""} className={fieldClass} />
      </label>
      <label className="block">
        <span className={labelClass}>{t.maxUses}</span>
        <input name="maxUses" inputMode="numeric" defaultValue={promo?.maxUses ?? ""} className={fieldClass} />
      </label>
      <label className="block">
        <span className={labelClass}>{t.note}</span>
        <input name="note" maxLength={500} defaultValue={promo?.note ?? ""} className={fieldClass} />
      </label>
      <label className="flex items-center gap-2 sm:col-span-2">
        <input type="checkbox" name="oncePerGuest" defaultChecked={promo?.oncePerGuest ?? false} className="size-4 accent-brand" />
        <span>{t.oncePerGuest}</span>
      </label>
      <label className="flex items-center gap-2 sm:col-span-2">
        <input type="checkbox" name="active" defaultChecked={promo?.active ?? true} className="size-4 accent-brand" />
        <span>{t.active}</span>
      </label>
      <fieldset className="sm:col-span-2">
        <legend className={labelClass}>{t.scope}</legend>
        <label className="me-4 inline-flex items-center gap-2">
          <input type="radio" name="scope" value="ALL" defaultChecked={promo ? promo.allListings : true} className="size-4 accent-brand" />
          <span>{t.allListings}</span>
        </label>
        <label className="inline-flex items-center gap-2">
          <input type="radio" name="scope" value="SOME" defaultChecked={promo ? !promo.allListings : false} className="size-4 accent-brand" />
          <span>{t.someListings}</span>
        </label>
        <div className="mt-2 grid gap-1 sm:grid-cols-2">
          {homes.map((h) => (
            <label key={h.id} className="flex items-center gap-2">
              <input type="checkbox" name="listingIds" value={h.id} defaultChecked={promo?.listingIds.includes(h.id) ?? false} className="size-4 accent-brand" />
              <span>{h.title}</span>
            </label>
          ))}
        </div>
      </fieldset>
    </div>
  );
}
