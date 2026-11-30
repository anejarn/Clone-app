"use client";

import { useActionState, useId, useState, useTransition } from "react";
import {
  invitePartnerAction,
  markPartnerMonthPaidAction,
  resendPartnerInvitationAction,
  revokePartnerAccessAction,
  revokePartnerInvitationAction,
  type PartnerPortalState,
} from "@/app/admin/conciergerie/partner-portal-actions";
import { Feedback } from "@/components/admin/guide/GuideForms";
import { IssuedLinkCard } from "@/components/admin/users/IssuedLinkCard";
import type { StaffMessages } from "@/lib/i18n/staff";
import { fill } from "@/lib/i18n/staff/text";

/**
 * « Espace partenaire » on a partner's page (V2-2, associés): the partner's accesses (remove one), the invitations
 * (invite, resend, revoke: the existing invitation flow, role PARTNER), the months of services carried out with what is
 * still due (mark a month paid). Texts and formatted values come from the page; the actions re-check everything.
 */

type P = StaffMessages["concierge"]["portal"];
type U = StaffMessages["users"]["forms"];

export interface PortalAccountItem {
  id: string;
  name: string;
  email: string;
  lastSignIn: string | null;
  deactivated: boolean;
}
export interface PortalInvitationItem {
  id: string;
  email: string;
  status: string;
  expires: string;
  open: boolean;
}
export interface PortalMonthItem {
  month: string;
  label: string;
  count: number;
  total: string;
  paid: string;
  due: string;
  hasDue: boolean;
}

const input =
  "h-11 w-full rounded-sm border border-ink-faint bg-white px-3 text-body-l outline-none focus:border-ink focus:ring-1 focus:ring-ink aria-[invalid=true]:border-error";
const card = "rounded-lg border border-line bg-white p-4 md:p-6";
const small = "inline-flex h-10 items-center rounded-sm border border-ink bg-white px-3 font-semibold text-ink hover:bg-surface-2 disabled:opacity-60";

