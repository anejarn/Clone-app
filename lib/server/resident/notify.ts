import "server-only";
import { formatDate } from "@/lib/format";
import { ownerAmount, ownerDate } from "@/lib/i18n/bidi";
import { coownerMessages, fill, isCoownerLocale } from "@/lib/i18n/coowner";
import { notifier } from "@/lib/notifications";
import { slotText } from "@/lib/resident/slots";
import { residentReference } from "@/lib/resident/status";
import { db } from "../db";
import { isoOf, publicBase } from "./common";
import { reportFileName, reportPdf } from "./report";

/**
 * E-mails of the residents' services (V2-6), through the existing notifier (lib/notifications: Brevo when configured,
 * else nothing is sent and the portal still shows everything). To the resident, in the language of their request:
 * request received, devis ready, scheduled, done (with the report PDF; a monitoring visit's is the « rapport de
 * visite »), cancelled. To the associés (French): a new request, a devis accepted or refused, a cancellation by the
 * resident. Never inside a transaction; a failure to send never undoes anything.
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
      coproprieteId: true,
      serviceDate: true,
      startMinutes: true,
      endMinutes: true,
      doneAt: true,
      coproOwner: { select: { name: true, email: true, user: { select: { email: true } } } },
      organization: { select: { name: true } },
      quotes: { where: { status: "SENT" }, select: { totalCents: true, validUntil: true }, take: 1 },
    },
  });
  if (!r) return { delivered: false };
  const to = r.coproOwner.email ?? r.coproOwner.user?.email ?? null;
  const locale = isCoownerLocale(r.locale) ? r.locale : "fr";
  const t = coownerMessages(locale).services.mail;
  const ref = residentReference(r.id);
  const date = r.serviceDate ? ownerDate(isoOf(r.serviceDate), locale) : r.doneAt ? ownerDate(isoOf(r.doneAt), locale) : "";
  const window = r.startMinutes !== null && r.endMinutes !== null ? slotText({ start: r.startMinutes, end: r.endMinutes }) : "";
  const quote = r.quotes[0];
  const vars = { org: r.organization.name, ref, title: r.title, window, amount: quote ? ownerAmount(quote.totalCents, locale) : "", date: event === "quote" && quote ? ownerDate(isoOf(quote.validUntil), locale) : date };
  const tpl = event === "done" && r.kind === "MONITORING" ? t.visit : t[event];
  const link = `${publicBase()}/copropriete/${r.coproprieteId}/services/${r.id}`;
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
        to: { email: to, name: r.coproOwner.name },
        subject: fill(tpl.subject, vars),
        text: [fill(t.hello, { name: r.coproOwner.name }), "", fill(tpl.body, vars), "", fill(t.link, { link }), "", r.organization.name].join("\n"),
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
  const task = await db.task.findFirst({ where: { id: taskId, organizationId }, select: { residentRequest: { select: { id: true, status: true, reportSentAt: true } } } });
  const r = task?.residentRequest;
  if (!r || r.status !== "DONE" || r.reportSentAt) return;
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
  const r = await db.residentRequest.findFirst({ where: { id: requestId, organizationId }, select: { id: true, title: true, serviceDate: true, copropriete: { select: { name: true } }, lot: { select: { number: true } }, organization: { select: { name: true } } } });
  if (!r) return;
  const admins = await db.user.findMany({ where: { organizationId, role: "ADMIN", deactivatedAt: null }, select: { name: true, email: true }, orderBy: { id: "asc" } });
  const link = `${publicBase()}/admin/services-residents/${r.id}`;
  for (const a of admins) {
    await notifier()
      .send({
        kind: `resident.staff_${event}`,
        to: { email: a.email, name: a.name },
        subject: `${r.organization.name} — ${STAFF_SUBJECT[event]} (${residentReference(r.id)})`,
        text: [`${STAFF_SUBJECT[event]} : « ${r.title} », ${r.copropriete.name}, lot ${r.lot.number}${r.serviceDate ? `, le ${formatDate(r.serviceDate)}` : ""}.`, "", link].join("\n"),
        channels: ["email"],
      })
      .catch(() => ({ delivered: false }));
  }
}

/** To the partner's active accounts: a job at a resident's was given to them (no resident's contact, no sale price). */
export async function notifyPartnerJob(organizationId: string, requestId: string): Promise<void> {
  const r = await db.residentRequest.findFirst({ where: { id: requestId, organizationId }, select: { id: true, title: true, serviceDate: true, startMinutes: true, endMinutes: true, partnerId: true, organization: { select: { name: true } } } });
  if (!r?.partnerId) return;
  const accounts = await db.user.findMany({ where: { organizationId, partnerId: r.partnerId, role: "PARTNER", deactivatedAt: null }, select: { name: true, email: true }, orderBy: { id: "asc" } });
  const link = `${publicBase()}/partenaire/interventions/${r.id}`;
  const when = r.serviceDate ? ` le ${formatDate(r.serviceDate)}${r.startMinutes !== null && r.endMinutes !== null ? ` (${slotText({ start: r.startMinutes, end: r.endMinutes })})` : ""}` : "";
  for (const a of accounts) {
    await notifier()
      .send({
        kind: "resident.partner_job",
        to: { email: a.email, name: a.name },
        subject: `${r.organization.name} — intervention ${residentReference(r.id)} : ${r.title}`,
        text: [`Bonjour ${a.name.split(" ")[0]},`, "", `${r.organization.name} vous confie une intervention chez un résident (réf. ${residentReference(r.id)}) : ${r.title}${when}.`, `Le détail et l'adresse sont dans votre espace partenaire : ${link}`, "", r.organization.name].join("\n"),
        channels: ["email"],
      })
      .catch(() => ({ delivered: false }));
  }
}
