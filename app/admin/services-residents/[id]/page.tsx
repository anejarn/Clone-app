import Link from "next/link";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { residentCard } from "@/components/admin/resident/ResidentTabs";
import { ActionForm, fieldClass, labelClass } from "@/components/quality/ActionForm";
import { fill, staffDate, staffDateTime, staffMad, staffMessages, staffNumber } from "@/lib/i18n/staff";
import { formatTimeOfDay } from "@/lib/operations/schedule";
import { requireAdminPage } from "@/lib/server/authz";
import { db } from "@/lib/server/db";
import { residentSettings, todayIso } from "@/lib/server/resident/common";
import { taskAssignees } from "@/lib/server/operations/tasks";
import { staffRequest } from "@/lib/server/resident/views";
import { staffTitle } from "@/lib/server/staff-metadata";
import { billingAction, cancelAction, completeAction, notesAction, paymentAction, scheduleAction, sendQuoteAction } from "../actions";

export const generateMetadata = staffTitle("Demande d'un résident");

const day = (iso: string) => new Date(`${iso}T00:00:00Z`);
const amount = (cents: number) => (cents / 100).toFixed(2);
const QUOTE_ROWS = 6;

/** One resident's request (V2-6): what was asked, devis editor, scheduling (agent or partner), payment, notes, report. */
export default function Page(props: PageProps<"/admin/services-residents/[id]">) {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content {...props} />
    </Suspense>
  );
}

