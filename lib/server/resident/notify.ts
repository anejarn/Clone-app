import "server-only";
import { formatDate } from "@/lib/format";
import { ownerAmount, ownerDate } from "@/lib/i18n/bidi";
import { coownerMessages, fill, isCoownerLocale } from "@/lib/i18n/coowner";
import { notifier } from "@/lib/notifications";
import { slotText } from "@/lib/resident/slots";
import { residentReference } from "@/lib/resident/status";
import { db } from "../db";
import { docLocale, docMessages, fill as fillDoc } from "@/lib/i18n/documents";
import { isoOf, placeOf, placeSelect, publicBase } from "./common";
import { notifyExpenseApproval } from "../finance/expenses";
import { reportFileName, reportPdf } from "./report";

/**
 * E-mails of the residents' services (V2-6), through the existing notifier (lib/notifications: Brevo when configured,
 * else nothing is sent and the portal still shows everything). To the resident — a copropriétaire, or the owner of a
 * managed home — in the language of their request:
 * request received, devis ready, scheduled, done (with the report PDF; a monitoring visit's is the « rapport de
 * visite »), cancelled. To the associés (French): a new request, a devis accepted or refused, a cancellation by the
 * resident. To the partner's accounts, in each account's portal language: a job given to them. Never inside a transaction; a failure to send never undoes anything.
 */

export type ResidentEvent = "received" | "quote" | "scheduled" | "done" | "cancelled";

export async function notifyResident(organizationId: string, requestId: string, event: ResidentEvent): Promise<{ delivered: boolean }> {
  const r = await db.residentRequest.findFirst({
    where: { id: requestId, organizationId },
    select: {
      id: true,
      kind: true,
      title: true,
      locale: true,
      serviceDate: true,
      startMinutes: true,
      endMinutes: true,
      doneAt: true,
      ...placeSelect,
      organization: { select: { name: true } },
      quotes: { where: { status: "SENT" }, select: { totalCents: true, validUntil: true }, take: 1 },
    },
  });
  if (!r) return { delivered: false };
  const place = placeOf(r);
  const to = place.email;
  const locale = isCoownerLocale(r.locale) ? r.locale : "fr";
  const t = coownerMessages(locale).services.mail;
  const ref = residentReference(r.id);
  const date = r.serviceDate ? ownerDate(isoOf(r.serviceDate), locale) : r.doneAt ? ownerDate(isoOf(r.doneAt), locale) : "";
  const window = r.startMinutes !== null && r.endMinutes !== null ? slotText({ start: r.startMinutes, end: r.endMinutes }) : "";
  const quote = r.quotes[0];
  const vars = { org: r.organization.name, ref, title: r.title, window, amount: quote ? ownerAmount(quote.totalCents, locale) : "", date: event === "quote" && quote ? ownerDate(isoOf(quote.validUntil), locale) : date };
  const tpl = event === "done" && r.kind === "MONITORING" ? t.visit : t[event];
  const link = `${publicBase()}${place.portalPath(r.id)}`;
  const attachments = [];
  if (event === "done") {
    const pdf = await reportPdf(organizationId, r.id).catch((e) => {
      console.error("resident report not built", e);
      return null;
    });
    if (pdf) attachments.push({ name: reportFileName(r.id, r.kind), contentType: "application/pdf", bytes: pdf });
  }
  let delivered = false;
  if (to) {
    const res = await notifier()
      .send({
        kind: `resident.${event}`,
        to: { email: to, name: place.personName },
        subject: fill(tpl.subject, vars),
        text: [fill(t.hello, { name: place.personName }), "", fill(tpl.body, vars), "", fill(t.link, { link }), "", r.organization.name].join("\n"),
        channels: ["email"],
        ...(attachments.length && { attachments }),
      })
      .catch(() => ({ delivered: false }));
    delivered = res.delivered;
  }
  if (event === "done") await db.residentRequest.updateMany({ where: { id: r.id, organizationId, reportSentAt: null }, data: { reportSentAt: new Date() } });
  return { delivered };
}

