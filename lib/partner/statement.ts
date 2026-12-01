import { isMonth, monthOfDay } from "@/lib/finance/months";

/**
 * A partner's monthly statement (V2-2, portail partenaires): the services the partner carried out — the conciergerie's
 * requests and, since the V2 completion, the jobs done at residents' and owners' homes (resident_requests given to the
 * partner, source RESIDENT, the partner's price being the job's cost) — (requests DONE) whose
 * service date falls in the month (Marrakech local date, as the journal counts them: lib/finance/post.ts
 * syncServiceFinance), with the partner's price of each, the month's total, what the organization has already paid
 * and what is still due. Pure: the same rows give the same statement. Amounts are integer centimes of dirham (MAD);
 * never the organization's sale price or margin (the rows don't carry them).
 */

export interface PartnerStatementRow {
  id: string;
  /** Short reference (lib/concierge/catalog.ts requestReference). */
  reference: string;
  /** yyyy-MM-dd, the local day of the service. */
  serviceDate: string;
  startMinutes: number;
  title: string;
  persons: number;
  quantity: number;
  /** What the organization pays the partner for this service; a DONE request always has it. */
  partnerTotalCents: number;
  /** When the organization recorded the payment to the partner (ISO), or null. */
  partnerPaidAt: string | null;
  /** Where the line comes from: a conciergerie request (default) or a job at a resident's (V2-6). */
  source?: "CONCIERGE" | "RESIDENT";
}

export interface PartnerStatementLine extends PartnerStatementRow {
  paid: boolean;
}

export interface PartnerStatement {
  month: string;
  lines: PartnerStatementLine[];
  count: number;
  totalCents: number;
  paidCents: number;
  dueCents: number;
}

function checkCents(v: number, what: string): number {
  if (!Number.isSafeInteger(v) || v < 0) throw new RangeError(`${what}: not a non-negative amount of centimes: ${v}`);
  return v;
}

/** The month's statement from the partner's DONE requests (rows of other months are left out). */
export function buildPartnerStatement(month: string, rows: readonly PartnerStatementRow[]): PartnerStatement {
  if (!isMonth(month)) throw new RangeError(`not a yyyy-MM month: ${month}`);
  const lines = rows
    .filter((r) => monthOfDay(r.serviceDate) === month)
    .map((r) => ({ ...r, source: r.source ?? ("CONCIERGE" as const), partnerTotalCents: checkCents(r.partnerTotalCents, r.reference), paid: r.partnerPaidAt !== null }))
    .sort((a, b) => a.serviceDate.localeCompare(b.serviceDate) || a.startMinutes - b.startMinutes || a.id.localeCompare(b.id));
  if (new Set(lines.map((l) => l.id)).size !== lines.length) throw new RangeError("a service is listed twice in the statement");
  let totalCents = 0;
  let paidCents = 0;
  for (const l of lines) {
    totalCents += l.partnerTotalCents;
    if (l.paid) paidCents += l.partnerTotalCents;
  }
  if (!Number.isSafeInteger(totalCents)) throw new RangeError("statement total out of range");
  return { month, lines, count: lines.length, totalCents, paidCents, dueCents: totalCents - paidCents };
}

export interface PartnerMonthSummary {
  month: string;
  count: number;
  totalCents: number;
  paidCents: number;
  dueCents: number;
}

/** One summary per month that has services, the latest month first. */
export function summarizeByMonth(rows: readonly PartnerStatementRow[]): PartnerMonthSummary[] {
  const months = [...new Set(rows.map((r) => monthOfDay(r.serviceDate)))].sort().reverse();
  return months.map((m) => {
    const s = buildPartnerStatement(m, rows);
    return { month: m, count: s.count, totalCents: s.totalCents, paidCents: s.paidCents, dueCents: s.dueCents };
  });
}

/** Σ of what is still due over every month. */
export function totalDue(rows: readonly PartnerStatementRow[]): number {
  return rows.reduce((s, r) => s + (r.partnerPaidAt ? 0 : checkCents(r.partnerTotalCents, r.reference)), 0);
}

/** "partenaire_2026-10_Hammam-des-Jardins.pdf". */
export function partnerStatementFileName(month: string, partnerName: string): string {
  const slug = partnerName
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Za-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40);
  return `releve-partenaire_${month}_${slug || "partenaire"}.pdf`;
}