async function Content({ params }: PageProps<"/admin/services-residents/[id]">) {
  const { id } = await params;
  const access = await requireAdminPage("/admin/services-residents");
  const locale = access.user.locale ?? "fr";
  const t = staffMessages(locale).resident;
  const r = await staffRequest(access.organizationId, id);
  if (!r) {
    return (
      <AdminPage title={t.detail.notFound} locale={locale}>
        <Link href="/admin/services-residents" className="underline">
          {t.detail.back}
        </Link>
      </AdminPage>
    );
  }
  const [members, partners, settings] = await Promise.all([
    taskAssignees(access.organizationId),
    db.partner.findMany({ where: { organizationId: access.organizationId, active: true }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    residentSettings(access.organizationId),
  ]);
  const last = r.quotes[0];
  const canQuote = r.kind === "MAINTENANCE" && ["NEW", "QUOTED", "DECLINED"].includes(r.status);
  const canSchedule = r.status === "ACCEPTED" || r.status === "SCHEDULED";
  const slot = settings.slots[0];
  const rows = Array.from({ length: QUOTE_ROWS }, (_, i) => last?.lines[i] ?? null);
  return (
    <AdminPage title={`${r.reference} · ${r.title}`} intro={r.ownerRequest ? `${t.kind[r.kind]} · ${r.copropriete} · ${t.billing.ownerTag}` : `${t.kind[r.kind]} · ${r.copropriete} · ${r.lot}`} locale={locale}>
      <Link href="/admin/services-residents" className="mb-4 inline-block underline">
        {t.detail.back}
      </Link>
      <div className="grid gap-4 lg:grid-cols-2">
        <section className={residentCard} aria-labelledby="summary">
          <h2 id="summary" className="text-title-s font-semibold" data-testid="resident-status">
            {t.status[r.status]}
          </h2>
          <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-caption">
            <dt className="text-ink-muted">{t.detail.resident}</dt>
            <dd>{r.resident}</dd>
            <dt className="text-ink-muted">{t.detail.contact}</dt>
            <dd>
              <bdi>{[r.residentPhone, r.residentEmail].filter(Boolean).join(" · ") || "—"}</bdi>
            </dd>
            <dt className="text-ink-muted">{t.detail.address}</dt>
            <dd>
              {r.ownerRequest ? `${r.copropriete}, ${r.address}` : `${r.copropriete}, ${r.address} · ${r.lot}`}
            </dd>
            {r.serviceDate && (
              <>
                <dt className="text-ink-muted">{t.list.planned}</dt>
                <dd>{fill(t.detail.planned, { date: staffDate(day(r.serviceDate), locale), window: r.window ?? "" })}</dd>
              </>
            )}
            {(r.partner || r.assignee) && (
              <>
                <dt className="text-ink-muted">{t.list.who}</dt>
                <dd>{r.partner ?? r.assignee}</dd>
              </>
            )}
            {r.saleTotalCents !== null && (
              <>
                <dt className="text-ink-muted">{t.detail.amount}</dt>
                <dd className="font-semibold" data-testid="resident-amount">
                  {staffMad(r.saleTotalCents, locale)}
                  {r.kind !== "MAINTENANCE" && r.unitPriceCents !== null && <span className="ms-2 font-normal text-ink-muted">{fill(t.detail.quantity, { n: r.quantity, price: staffMad(r.unitPriceCents, locale) })}</span>}
                </dd>
                <dt className="text-ink-muted">{t.detail.cost}</dt>
                <dd>{staffMad(r.costTotalCents ?? 0, locale)}</dd>
                <dt className="text-ink-muted">{t.detail.margin}</dt>
                <dd data-testid="resident-margin">
                  {staffMad(r.marginCents ?? 0, locale)}
                  {r.marginBps !== null && <span className="ms-2 text-ink-muted">{fill(t.detail.marginRate, { rate: staffNumber(`${(r.marginBps / 100).toFixed(1).replace(".", ",")} %`, locale) })}</span>}
                </dd>
              </>
            )}
          </dl>
          {r.planId && <p className="mt-2 text-caption text-ink-muted">{t.detail.plan}</p>}
          {r.cancelReason && <p className="mt-2 text-caption">{fill(t.detail.cancelReason, { reason: r.cancelReason })}</p>}
          {r.task && (
            <p className="mt-3 text-caption">
              <Link href={`/admin/mes-taches/${r.task.id}`} className="underline">
                {t.detail.task}
              </Link>{" "}
              · {t.detail.taskStatus[r.task.status as keyof typeof t.detail.taskStatus]}
            </p>
          )}
          {r.status === "DONE" && (
            <p className="mt-3 text-caption">
              <a href={`/admin/services-residents/${r.id}/rapport`} className="font-semibold underline" target="_blank" rel="noopener">
                {t.detail.report}
              </a>
              {r.reportSentAt && <span className="ms-2 text-ink-muted">{fill(t.detail.reportSent, { date: staffDateTime(new Date(r.reportSentAt), locale) })}</span>}
            </p>
          )}
        </section>
        <section className={residentCard} aria-labelledby="asked">
          <h2 id="asked" className="text-title-s font-semibold">
            {t.detail.description}
          </h2>
          <p className="mt-1 text-caption text-ink-muted">{fill(t.detail.created, { date: staffDate(day(r.createdAt.slice(0, 10)), locale) })}</p>
          {r.description && <p className="mt-2 whitespace-pre-line">{r.description}</p>}
          {r.files.length > 0 && (
            <ul className="mt-3 flex flex-wrap gap-2" aria-label={t.detail.photos}>
              {r.files.map((f) => (
                <li key={f.id}>
                  <a href={f.url} target="_blank" rel="noopener">
                    {/* eslint-disable-next-line @next/next/no-img-element -- private file served by /media */}
                    <img src={f.url} alt={`${t.detail.photos} (${f.kind === "WORK_PHOTO" ? t.complete.photos : t.detail.description})`} className="size-24 rounded-sm object-cover" />
                  </a>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {r.kind === "MAINTENANCE" && (
        <section className={`${residentCard} mt-4`} aria-labelledby="quote">
          <h2 id="quote" className="text-title-s font-semibold">
            {t.quote.title}
          </h2>
          {r.quotes.length === 0 ? (
            <p className="mt-2 text-caption text-ink-muted">{t.quote.none}</p>
          ) : (
            <ul className="mt-2 space-y-3">
              {r.quotes.map((q) => (
                <li key={q.id} className="rounded-sm border border-line-soft p-3" data-testid="resident-quote" data-status={q.status}>
                  <p className="font-semibold">
                    {fill(t.quote.number, { n: q.number })} · {t.quoteStatus[q.status]}
                    {q.expired && <span className="ms-2 text-error">{t.quote.expired}</span>}
                  </p>
                  <div className="overflow-x-auto">
                    <table className="mt-2 w-full min-w-[520px] text-caption">
                      <thead>
                        <tr className="text-ink-muted">
                          <th className="text-start font-medium">{t.quote.label}</th>
                          <th className="text-end font-medium">{t.quote.qty}</th>
                          <th className="text-end font-medium">{t.quote.unit}</th>
                          <th className="text-end font-medium">{t.quote.cost}</th>
                          <th className="text-end font-medium">{t.quote.total}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {q.lines.map((l, i) => (
                          <tr key={i}>
                            <td>{l.label}</td>
                            <td className="text-end">{l.quantity}</td>
                            <td className="text-end">{staffMad(l.unitCents, locale)}</td>
                            <td className="text-end">{staffMad(l.costUnitCents, locale)}</td>
                            <td className="text-end">{staffMad(l.totalCents, locale)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <p className="mt-2 text-caption">
                    {t.quote.total} : <strong>{staffMad(q.totalCents, locale)}</strong> · {t.detail.cost} : {staffMad(q.costTotalCents, locale)} · {t.detail.margin} : {staffMad(q.marginCents, locale)} · {fill(t.quote.validity, { date: staffDate(day(q.validUntil), locale) })}
                  </p>
                  {q.note && <p className="mt-1 whitespace-pre-line text-caption">{q.note}</p>}
                </li>
              ))}
            </ul>
          )}
          {canQuote && (
            <details className="mt-4" open={r.status === "NEW"}>
              <summary className="cursor-pointer font-semibold">{r.status === "QUOTED" ? t.quote.replace : t.quote.new}</summary>
              <ActionForm action={sendQuoteAction.bind(null, r.id)} submit={t.quote.send} className="mt-3 space-y-3" testId="resident-quote-form">
                <p className="text-caption text-ink-muted">{t.quote.costHint}</p>
                <div className="space-y-2">
                  {rows.map((l, i) => (
                    <div key={i} className="grid grid-cols-2 gap-2 md:grid-cols-[3fr_1fr_1.5fr_1.5fr]">
                      <label className="col-span-2 md:col-span-1">
                        <span className={i === 0 ? labelClass : "sr-only"}>{t.quote.label}</span>
                        <input name="label" defaultValue={l?.label ?? ""} maxLength={160} className={fieldClass} aria-label={`${t.quote.label} ${i + 1}`} />
                      </label>
                      <label>
                        <span className={i === 0 ? labelClass : "sr-only"}>{t.quote.qty}</span>
                        <input name="qty" inputMode="numeric" defaultValue={l ? String(l.quantity) : ""} className={fieldClass} aria-label={`${t.quote.qty} ${i + 1}`} />
                      </label>
                      <label>
                        <span className={i === 0 ? labelClass : "sr-only"}>{t.quote.unit}</span>
                        <input name="unit" inputMode="decimal" defaultValue={l ? amount(l.unitCents) : ""} className={fieldClass} aria-label={`${t.quote.unit} ${i + 1}`} />
                      </label>
                      <label>
                        <span className={i === 0 ? labelClass : "sr-only"}>{t.quote.cost}</span>
                        <input name="cost" inputMode="decimal" defaultValue={l ? amount(l.costUnitCents) : ""} className={fieldClass} aria-label={`${t.quote.cost} ${i + 1}`} />
                      </label>
                    </div>
                  ))}
                </div>
                <div className="grid gap-3 md:grid-cols-2">
                  <label>
                    <span className={labelClass}>{t.quote.validUntil}</span>
                    <input type="date" name="validUntil" min={todayIso()} className={fieldClass} />
                    <span className="text-micro text-ink-muted">{fill(t.quote.validHint, { days: settings.quoteValidityDays })}</span>
                  </label>
                  <label>
                    <span className={labelClass}>{t.quote.note}</span>
                    <textarea name="note" maxLength={2000} rows={2} className={`${fieldClass} h-auto py-2`} />
                  </label>
                </div>
              </ActionForm>
            </details>
          )}
        </section>
      )}

      {canSchedule && (
        <section className={`${residentCard} mt-4`} aria-labelledby="schedule">
          <h2 id="schedule" className="text-title-s font-semibold">
            {r.status === "SCHEDULED" ? t.schedule.reschedule : t.schedule.title}
          </h2>
          <ActionForm action={scheduleAction.bind(null, r.id)} submit={t.schedule.submit} className="mt-3 space-y-3" testId="resident-schedule-form">
            <div className="grid gap-3 md:grid-cols-3">
              <label>
                <span className={labelClass}>{t.schedule.day}</span>
                <input type="date" name="day" required min={todayIso()} defaultValue={r.serviceDate ?? ""} className={fieldClass} />
              </label>
              <label>
                <span className={labelClass}>{t.schedule.start}</span>
                <input type="time" name="start" required defaultValue={r.window?.slice(0, 5) ?? formatTimeOfDay(slot.start)} className={fieldClass} />
              </label>
              <label>
                <span className={labelClass}>{t.schedule.end}</span>
                <input type="time" name="end" required defaultValue={r.window?.slice(6, 11) ?? formatTimeOfDay(slot.end)} className={fieldClass} />
              </label>
            </div>
            <div className="grid gap-3 md:grid-cols-2">
              <label>
                <span className={labelClass}>{t.schedule.agent}</span>
                <select name="assigneeId" defaultValue={r.task?.assigneeId ?? ""} className={fieldClass}>
                  <option value="">{t.schedule.unassigned}</option>
                  {members.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span className={labelClass}>{t.schedule.partner}</span>
                <select name="partnerId" defaultValue={r.partnerId ?? ""} className={fieldClass}>
                  <option value="">{t.schedule.noPartner}</option>
                  {partners.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <p className="text-caption text-ink-muted">{t.schedule.partnerHint}</p>
          </ActionForm>
        </section>
      )}

      {r.status === "SCHEDULED" && r.partnerId && (
        <section className={`${residentCard} mt-4`} aria-labelledby="complete">
          <h2 id="complete" className="text-title-s font-semibold">
            {t.complete.title}
          </h2>
          <ActionForm action={completeAction.bind(null, r.id)} submit={t.complete.submit} className="mt-3 space-y-3">
            <label className="block">
              <span className={labelClass}>{t.complete.note}</span>
              <textarea name="note" maxLength={4000} rows={3} className={`${fieldClass} h-auto py-2`} />
            </label>
            <label className="block">
              <span className={labelClass}>{t.complete.photos}</span>
              <input type="file" name="photos" accept="image/jpeg,image/png,image/webp" multiple className="block w-full text-caption" />
            </label>
          </ActionForm>
        </section>
      )}

      {r.ownerRequest && (
        <section className={`${residentCard} mt-4`} aria-labelledby="billing" data-testid="resident-billing">
          <h2 id="billing" className="text-title-s font-semibold">
            {t.billing.title}
          </h2>
          <p className="mt-1 text-caption text-ink-muted">{t.billing.help}</p>
          {r.statement && (
            <p className="mt-2 font-medium" data-testid="resident-statement-state" data-state={r.statement}>
              {t.billing.state[r.statement]}
              {r.expenseId && r.statement !== "TO_COME" && (
                <>
                  {" "}
                  <Link href="/admin/finances/depenses" className="underline">
                    {t.billing.expense}
                  </Link>
                </>
              )}
            </p>
          )}
          {r.canChangeBilling && (
            <ActionForm action={billingAction.bind(null, r.id)} submit={t.billing.submit} className="mt-3 flex flex-wrap items-end gap-3" testId="resident-billing-form">
              <label>
                <span className={labelClass}>{t.billing.choice}</span>
                <select name="billing" defaultValue={r.billing} className={fieldClass}>
                  {(["DIRECT", "OWNER_STATEMENT"] as const).map((b) => (
                    <option key={b} value={b}>
                      {t.billing.mode[b]}
                    </option>
                  ))}
                </select>
              </label>
            </ActionForm>
          )}
        </section>
      )}

      {r.status === "DONE" && r.billing === "DIRECT" && (
        <section className={`${residentCard} mt-4`} aria-labelledby="payment">
          <h2 id="payment" className="text-title-s font-semibold">
            {t.payment.title}
          </h2>
          {r.paidAt && r.paymentMethod ? (
            <p className="mt-2" data-testid="resident-paid">
              {fill(t.payment.paid, { date: staffDate(day(r.paidAt.slice(0, 10)), locale), method: t.method[r.paymentMethod] })}
            </p>
          ) : (
            <ActionForm action={paymentAction.bind(null, r.id)} submit={t.payment.submit} className="mt-3 flex flex-wrap items-end gap-3">
              <label>
                <span className={labelClass}>{t.payment.method}</span>
                <select name="method" defaultValue="CASH" className={fieldClass}>
                  {(["CASH", "CARD", "BANK_TRANSFER", "OTHER"] as const).map((m) => (
                    <option key={m} value={m}>
                      {t.method[m]}
                    </option>
                  ))}
                </select>
              </label>
            </ActionForm>
          )}
          <p className="mt-2 text-caption text-ink-muted">{t.payment.note}</p>
        </section>
      )}

      <section className={`${residentCard} mt-4`} aria-labelledby="journal">
        <h2 id="journal" className="text-title-s font-semibold">
          {t.detail.journal}
        </h2>
        {r.journal.length === 0 ? (
          <p className="mt-2 text-caption text-ink-muted">{t.detail.journalNone}</p>
        ) : (
          <ul className="mt-2 text-caption" data-testid="resident-journal">
            {r.journal.map((e, i) => (
              <li key={i} data-account={e.account}>
                {e.period} · {staffMessages(locale).finances.account[e.account as keyof StaffAccount]} · {staffMad(e.amountCents, locale)}
              </li>
            ))}
          </ul>
        )}
        <p className="mt-2 text-caption text-ink-muted">{t.detail.journalNote}</p>
      </section>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <section className={residentCard} aria-labelledby="notes">
          <h2 id="notes" className="text-title-s font-semibold">
            {t.notes.title}
          </h2>
          <ActionForm action={notesAction.bind(null, r.id)} submit={t.notes.submit} className="mt-3 space-y-3">
            <label className="block">
              <span className={labelClass}>{t.notes.work}</span>
              <textarea name="workNote" defaultValue={r.workNote} maxLength={4000} rows={3} className={`${fieldClass} h-auto py-2`} />
            </label>
            <label className="block">
              <span className={labelClass}>{t.notes.internal}</span>
              <textarea name="internalNote" defaultValue={r.internalNote} maxLength={2000} rows={2} className={`${fieldClass} h-auto py-2`} />
            </label>
          </ActionForm>
        </section>
        {!["DONE", "CANCELLED"].includes(r.status) && (
          <section className={residentCard} aria-labelledby="cancel">
            <h2 id="cancel" className="text-title-s font-semibold">
              {t.cancel.title}
            </h2>
            <ActionForm action={cancelAction.bind(null, r.id)} submit={t.cancel.submit} confirmText={t.cancel.confirm} variant="outline" className="mt-3 space-y-3">
              <label className="block">
                <span className={labelClass}>{t.cancel.reason}</span>
                <input name="reason" maxLength={500} className={fieldClass} />
              </label>
            </ActionForm>
          </section>
        )}
      </div>
    </AdminPage>
  );
}

type StaffAccount = ReturnType<typeof staffMessages>["finances"]["account"];