/** After an agent finished a task: tells the resident once, if the task was a resident's service now done. */
export async function notifyResidentTaskDone(organizationId: string, taskId: string): Promise<void> {
  const task = await db.task.findFirst({ where: { id: taskId, organizationId }, select: { residentRequest: { select: { id: true, status: true, reportSentAt: true, expenseId: true } } } });
  const r = task?.residentRequest;
  if (!r || r.status !== "DONE" || r.reportSentAt) return;
  // An owner's request deducted from the statement whose expense waits for the owner's approval: tell them (once).
  if (r.expenseId) {
    const e = await db.expense.findFirst({ where: { id: r.expenseId, organizationId, status: "DRAFT", approvalStatus: "PENDING" }, select: { description: true, amountCents: true, listing: { select: { ownerId: true } } } });
    if (e) await notifyExpenseApproval(organizationId, { ownerId: e.listing.ownerId, description: e.description, amountCents: e.amountCents });
  }
  await notifyResident(organizationId, r.id, "done");
}

export type StaffEvent = "new" | "accepted" | "declined" | "cancelled";
const STAFF_SUBJECT: Record<StaffEvent, string> = {
  new: "Nouvelle demande d'un résident",
  accepted: "Devis accepté par le résident",
  declined: "Devis refusé par le résident",
  cancelled: "Demande annulée par le résident",
};

/** To the organization's active associés with an e-mail (French). */
export async function notifyStaff(organizationId: string, requestId: string, event: StaffEvent): Promise<void> {
  const r = await db.residentRequest.findFirst({ where: { id: requestId, organizationId }, select: { id: true, title: true, serviceDate: true, ...placeSelect, organization: { select: { name: true } } } });
  if (!r) return;
  const admins = await db.user.findMany({ where: { organizationId, role: "ADMIN", deactivatedAt: null }, select: { name: true, email: true }, orderBy: { id: "asc" } });
  const link = `${publicBase()}/admin/services-residents/${r.id}`;
  for (const a of admins) {
    await notifier()
      .send({
        kind: `resident.staff_${event}`,
        to: { email: a.email, name: a.name },
        subject: `${r.organization.name} — ${STAFF_SUBJECT[event]} (${residentReference(r.id)})`,
        text: [`${STAFF_SUBJECT[event]} : « ${r.title} », ${placeOf(r).label}${r.serviceDate ? `, le ${formatDate(r.serviceDate)}` : ""}.`, "", link].join("\n"),
        channels: ["email"],
      })
      .catch(() => ({ delivered: false }));
  }
}

/** To the partner's active accounts: a job at a resident's was given to them (no resident's contact, no sale price). */
export async function notifyPartnerJob(organizationId: string, requestId: string): Promise<void> {
  const r = await db.residentRequest.findFirst({ where: { id: requestId, organizationId }, select: { id: true, title: true, serviceDate: true, startMinutes: true, endMinutes: true, partnerId: true, organization: { select: { name: true } } } });
  if (!r?.partnerId) return;
  const accounts = await db.user.findMany({ where: { organizationId, partnerId: r.partnerId, role: "PARTNER", deactivatedAt: null }, select: { name: true, email: true, portalLocale: true }, orderBy: { id: "asc" } });
  const link = `${publicBase()}/partenaire/interventions/${r.id}`;
  const window = r.startMinutes !== null && r.endMinutes !== null ? slotText({ start: r.startMinutes, end: r.endMinutes }) : null;
  for (const a of accounts) {
    await notifier()
      .send({
        kind: "resident.partner_job",
        to: { email: a.email, name: a.name },
        ...partnerJobMail(a, { org: r.organization.name, ref: residentReference(r.id), title: r.title, date: r.serviceDate ? formatDate(r.serviceDate) : null, window, link }),
        channels: ["email"],
      })
      .catch(() => ({ delivered: false }));
  }
}

/** The partner's e-mail of a job, in the account's portal language (lib/i18n/documents; French by default). */
function partnerJobMail(a: { name: string; portalLocale: string | null }, v: { org: string; ref: string; title: string; date: string | null; window: string | null; link: string }): { subject: string; text: string } {
  const m = docMessages(docLocale(a.portalLocale)).mail.partner;
  const when = v.date ? fillDoc(v.window ? m.job.when : m.job.whenDay, { date: v.date, window: v.window ?? "" }) : "";
  return {
    subject: fillDoc(m.job.subject, { org: v.org, ref: v.ref, title: v.title }),
    text: [fillDoc(m.hello, { name: a.name.split(" ")[0] }), "", fillDoc(m.job.body, { org: v.org, ref: v.ref, title: v.title, when }), fillDoc(m.job.action, { link: v.link }), "", v.org].join("\n"),
  };
}
