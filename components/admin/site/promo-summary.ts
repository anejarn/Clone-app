import { fill, staffMad, staffNumber, type StaffLocale, type StaffMessages } from "@/lib/i18n/staff";
import { isolate } from "@/lib/i18n/staff/text";
import { bpsToPercent } from "@/lib/money";
import type { PromoView } from "@/lib/server/promo";

/** A promo code in words (V2-3, staff list and page): discount, validity, conditions, uses. */
export function promoSummary(p: PromoView, t: StaffMessages["direct"]["promo"], locale: StaffLocale) {
  const day = (iso: string) => isolate(`${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`, locale);
  const discount = fill(t.off, { value: p.kind === "PERCENT" ? staffNumber(`${bpsToPercent(p.percentBps ?? 0)} %`, locale) : staffMad(p.amountCents ?? 0, locale) });
  const validity =
    p.validFrom && p.validUntil ? fill(t.fromUntil, { from: day(p.validFrom), to: day(p.validUntil) }) : p.validFrom ? fill(t.from, { date: day(p.validFrom) }) : p.validUntil ? fill(t.until, { date: day(p.validUntil) }) : t.always;
  const conditions = [fill(t.minN, { n: p.minNights }), p.oncePerGuest ? t.once : null, p.allListings ? t.allListings : fill(t.homes, { n: p.listingIds.length })].filter(Boolean).join(" · ");
  return { discount, validity, conditions, uses: p.maxUses === null ? String(p.uses) : fill(t.usesOf, { uses: p.uses, max: p.maxUses }) };
}
