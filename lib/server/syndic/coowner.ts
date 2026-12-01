import "server-only";
import type { Authorized } from "../authz";
import { db } from "../db";
import { coproNotFound } from "./common";

/**
 * Who a COOWNER account is, copropriété by copropriété (V2-5). An account is linked to one copropriétaire row per
 * copropriété (copro_owners.userId); it sees a copropriété only through that row, and only within its organization. Any
 * other copropriété — of the organization or not — is « introuvable » (404), like a page that doesn't exist.
 */

export interface CoownerViewer {
  userId: string;
  organizationId: string;
}

export interface Membership {
  coproprieteId: string;
  coproprieteName: string;
  ownerId: string;
  council: boolean;
}

export function viewerOf(a: Authorized): CoownerViewer {
  return { userId: a.user.id, organizationId: a.organizationId };
}

/** The copropriétés of the account, by name. */
export async function memberships(v: CoownerViewer): Promise<Membership[]> {
  const rows = await db.coproOwner.findMany({
    where: { userId: v.userId, organizationId: v.organizationId },
    select: { id: true, council: true, copropriete: { select: { id: true, name: true } } },
    orderBy: { copropriete: { name: "asc" } },
  });
  return rows.map((r) => ({ coproprieteId: r.copropriete.id, coproprieteName: r.copropriete.name, ownerId: r.id, council: r.council }));
}

/** The account's membership of one copropriété, else 404. */
export async function membership(v: CoownerViewer, coproprieteId: string): Promise<Membership> {
  if (typeof coproprieteId !== "string" || !coproprieteId) throw coproNotFound();
  const r = await db.coproOwner.findFirst({
    where: { userId: v.userId, organizationId: v.organizationId, coproprieteId },
    select: { id: true, council: true, copropriete: { select: { id: true, name: true } } },
  });
  if (!r) throw coproNotFound();
  return { coproprieteId: r.copropriete.id, coproprieteName: r.copropriete.name, ownerId: r.id, council: r.council };
}
