import "server-only";
import { db } from "../db";
import { coproAccounts, budgetView, ownerStatement } from "./accounts";
import { findCopro, todayIso } from "./common";
import { membership, type CoownerViewer } from "./coowner";
import { OPEN_TICKET_STATUSES } from "./tickets";

/**
 * Transparency dashboards (V2-5).
 * - The associés: every copropriété of the organization with its collection rate (settled ÷ called among the calls
 *   already due), what is overdue and by how many copropriétaires, open tickets, the next assembly.
 * - A copropriétaire: their own account; the copropriété's budget against actual expenses; the impayés as totals only —
 *   names and amounts per copropriétaire only when the copropriété allows it (conseil syndical members when
 *   debtorNamesToCouncil, everyone when debtorNamesToAll); works and tickets; assemblies (not drafts).
 */

export async function staffOverview(organizationId: string, today = todayIso()) {
  const copros = await db.copropriete.findMany({ where: { organizationId }, orderBy: { name: "asc" }, select: { id: true, name: true, city: true, _count: { select: { lots: true, owners: true } } } });
  const rows = [];
  for (const c of copros) {
    const [acc, openTickets, next] = await Promise.all([
      coproAccounts(organizationId, c.id, today),
      db.coproTicket.count({ where: { coproprieteId: c.id, organizationId, status: { in: [...OPEN_TICKET_STATUSES] } } }),
      db.coproAssembly.findFirst({ where: { coproprieteId: c.id, organizationId, status: { in: ["DRAFT", "CONVENED"] } }, orderBy: { scheduledAt: "asc" }, select: { id: true, title: true, scheduledAt: true, status: true } }),
    ]);
    rows.push({ ...c, collectionRateBps: acc.collectionRateBps, dueCalledCents: acc.dueCalledCents, overdueCents: acc.overdueCents, ownersInArrears: acc.ownersInArrears, openTickets, nextAssembly: next });
  }
  const dueCalled = rows.reduce((s, r) => s + r.dueCalledCents, 0);
  const overdue = rows.reduce((s, r) => s + r.overdueCents, 0);
  return { rows, dueCalledCents: dueCalled, overdueCents: overdue, openTickets: rows.reduce((s, r) => s + r.openTickets, 0) };
}

export async function coownerDashboard(viewer: CoownerViewer, coproprieteId: string, today = todayIso()) {
  const m = await membership(viewer, coproprieteId);
  const { organizationId } = viewer;
  const copro = await findCopro(organizationId, coproprieteId);
  const year = Number(today.slice(0, 4));
  const [mine, acc, budget, tickets, assemblies, lots] = await Promise.all([
    ownerStatement(organizationId, coproprieteId, m.ownerId, today),
    coproAccounts(organizationId, coproprieteId, today),
    budgetView(organizationId, coproprieteId, year),
    db.coproTicket.groupBy({ by: ["status"], where: { coproprieteId, organizationId }, _count: true }),
    db.coproAssembly.findMany({ where: { coproprieteId, organizationId, status: { in: ["CONVENED", "CLOSED"] } }, orderBy: { scheduledAt: "desc" }, take: 5, select: { id: true, title: true, status: true, scheduledAt: true, voteOpensAt: true, voteClosesAt: true } }),
    db.coproOwnership.findMany({ where: { ownerId: m.ownerId }, select: { shareBps: true, lot: { select: { number: true, type: true, building: { select: { name: true } } } } } }),
  ]);
  const showNames = copro.debtorNamesToAll || (m.council && copro.debtorNamesToCouncil);
  return {
    copro: { id: copro.id, name: copro.name, address: copro.address, city: copro.city },
    council: m.council,
    lots: lots.map((l) => ({ number: l.lot.number, type: l.lot.type, building: l.lot.building?.name ?? null, shareBps: l.shareBps })),
    me: { balanceCents: mine.account.balanceCents, outstandingCents: mine.account.outstandingCents, overdueCents: mine.account.overdueCents, advanceCents: mine.account.advanceCents, nextDue: mine.lines.filter((l) => l.outstandingCents > 0).sort((a, b) => (a.dueDate < b.dueDate ? -1 : 1))[0] ?? null },
    budget: { year, status: budget.budget?.status ?? null, budgetCents: budget.budgetCents, actualCents: budget.actualCents, categories: budget.categories },
    arrears: {
      collectionRateBps: acc.collectionRateBps,
      overdueCents: acc.overdueCents,
      ownersInArrears: acc.ownersInArrears,
      ownersTotal: acc.owners.length,
      // Names only when the copropriété allows it; never the other copropriétaires' contact details.
      names: showNames ? acc.owners.filter((o) => o.account.overdueCents > 0).map((o) => ({ name: o.name, lots: o.lots, overdueCents: o.account.overdueCents })) : null,
    },
    tickets: Object.fromEntries(tickets.map((t) => [t.status, t._count])) as Partial<Record<string, number>>,
    assemblies,
  };
}
