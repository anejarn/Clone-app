import type { BookingTaxView } from "@/lib/server/declarations/tax";
import { formatTaxAmount } from "@/lib/tax/form";
import { fill, plural, type StaffLocale, type StaffMessages } from "@/lib/i18n/staff";
import { isolate } from "@/lib/i18n/staff/text";
import { TaxActions } from "./StayActions";

const jjmmaaaa = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");

/** A tax amount, always with its centimes: « 12,50 MAD », « MAD 12.50 » in English, isolated in Arabic. */
export function taxAmount(centimes: number, locale: StaffLocale): string {
  if (locale === "fr") return formatTaxAmount(centimes);
  if (locale === "ar") return isolate(formatTaxAmount(centimes), locale);
  const a = Math.abs(centimes);
  return `${centimes < 0 ? "-" : ""}MAD ${String(Math.floor(a / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ",")}.${String(a % 100).padStart(2, "0")}`;
}

/**
 * The taxe de séjour of a stay as stored (snapshot), night by night, with « Calculer / Clôturer » (ADMIN). The rates and
 * exemptions come from Paramètres; to be confirmed by Sigma with the commune.
 */
export function TaxSummary({ bookingId, tax, writable, t, locale }: { bookingId: string; tax: BookingTaxView | null; writable: boolean; t: StaffMessages["declarations"]; locale: StaffLocale }) {
  const s = t.summary;
  const amount = (c: number) => taxAmount(c, locale);
  const day = (iso: string) => isolate(jjmmaaaa(iso), locale);
  return (
    <div className="space-y-3" data-testid="tourist-tax">
      {tax ? (
        <>
          <p>
            <span className="text-title-s font-semibold" data-testid="tourist-tax-total">
              {amount(tax.totalCents)}
            </span>{" "}
            <span className="text-ink-muted">
              · {plural(s.guestNights, tax.taxableGuestNights, locale)}
              {plural(s.ofNights, tax.nights, locale)}
              {tax.exemptGuestNights > 0 && plural(s.exempt, tax.exemptGuestNights, locale)}
            </span>
          </p>
          <p className="text-caption text-ink-muted">
            {tax.basis === "TRAVELERS" ? s.fromTravelers : s.fromBooking}
            {tax.closedAt ? fill(s.closedOn, { date: day(tax.closedAt) }) : ""}
          </p>
          {tax.missingRateNights > 0 && (
            <p role="alert" className="text-caption font-medium text-error">
              {plural(s.missingRate, tax.missingRateNights, locale)}
            </p>
          )}
          {tax.lines.length > 0 && (
            <details className="rounded-sm border border-line-soft p-3">
              <summary className="cursor-pointer text-caption font-semibold">{s.byNight}</summary>
              <table className="mt-2 w-full text-caption">
                <thead>
                  <tr className="text-start text-ink-muted">
                    <th className="py-1 font-medium">{s.night}</th>
                    <th className="py-1 font-medium">{s.rate}</th>
                    <th className="py-1 font-medium">{s.taxable}</th>
                    <th className="py-1 text-end font-medium">{s.amount}</th>
                  </tr>
                </thead>
                <tbody>
                  {tax.lines.map((l) => (
                    <tr key={l.night} className="border-t border-line-soft">
                      <td className="py-1">{day(l.night)}</td>
                      <td className="py-1">{l.rateCents === null ? s.noRate : amount(l.rateCents)}</td>
                      <td className="py-1">
                        {l.taxable}
                        {l.exempt > 0 && plural(s.exemptLine, l.exempt, locale)}
                      </td>
                      <td className="py-1 text-end">{amount(l.amountCents)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </details>
          )}
        </>
      ) : (
        <p className="text-ink-muted">{s.notYet}</p>
      )}
      {writable && <TaxActions bookingId={bookingId} computed={!!tax} closed={!!tax?.closedAt} t={t.buttons} />}
      <p className="text-caption text-ink-muted">{s.ratesNote}</p>
    </div>
  );
}
