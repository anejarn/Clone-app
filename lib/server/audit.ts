import "server-only";
import type { Prisma } from "@/lib/generated/prisma/client";
import { db } from "./db";

/**
 * Audit trail of security-sensitive actions (table audit_logs): who, what, on what, when. Bookings and owner blocks
 * typed, re-dated or cancelled in the back-office are recorded too (lib/server/admin/bookings.ts), without the
 * guest's contact details; so are the seasons and events of Prix (lib/server/admin/prices.ts: created, changed,
 * deleted, with the whole rule), and field tasks (lib/server/operations/tasks.ts: typed by hand, assigned, re-timed,
 * started, done, cancelled, reopened — from Ma journée too, offline changes included; ticks and photos are on the task
 * itself), and breakdown reports (lib/server/operations/tickets.ts: reported, status, assignment, priority and cost
 * changes; comments and photos are on the ticket's thread), and the welcome guide (lib/server/guide/admin.ts: texts,
 * Wi-Fi, codes added/changed/deleted — never their values —, every reveal of the codes by the team, photos,
 * recommendations, guide links issued and revoked, the conciergerie's contact), and the travellers' declaration (Lot 5,
 * lib/server/declarations/: every fiche added, changed, deleted, every view of the fiches or of a document scan, every
 * export, declared/undeclared, the automatic purge — counts and ids only, never a name, a number or a date of birth;
 * Lot 9a's online check-in: each fiche and photo the guest adds, changes or deletes, the check-in started and sent
 * (actor null, via « online »: ids, counts, the signed rules' hash), its validation by the team and every view of the
 * signature evidence)
 * and the taxe de séjour (rates added and deleted, snapshots closed and reopened, reports exported). Written inside the
 * transaction of the change it records, so there is no change without its entry. Never put secrets or personal data
 * in details.
 * The calendar synchronisation (Lot 7, lib/server/channels/): export links issued and revoked, import links set and
 * removed (host name only, never the URL), syncs asked by hand, every booking an import created, re-dated, adopted or
 * cancelled (actor null: the system), conflicts found and resolved, a listing's preparation days and notice.
 * The booking e-mails (Lot 7b, lib/server/channels/email/): the receiving address issued and revoked, every message
 * received (platform, kind, code, outcome — never the guest's name or the text), the bookings an e-mail created,
 * completed, re-dated or cancelled (actor null: the system, or the associé who dropped it), what an associé did with a
 * message of the queue; the platform's names of a home, the connection guide's ticks, the price reminders done.
 * The conciergerie (Lot 4b, lib/server/concierge/): partners and services created, changed (prices and settings, never the
 * texts in full nor the partner's contacts), deleted, a service's photo; every guest request received (service, date,
 * price snapshot — never the guest's phone or note), sent to the partner (channel, whether a provider delivered it),
 * every status change, final price set (from → to), payment recorded or taken back (method, amount).
 * Finances (Lot 6, lib/server/finance/): a split's inputs typed by an associé (gross, platform fee, exchange rate:
 * from → to) and its terms reapplied, every expense created, changed, deleted (drafts), validated, reversed (with the
 * reason) and its receipt added, months closed and reopened (with the reason), exports (filters and row count),
 * the finance settings and a home's financial terms, manual adjustments. The amounts themselves are in the journal
 * (financial_entries, append-only), which records the split of every booking write, system ones included.
 * Owner statements and portal (Lot 6b, lib/server/finance/statements.ts, lib/server/owner/): every statement version
 * generated (owner, month, version, SHA-256, net due), every transfer to an owner recorded or reversed (amount, date,
 * bank reference, reason), the statements' header (organization branding), documents shared with owners (added,
 * deleted: kind, title, size — never the file).
 * The messaging (Lot 8, lib/messaging/, lib/server/messaging/): conversations created, linked to a stay, assigned, their
 * status; every message received (channel, conversation, stay), written, marked sent (how, whether a provider delivered
 * it), every internal note and translation typed — never a text, a name, a phone or an address; templates created,
 * changed (which fields), deleted; a home's automatic messages turned on or off; every automatic message created
 * (trigger, channel, delivery), skipped by hand or prepared ahead.
 * Lot 9b: the « ventes au bon moment » settings (moments on/off, services, preparation time) and a home's opt-out; the
 * services an automatic message proposed (ids, in auto_message.created); a guest's review from the guide (actor null:
 * ids and rating), a platform's review typed in, a reply written, a typed review deleted — never a text or a name.
 * Lot 11, quality and trust (lib/server/quality/): mandates created and changed (type, commission, « au nom du
 * propriétaire », notice), the owner's termination asked from the portal (effective date, keeps the listing or not),
 * cancelled, made effective by the worker; the owner's settings (which fields changed: never the bank account), every
 * expense sent for the owner's approval, approved or refused (amount, note's length); inspection rooms and their
 * reference photos, inspections started (routine or spot-check), each room checked (verdict), finished (score); stock
 * items created, changed, counted (from → to), deleted; maintenance plans and the tasks the worker creates; quality
 * alerts (score, reason); every compliance certificate generated (who, home, verdict).
 * Lot 12, gestion des revenus (lib/server/revenue/): the parameters, each home's floor / ceiling / mode / daily cap (before
 * → after), a home taken out, suggestions computed by hand (counts), accepted and rejected (batch, counts, homes), every
 * automatic run that changed prices (actor null: batch, nights), undo; events created, changed, deleted, the
 * provisional list added. The prices themselves are in revenue_price_changes (every night, before / after).
 * Lot 9c, the internal list of guests with a problem: an entry created (stay, category), deleted (by hand or on an
 * erasure request: counts only, never the e-mail or phone typed), the purge (counts), the retention setting — never
 * the note, the guest's name, e-mail or phone.
 * V2-2, portail partenaires: partner accounts invited (invitation.created, role PARTNER) and deactivated; a request
 * assigned in the partner's space (service_request.sent, via PORTAL), accepted, refused (reason's length only) and
 * done by the partner (actor = the partner's account), the guest's phone shared with the partner or not, the partner's
 * price marked paid or taken back — each with the partner's id in details, for the partner's page.
 * V2-5, syndic (lib/server/syndic/): every write of a copropriété (setup, budget, calls, payments and their
 * cancellation with the reason's length, reminders, supplier invoices, tickets, assemblies, convocations, closing) and
 * each vote cast (actor = the copropriétaire's account; lot, resolution and choice — a vote is never changed), with the
 * copropriété's id in details (coproprieteId).
 * V2-1, paiement en ligne (lib/server/payments/): the parameters and a home's rules, each payment's outcome (succeeded,
 * failed, rejected callback — amount and reason, never a card), the booking created by a payment or the dates lost
 * meanwhile, every refund (amount, reason, policy, who) — never the payer's e-mail.
 * Lot 13, AI (lib/server/ai/): the AI settings (switches, quotas, model, notice given or withdrawn), listing drafts
 * created, accepted (edited or not, French = the fiche changed) and rejected, a ticket created from a message's
 * suggestion. Every AI request itself is in ai_usage (kind, who, target, tokens, cost, redactions — never a text).
 */