export function PartnerPortalPanel(props: { partnerId: string; partnerActive: boolean; accounts: PortalAccountItem[]; invitations: PortalInvitationItem[]; months: PortalMonthItem[]; t: P; u: U }) {
  const { partnerId, t, u } = props;
  const [state, invite, inviting] = useActionState<PartnerPortalState, FormData>(invitePartnerAction.bind(null, partnerId), {});
  const [pending, start] = useTransition();
  const [other, setOther] = useState<PartnerPortalState>({});
  const run = (fn: () => Promise<PartnerPortalState>) => start(async () => setOther(await fn()));
  const emailId = useId();
  const phoneId = useId();
  const e = state.fieldErrors ?? {};
  const issued = other.issued ?? state.issued;
  return (
    <section className={`${card} space-y-5`} aria-labelledby="portal-title" data-testid="partner-portal-admin">
      <div>
        <h2 id="portal-title" className="text-title-s font-semibold">
          {t.title}
        </h2>
        <p className="mt-1 text-caption text-ink-muted">{t.intro}</p>
      </div>
      <Feedback state={other.error || other.message ? { error: other.error, message: other.message } : { error: state.error, message: state.issued ? undefined : state.message }} />
      {issued && <IssuedLinkCard issued={issued} t={u} />}

      <div>
        <h3 className="mb-2 font-semibold">{t.accounts}</h3>
        {props.accounts.length === 0 ? (
          <p className="text-ink-muted">{t.noAccounts}</p>
        ) : (
          <ul className="divide-y divide-line-soft rounded-sm border border-line" data-testid="partner-accounts">
            {props.accounts.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
                <span>
                  <span className="block font-medium">{a.name}</span>
                  <span className="block text-caption text-ink-muted">
                    {a.email} · {a.deactivated ? t.deactivated : a.lastSignIn ? fill(t.lastSignIn, { date: a.lastSignIn }) : t.neverSignedIn}
                  </span>
                </span>
                {!a.deactivated && (
                  <button
                    type="button"
                    disabled={pending}
                    className={small}
                    onClick={() => {
                      if (!window.confirm(fill(t.confirmRevoke, { name: a.name }))) return;
                      run(() => revokePartnerAccessAction(partnerId, a.id));
                    }}
                  >
                    {t.revoke}
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      {props.invitations.length > 0 && (
        <div>
          <h3 className="mb-2 font-semibold">{t.invitations}</h3>
          <ul className="divide-y divide-line-soft rounded-sm border border-line" data-testid="partner-invitations">
            {props.invitations.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
                <span>
                  <span className="block font-medium">{i.email}</span>
                  <span className="block text-caption text-ink-muted">
                    {i.status} · {fill(t.expires, { date: i.expires })}
                  </span>
                </span>
                {i.open && (
                  <span className="flex gap-2">
                    <button type="button" disabled={pending} className={small} onClick={() => run(() => resendPartnerInvitationAction(partnerId, i.id))}>
                      {t.resend}
                    </button>
                    <button type="button" disabled={pending} className={small} onClick={() => run(() => revokePartnerInvitationAction(partnerId, i.id))}>
                      {t.revokeInvitation}
                    </button>
                  </span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {props.partnerActive ? (
        <form action={invite} noValidate className="space-y-3 border-t border-line-soft pt-4" data-testid="partner-invite-form">
          <h3 className="font-semibold">{t.invite}</h3>
          <p className="text-caption text-ink-muted">{t.inviteHelp}</p>
          <div className="grid gap-3 md:grid-cols-2">
            <div>
              <label htmlFor={emailId} className="mb-1 block font-medium">
                {t.email}
              </label>
              <input id={emailId} name="email" type="email" required autoComplete="off" defaultValue={state.values?.email ?? ""} aria-invalid={!!e.email} className={input} />
              {e.email && <p className="mt-1 text-caption text-error">{e.email}</p>}
            </div>
            <div>
              <label htmlFor={phoneId} className="mb-1 block font-medium">
                {t.phone}
              </label>
              <input id={phoneId} name="phone" type="tel" autoComplete="off" defaultValue={state.values?.phone ?? ""} aria-invalid={!!e.phone} className={input} />
              {e.phone && <p className="mt-1 text-caption text-error">{e.phone}</p>}
            </div>
          </div>
          <button type="submit" disabled={inviting} className="inline-flex h-11 items-center rounded-sm bg-brand px-4 font-semibold text-white hover:bg-brand-strong disabled:opacity-60">
            {t.sendInvite}
          </button>
        </form>
      ) : (
        <p className="text-ink-muted">{t.inactive}</p>
      )}

      <div className="border-t border-line-soft pt-4">
        <h3 className="font-semibold">{t.dues}</h3>
        <p className="mb-2 text-caption text-ink-muted">{t.duesHelp}</p>
        {props.months.length === 0 ? (
          <p className="text-ink-muted">{t.noDues}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-body" data-testid="partner-dues">
              <thead>
                <tr className="border-b border-line text-caption text-ink-muted">
                  <th scope="col" className="p-2 text-start font-medium">
                    {t.month}
                  </th>
                  <th scope="col" className="p-2 text-end font-medium">
                    {t.count}
                  </th>
                  <th scope="col" className="p-2 text-end font-medium">
                    {t.total}
                  </th>
                  <th scope="col" className="p-2 text-end font-medium">
                    {t.paid}
                  </th>
                  <th scope="col" className="p-2 text-end font-medium">
                    {t.due}
                  </th>
                  <td />
                </tr>
              </thead>
              <tbody>
                {props.months.map((m) => (
                  <tr key={m.month} className="border-b border-line-soft last:border-0" data-month={m.month}>
                    <td className="p-2">{m.label}</td>
                    <td className="p-2 text-end">{m.count}</td>
                    <td className="whitespace-nowrap p-2 text-end">{m.total}</td>
                    <td className="whitespace-nowrap p-2 text-end">{m.paid}</td>
                    <td className="whitespace-nowrap p-2 text-end font-semibold">{m.due}</td>
                    <td className="p-2 text-end">
                      {m.hasDue && (
                        <button
                          type="button"
                          disabled={pending}
                          className={small}
                          onClick={() => {
                            if (!window.confirm(fill(t.confirmMarkPaid, { month: m.label, amount: m.due }))) return;
                            run(() => markPartnerMonthPaidAction(partnerId, m.month));
                          }}
                        >
                          {t.markPaid}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
