import "server-only";
import { createHash } from "node:crypto";
import { addDays, isoDay } from "@/lib/admin/calendar";
import { todayInTimeZone } from "@/lib/dates";
import type { Role } from "@/lib/generated/prisma/enums";
import { MARRAKECH_TIMEZONE } from "@/lib/neighbourhoods";
import { certificateFileName, renderCertificatePdf } from "@/lib/quality/certificate-pdf";
import { DECLARATION_WINDOW_DAYS, evaluateCompliance, type ComplianceResult } from "@/lib/quality/compliance";
import { recordAudit } from "../audit";
import { db } from "../db";
import { organizationBranding } from "../finance/statements";

/**
 * A home's compliance certificate (Lot 11): the inputs of lib/quality/compliance.ts from the database (the loi 80-14
 * authorisation of the home, the travellers' fiches of its past stays and their declaration — or the purge's trace —,
 * the taxe de séjour snapshots closed, the insurance documents of the vault), drawn as a PDF like the statements, on
 * demand (never stored), audited. Visible to the associés of the organization and to the home's owner; anyone else:
 * null (404).
 */

export async function homeCompliance(organizationId: string, listingId: string, today: Date = todayInTimeZone(MARRAKECH_TIMEZONE)): Promise<ComplianceResult | null> {
  const l = await db.listing.findFirst({ where: { id: listingId, organizationId, category: "HOME" }, select: { id: true, ownerId: true, licenseNumber: true, licenseExpiresAt: true } });
  if (!l) return null;
  const from = addDays(today, -DECLARATION_WINDOW_DAYS);
  const monthStart = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
  const [stays, taxes, insurances] = await Promise.all([
    db.booking.findMany({
      where: { organizationId, listingId, status: "CONFIRMED", channelBlock: false, source: { not: "OWNER" }, checkIn: { lt: today }, checkOut: { gte: from, lte: today } },
      select: { id: true, travelers: { select: { declaredAt: true } } },
    }),
    db.bookingTouristTax.findMany({ where: { organizationId, booking: { listingId, status: "CONFIRMED", checkOut: { lt: monthStart } } }, select: { closedAt: true, totalCents: true } }),
    db.ownerDocument.findMany({ where: { organizationId, ownerId: l.ownerId, kind: "INSURANCE", OR: [{ listingId }, { listingId: null }] }, select: { validUntil: true } }),
  ]);
  const purges = await db.identityPurge.findMany({ where: { organizationId, bookingId: { in: stays.filter((s) => !s.travelers.length).map((s) => s.id) } }, select: { bookingId: true, travelerCount: true, declaredCount: true } });
  const purged = new Map(purges.map((p) => [p.bookingId, p]));
  return evaluateCompliance({
    today: isoDay(today),
    license: { number: l.licenseNumber, expiresOn: l.licenseExpiresAt ? isoDay(l.licenseExpiresAt) : null },
    stays: stays.map((s) => {
      const p = purged.get(s.id);
      return p && !s.travelers.length ? { travelers: p.travelerCount, declared: p.declaredCount } : { travelers: s.travelers.length, declared: s.travelers.filter((t) => t.declaredAt).length };
    }),
    taxes: taxes.map((t) => ({ closed: !!t.closedAt, amountCents: t.totalCents })),
    insurances: insurances.map((i) => ({ validUntil: i.validUntil ? isoDay(i.validUntil) : null })),
  });
}

/** The certificate PDF, for an associé of the organization or the home's owner; null for anyone else. */
export async function certificatePdf(viewer: { userId: string; role: Role; organizationId: string }, listingId: string, now = new Date()): Promise<{ bytes: Uint8Array; filename: string } | null> {
  if (viewer.role !== "ADMIN" && viewer.role !== "OWNER") return null;
  const l = await db.listing.findFirst({
    where: { id: listingId, organizationId: viewer.organizationId, category: "HOME", ...(viewer.role === "OWNER" && { ownerId: viewer.userId }) },
    select: { id: true, title: true, address: true, city: true, owner: { select: { name: true } } },
  });
  if (!l) return null;
  const today = todayInTimeZone(MARRAKECH_TIMEZONE, now.getTime());
  const result = (await homeCompliance(viewer.organizationId, l.id, today))!;
  const branding = await organizationBranding(viewer.organizationId);
  const day = isoDay(today);
  const reference = `CERT-${createHash("sha256").update(`${l.id}|${day}`).digest("hex").slice(0, 8).toUpperCase()}`;
  const bytes = await renderCertificatePdf({ branding, owner: { name: l.owner.name }, listing: { title: l.title, address: l.address, city: l.city }, today: day, result, reference }, now);
  await db.$transaction(async (tx) =>
    recordAudit(tx, { organizationId: viewer.organizationId, actorId: viewer.userId, action: "compliance_certificate.generated", targetType: "listing", targetId: l.id, details: { compliant: result.compliant, statuses: Object.fromEntries(result.checks.map((c) => [c.key, c.status])), reference } }),
  );
  return { bytes, filename: certificateFileName(l.title, day) };
}