export type AuditAction =
  | "invitation.created"
  | "invitation.resent"
  | "invitation.revoked"
  | "invitation.accepted"
  | "user.role_changed"
  | "user.two_factor_reset"
  | "user.supervision_changed"
  | "user.deactivated"
  | "user.reactivated"
  | "booking.created"
  | "booking.dates_changed"
  | "booking.cancelled"
  | "owner_block.created"
  | "owner_block.cancelled"
  | "price_rule.created"
  | "price_rule.updated"
  | "price_rule.deleted"
  | "task.created"
  | "task.assigned"
  | "task.rescheduled"
  | "task.status_changed"
  | "ticket.created"
  | "ticket.status_changed"
  | "ticket.assigned"
  | "ticket.priority_changed"
  | "ticket.cost_changed"
  | "guide.updated"
  | "guide.wifi_updated"
  | "guide.code_added"
  | "guide.code_updated"
  | "guide.code_deleted"
  | "guide.secrets_revealed"
  | "guide.photo_added"
  | "guide.photo_deleted"
  | "guide.recommendation_added"
  | "guide.recommendation_updated"
  | "guide.recommendation_deleted"
  | "guide.link_issued"
  | "guide.link_revoked"
  | "organization.concierge_updated"
  | "traveler.added"
  | "traveler.updated"
  | "traveler.deleted"
  | "travelers.viewed"
  | "traveler.document_added"
  | "traveler.document_viewed"
  | "traveler.document_deleted"
  | "travelers.declared"
  | "travelers.undeclared"
  | "declaration.exported"
  | "identity.purged"
  | "checkin.started"
  | "checkin.traveler_added"
  | "checkin.traveler_updated"
  | "checkin.traveler_deleted"
  | "checkin.document_added"
  | "checkin.document_deleted"
  | "checkin.submitted"
  | "checkin.validated"
  | "checkin.viewed"
  | "organization.identity_retention_updated"
  | "tourist_tax.rate_added"
  | "tourist_tax.rate_deleted"
  | "tourist_tax.closed"
  | "tourist_tax.reopened"
  | "tourist_tax.report_exported"
  | "channel.export_link_issued"
  | "channel.export_link_revoked"
  | "channel.import_url_set"
  | "channel.import_url_removed"
  | "channel.sync_requested"
  | "channel.booking_imported"
  | "channel.booking_updated"
  | "channel.booking_adopted"
  | "channel.booking_cancelled"
  | "channel.conflict_detected"
  | "channel.conflict_resolved"
  | "listing.booking_rules_updated"
  | "channel.email_address_issued"
  | "channel.email_address_revoked"
  | "channel.email_received"
  | "channel.email_booking_created"
  | "channel.email_booking_updated"
  | "channel.email_booking_cancelled"
  | "channel.email_resolved"
  | "channel.listing_mapping_updated"
  | "channel.setup_checked"
  | "price_reminder.done"
  | "partner.created"
  | "partner.updated"
  | "partner.deleted"
  | "service.created"
  | "service.updated"
  | "service.deleted"
  | "service.photo_updated"
  | "service_request.created"
  | "service_request.sent"
  | "service_request.status_changed"
  | "service_request.price_set"
  | "service_request.payment_recorded"
  | "service_request.payment_cancelled"
  | "service_request.note_updated"
  | "service_request.guest_phone_shared"
  | "service_request.partner_paid"
  | "service_request.partner_paid_cancelled"
  | "service_request.partner_accepted"
  | "service_request.partner_refused"
  | "service_request.partner_done"
  | "finance.inputs_updated"
  | "finance.terms_reapplied"
  | "finance.month_closed"
  | "finance.month_reopened"
  | "finance.exported"
  | "finance.settings_updated"
  | "finance.listing_terms_updated"
  | "finance.adjustment_added"
  | "expense.created"
  | "expense.updated"
  | "expense.deleted"
  | "expense.validated"
  | "expense.reversed"
  | "expense.receipt_added"
  | "statement.generated"
  | "owner_payout.recorded"
  | "owner_payout.reversed"
  | "owner_document.added"
  | "owner_document.deleted"
  | "organization.branding_updated"
  | "conversation.created"
  | "conversation.status_changed"
  | "conversation.assigned"
  | "conversation.linked"
  | "message.received"
  | "message.created"
  | "message.sent"
  | "message.note_added"
  | "message.translation_set"
  | "message_template.created"
  | "message_template.updated"
  | "message_template.deleted"
  | "listing.auto_messages_updated"
  | "auto_message.created"
  | "auto_message.skipped"
  | "auto_message.prepared"
  | "upsell.settings_updated"
  | "listing.upsell_updated"
  | "review.submitted"
  | "review.entered"
  | "review.replied"
  | "review.deleted"
  | "guest_flag.created"
  | "guest_flag.deleted"
  | "guest_flag.erasure_request"
  | "guest_flag.purged"
  | "organization.guest_flag_retention_updated"
  | "organization.quality_settings_updated"
  | "mandate.created"
  | "mandate.updated"
  | "mandate.termination_requested"
  | "mandate.termination_cancelled"
  | "mandate.terminated"
  | "owner_settings.updated"
  | "expense.approval_requested"
  | "expense.approved"
  | "expense.refused"
  | "inspection_room.created"
  | "inspection_room.updated"
  | "inspection_room.deleted"
  | "inspection_room.reference_photo"
  | "inspection.started"
  | "inspection.checked"
  | "inspection.completed"
  | "stock_item.created"
  | "stock_item.updated"
  | "stock_item.counted"
  | "stock_item.deleted"
  | "maintenance_plan.created"
  | "maintenance_plan.updated"
  | "maintenance_plan.deleted"
  | "maintenance_plan.task_created"
  | "maintenance_plan.advanced"
  | "quality_score.alert"
  | "compliance_certificate.generated"
  | "revenue.settings_updated"
  | "revenue.listing_updated"
  | "revenue.listing_removed"
  | "revenue.suggestions_computed"
  | "revenue.suggestions_accepted"
  | "revenue.suggestions_rejected"
  | "revenue.auto_applied"
  | "revenue.change_undone"
  // V2-4: prix dynamique avancé (manual night prices, market data, the external pricing tool).
  | "revenue.manual_prices"
  | "revenue.market_settings_updated"
  | "market.imported"
  | "market.fetched"
  | "market.cleared"
  | "pricing_tool.token_issued"
  | "pricing_tool.token_revoked"
  | "pricing_tool.settings_updated"
  | "pricing_tool.listing_updated"
  | "pricing_tool.imported"
  // V2-3: site de réservation directe (promo codes, neighbourhood pages, guide sent on a direct booking).
  | "promo.created"
  | "promo.updated"
  | "promo.deleted"
  | "promo.redeemed"
  | "payment.settings_updated"
  | "payment.listing_rule_updated"
  | "payment.succeeded"
  | "payment.failed"
  | "payment.rejected"
  | "payment.booking_created"
  | "payment.dates_taken"
  | "payment.refunded"
  | "payment.refund_failed"
  | "neighbourhood_page.updated"
  | "guide.sent_on_booking"
  | "revenue_event.created"
  | "revenue_event.updated"
  | "revenue_event.deleted"
  | "revenue_event.provisional_added"
  | "ai.settings_updated"
  | "ai.listing_draft_created"
  | "ai.listing_draft_accepted"
  | "listing.translations_updated"
  | "ai.listing_draft_rejected"
  | "ai.ticket_from_message"
  | "syndic.copropriete_created"
  | "syndic.settings_updated"
  | "syndic.building_added"
  | "syndic.lot_saved"
  | "syndic.lot_deleted"
  | "syndic.key_saved"
  | "syndic.tantiemes_set"
  | "syndic.owner_saved"
  | "syndic.ownership_set"
  | "syndic.coowner_linked"
  | "syndic.budget_created"
  | "syndic.budget_line_added"
  | "syndic.budget_line_deleted"
  | "syndic.budget_adopted"
  | "syndic.call_issued"
  | "syndic.year_closed"
  | "syndic.payment_recorded"
  | "syndic.payment_cancelled"
  | "syndic.reminder_sent"
  | "syndic.invoice_added"
  | "syndic.invoice_paid"
  | "syndic.invoice_deleted"
  | "syndic.ticket_created"
  | "syndic.ticket_updated"
  | "syndic.assembly_created"
  | "syndic.resolution_added"
  | "syndic.resolution_deleted"
  | "syndic.assembly_document_added"
  | "syndic.assembly_convened"
  | "syndic.vote_cast"
  | "syndic.assembly_closed"
  | "syndic.assembly_cancelled"
  | "syndic.proxy_given"
  | "syndic.proxy_revoked"
  | "syndic.lot_sold"
  | "syndic.accounts_exported"
  | "resident.billing_set"
  | "resident.partner_paid"
  | "resident.request_created"
  | "resident.quote_sent"
  | "resident.quote_accepted"
  | "resident.quote_declined"
  | "resident.scheduled"
  | "resident.done"
  | "resident.cancelled"
  | "resident.payment_recorded"
  | "resident.note_updated"
  | "resident.offer_saved"
  | "resident.settings_updated"
  | "resident.plan_created"
  | "resident.plan_ended"
  | "resident.partner_done";

