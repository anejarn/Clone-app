import Link from "next/link";
import { formatRate } from "@/lib/finance/fx";
import { monthShort } from "@/lib/finance/months";
import { bpsToPercent, centimesToDirhams } from "@/lib/money";
import { fill, staffDate, staffDateTime, staffMad, staffMessages, staffNumber, type StaffLocale, type StaffMessages } from "@/lib/i18n/staff";
import { isolate } from "@/lib/i18n/staff/text";
import type { BookingFinanceView, FinanceEntryView } from "@/lib/server/finance/bookings";
import { ReapplyTermsButton, SplitInputsForm } from "./FinanceForms";

/** Server-rendered views of Finances (Lot 6), in the member's language. Amounts to the centime (formatMad). */

const TABS = [
  { href: "/admin/finances", key: "overview" },
  { href: "/admin/finances/depenses", key: "expenses" },
  { href: "/admin/finances/releves", key: "statements" },
  { href: "/admin/finances/journal", key: "journal" },
  { href: "/admin/finances/parametres", key: "settings" },
] as const;

/** The texts of a booking's split form (passed to the client form). */
export type FinanceFormTexts = StaffMessages["finances"]["forms"];

export function FinanceTabs({ current, locale = "fr" }: { current: (typeof TABS)[number]["href"]; locale?: StaffLocale }) {
  const tabs = staffMessages(locale).finances.tabs;
  return (
    <nav aria-label={tabs.nav} className="mb-6 flex flex-wrap gap-2">
      {TABS.map((t) => (
        <Link
          key={t.href}
          href={t.href}
          aria-current={t.href === current ? "page" : undefined}
          className={`inline-flex h-11 items-center rounded-full border px-4 font-medium ${t.href === current ? "border-ink bg-ink text-white" : "border-line bg-white hover:bg-surface-2"}`}
        >
          {tabs[t.key]}
        </Link>
      ))}
    </nav>
  );
}

/** An amount in centimes to the centime: « 1 250,50 MAD », « MAD 1,250.50 » in English, isolated in Arabic. */
export const mad = (c: number, locale: StaffLocale = "fr") => staffMad(c, locale);
const asInput = (c: number | null) => (c === null ? "" : centimesToDirhams(c));
/** « 10/2026 », isolated in Arabic. */
export const monthText = (month: string, locale: StaffLocale) => isolate(monthShort(month), locale);