export interface AuditEntry {
  organizationId: string;
  actorId: string | null;
  action: AuditAction;
  targetType: "user" | "invitation" | "booking" | "price_rule" | "task" | "ticket" | "listing" | "organization" | "channel_feed" | "channel_conflict" | "inbound_email" | "price_reminder" | "partner" | "service" | "service_request" | "expense" | "finance_month" | "owner_statement" | "owner_payout" | "owner_document" | "conversation" | "message" | "message_template" | "auto_message" | "review" | "guest_flag" | "mandate" | "owner_settings" | "inspection_room" | "inspection" | "stock_item" | "maintenance_plan" | "quality_score" | "revenue_event" | "copropriete" | "copro_lot" | "copro_owner" | "copro_key" | "copro_budget" | "copro_call" | "copro_payment" | "copro_reminder" | "copro_invoice" | "copro_ticket" | "copro_assembly" | "copro_vote" | "copro_proxy" | "resident_request" | "resident_offer" | "resident_plan" | "promo_code" | "neighbourhood_page" | "payment";
  targetId: string;
  details?: Prisma.InputJsonObject;
}

export async function recordAudit(tx: Prisma.TransactionClient, entry: AuditEntry) {
  await tx.auditLog.create({
    data: { ...entry, details: entry.details ?? {} },
  });
}

/** The organization's latest entries, with the names of the people they mention when the accounts still exist. */
/**
 * The latest entries of an organization (optionally about one target). `partnerId` (V2-2): the entries about a
 * partner — the partner itself and every entry whose details name it (requests sent, accepted, refused, done, paid).
 */
export async function recentAudit(organizationId: string, opts: { targetId?: string; partnerId?: string; take?: number } = {}) {
  const rows = await db.auditLog.findMany({
    where: {
      organizationId,
      ...(opts.targetId && { targetId: opts.targetId }),
      ...(opts.partnerId && { OR: [{ targetId: opts.partnerId }, { details: { path: ["partnerId"], equals: opts.partnerId } }] }),
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: opts.take ?? 20,
  });
  const ids = [...new Set(rows.flatMap((r) => [r.actorId, r.targetType === "user" ? r.targetId : null]).filter((x): x is string => !!x))];
  // Entries of this organization only name people who acted in it or were its members (or invitees who accepted).
  const users = ids.length
    ? await db.user.findMany({
        where: { id: { in: ids } },
        select: { id: true, name: true, email: true },
      })
    : [];
  const byId = new Map(users.map((u) => [u.id, u]));
  return rows.map((r) => ({
    ...r,
    actor: r.actorId ? (byId.get(r.actorId) ?? null) : null,
    target: r.targetType === "user" ? (byId.get(r.targetId) ?? null) : null,
  }));
}