export function EntriesTable({ entries, testId = "ledger-entries", locale = "fr" }: { entries: FinanceEntryView[]; testId?: string; locale?: StaffLocale }) {
  const f = staffMessages(locale).finances;
  const x = f.entries;
  if (!entries.length) return <p className="text-ink-muted">{x.none}</p>;
  return (
    <div className="overflow-x-auto rounded-lg border border-line bg-white">
      <table className="w-full min-w-[720px] text-caption" data-testid={testId}>
        <thead>
          <tr className="border-b border-line text-start text-ink-muted">
            <th className="px-3 py-2 text-start font-medium">{x.seq}</th>
            <th className="px-3 py-2 text-start font-medium">{x.when}</th>
            <th className="px-3 py-2 text-start font-medium">{x.month}</th>
            <th className="px-3 py-2 text-start font-medium">{x.kind}</th>
            <th className="px-3 py-2 text-start font-medium">{x.account}</th>
            <th className="px-3 py-2 text-start font-medium">{x.label}</th>
            <th className="px-3 py-2 text-start font-medium">{x.by}</th>
            <th className="px-3 py-2 text-end font-medium">{x.amount}</th>
          </tr>
        </thead>
        <tbody>
          {entries.map((e) => (
            <tr key={e.id} className="border-t border-line-soft" data-testid="ledger-entry" data-account={e.account}>
              <td className="px-3 py-1.5">{e.seq}</td>
              <td className="px-3 py-1.5 whitespace-nowrap">{staffDateTime(new Date(e.createdAt), locale)}</td>
              <td className="px-3 py-1.5">
                {monthText(e.period, locale)}
                {e.originPeriod && <span className="block text-ink-muted">{fill(x.adjusts, { month: monthText(e.originPeriod, locale) })}</span>}
              </td>
              <td className="px-3 py-1.5">{f.kind[e.kind]}</td>
              <td className="px-3 py-1.5">{f.account[e.account]}</td>
              <td className="px-3 py-1.5">{e.description}</td>
              <td className="px-3 py-1.5">{e.actorName ?? x.system}</td>
              <td className="px-3 py-1.5 text-end whitespace-nowrap">{mad(e.amountCents, locale)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** A booking's split (booking page, ADMIN): parts, months, terms, inputs, journal entries. */
export function SplitCard({ bookingId, f, source, locale = "fr" }: { bookingId: string; f: BookingFinanceView; source: string; locale?: StaffLocale }) {
  const fin = staffMessages(locale).finances;
  const s = fin.split;
  const pct = (bps: number) => staffNumber(bpsToPercent(bps), locale);
  const dt = (iso: string) => staffDateTime(new Date(iso), locale);
  const isoDate = (iso: string) => staffDate(new Date(`${iso}T00:00:00Z`), locale);
  const line = (label: string, cents: number, testId: string, hint?: string) => (
    <div className="flex justify-between gap-4 border-t border-line-soft py-1.5" data-testid={testId}>
      <dt>
        {label}
        {hint && <span className="block text-caption text-ink-muted">{hint}</span>}
      </dt>
      <dd className="font-medium whitespace-nowrap">{mad(cents, locale)}</dd>
    </div>
  );
  const sublease = f.terms.managementType === "SUBLEASE";
  return (
    <section className="rounded-lg border border-line bg-white p-4 md:p-6" aria-labelledby="finance-title" data-testid="booking-finance" data-status={f.status}>
      <h2 id="finance-title" className="text-title-s font-semibold">
        {s.title}
      </h2>
      <p className="mt-1 text-caption text-ink-muted">
        {fin.splitStatus[f.status]} · {fin.management[f.terms.managementType]}
        {!sublease && fill(s.commission, { rate: pct(f.terms.commissionBps) })}
        {!sublease && f.terms.intro && <span data-testid="split-intro">{fill(s.intro, { rate: pct(f.terms.intro.commissionBps), date: isoDate(f.terms.intro.endsOn) })}</span>}
        {fill(s.cleaning, { who: sublease ? fin.beneficiary.SIGMA : fin.beneficiary[f.terms.cleaningBeneficiary] })}
      </p>
      {f.status === "MISSING_AMOUNT" && (
        <p role="alert" className="mt-3 rounded-sm border border-error bg-[#fdecea] p-3 text-error">
          {s.missingAmount}
        </p>
      )}
      {f.status === "MISSING_RATE" && f.foreignAmount && (
        <p role="alert" className="mt-3 rounded-sm border border-error bg-[#fdecea] p-3 text-error">
          {fill(s.missingRate, { currency: f.foreignAmount.currency, amount: isolate(centimesToDirhams(f.foreignAmount.cents), locale) })}
        </p>
      )}
      {f.status === "COMPLETE" && (
        <dl className="mt-4 max-w-xl" data-testid="split-lines">
          {line(
            s.gross,
            f.grossCents,
            "split-gross",
            f.grossSource
              ? `${fill(s.grossSource, { source: fin.grossSource[f.grossSource] })}${f.foreignAmount ? fill(s.foreign, { amount: isolate(centimesToDirhams(f.foreignAmount.cents), locale), currency: f.foreignAmount.currency, rate: f.inputs.fxRateMicros ? isolate(formatRate(f.inputs.fxRateMicros), locale) : "?" }) : ""}`
              : undefined,
          )}
          {line(s.fee, f.platformFeeCents, "split-fee", fin.feeSource[f.feeSource])}
          {f.cleaningSigmaCents > 0 && line(s.cleaningSigma, f.cleaningSigmaCents, "split-cleaning-sigma")}
          {f.cleaningOwnerCents > 0 && line(s.cleaningOwner, f.cleaningOwnerCents, "split-cleaning-owner")}
          {!sublease && line(s.commissionLine, f.commissionCents, "split-commission", f.terms.intro && f.introNights > 0 ? fill(s.introHint, { nights: f.introNights, introRate: pct(f.terms.intro.commissionBps), rate: pct(f.terms.commissionBps), base: mad(f.commissionBaseCents, locale) }) : fill(s.commissionHint, { rate: pct(f.terms.commissionBps), base: mad(f.commissionBaseCents, locale) }))}
          {!sublease && line(s.ownerShare, f.ownerShareCents, "split-owner")}
          {sublease && line(s.rental, f.sigmaRentalCents, "split-sigma-rental", s.rentalHint)}
          {line(s.tax, f.touristTaxCents, "split-tax")}
        </dl>
      )}
      {f.months.length > 1 && (
        <table className="mt-4 w-full max-w-xl text-caption" data-testid="split-months">
          <caption className="mb-1 text-start font-semibold">{fill(s.perMonth, { allocation: fin.allocation[f.terms.allocation].toLowerCase() })}</caption>
          <thead>
            <tr className="text-start text-ink-muted">
              <th className="py-1 text-start font-medium">{s.month}</th>
              <th className="py-1 text-start font-medium">{s.nights}</th>
              <th className="py-1 text-end font-medium">{s.gross2}</th>
              <th className="py-1 text-end font-medium">{sublease ? fin.beneficiary.SIGMA : s.ownerShare}</th>
            </tr>
          </thead>
          <tbody>
            {f.months.map((m) => (
              <tr key={m.month} className="border-t border-line-soft">
                <td className="py-1">
                  {monthText(m.month, locale)}
                  {m.closed && s.monthClosed}
                </td>
                <td className="py-1">{m.nights}</td>
                <td className="py-1 text-end">{mad(m.grossCents, locale)}</td>
                <td className="py-1 text-end">{mad(sublease ? m.sigmaRentalCents : m.ownerShareCents, locale)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="mt-3 text-caption text-ink-muted">
        {fill(s.base, { base: fin.commissionBase[f.terms.commissionBase].toLowerCase(), date: dt(f.computedAt), version: f.version })}
        {f.inputs.updatedAt && fill(s.enteredBy, { name: f.inputs.updatedByName ?? s.aPartner, date: dt(f.inputs.updatedAt) })}
      </p>
      {f.termsOutdated && (
        <div className="mt-3 space-y-2 rounded-sm border border-line-soft bg-surface-2 p-3">
          <p className="text-caption">{s.termsChanged}</p>
          <ReapplyTermsButton bookingId={bookingId} t={fin.forms} />
        </div>
      )}
      <details className="mt-4" open={f.status === "MISSING_AMOUNT" || f.status === "MISSING_RATE"}>
        <summary className="cursor-pointer font-semibold">{s.enterAmounts}</summary>
        <div className="mt-2">
          <SplitInputsForm
            bookingId={bookingId}
            direct={source === "DIRECT"}
            foreignCurrency={f.foreignAmount?.currency ?? null}
            defaults={{ gross: asInput(f.inputs.grossCents), platformFee: asInput(f.inputs.platformFeeCents), fxRate: f.inputs.fxRateMicros ? formatRate(f.inputs.fxRateMicros) : "", note: f.inputs.note }}
            t={fin.forms}
          />
        </div>
      </details>
      <details className="mt-4">
        <summary className="cursor-pointer font-semibold">{fill(s.ledger, { n: f.entries.length })}</summary>
        <div className="mt-2">
          <EntriesTable entries={f.entries} testId="booking-ledger" locale={locale} />
        </div>
      </details>
    </section>
  );
}
