"use client";

import { useActionState, useId } from "react";
import { changeRoleAction, resetTwoFactorAction, setUserActiveAction, type ActionState } from "@/app/admin/utilisateurs/actions";
import { Button } from "@/components/ui/Button";
import { ROLES } from "@/lib/admin/users";
import type { StaffMessages } from "@/lib/i18n/staff";

/** Texts in the member's language, from the page (lib/i18n/staff `users.forms`). */
type T = StaffMessages["users"]["forms"];
import type { Role } from "@/lib/generated/prisma/enums";

const input = "h-11 w-full rounded-sm border border-ink-faint bg-white px-3 text-body-l outline-none focus:border-ink focus:ring-1 focus:ring-ink";
const card = "rounded-lg border border-line bg-white p-4 md:p-6";

function Feedback({ state }: { state: ActionState }) {
  if (state.error) {
    return (
      <p role="alert" className="rounded-sm border border-error bg-[#fdecea] p-3 text-error">
        {state.error}
      </p>
    );
  }
  if (state.message) {
    return (
      <p role="status" className="rounded-sm bg-brand-tint p-3 font-medium text-brand-deep">
        {state.message}
      </p>
    );
  }
  return null;
}

function Confirm({ label }: { label: string }) {
  return (
    <label className="flex items-start gap-3">
      <input type="checkbox" name="confirm" required className="mt-1 size-4 accent-brand" />
      <span>{label}</span>
    </label>
  );
}

export function RoleForm({ userId, role, self, t, roles }: { userId: string; role: Role; self: boolean; t: T; roles: Record<Role, string> }) {
  const [state, action, pending] = useActionState(changeRoleAction.bind(null, userId), {});
  const id = useId();
  return (
    <form action={action} className={`${card} space-y-3`}>
      <h2 className="text-title-s font-semibold">{t.roleTitle}</h2>
      <p className="text-ink-muted">
        {t.roleHelp}
        {self && t.roleSelf}
      </p>
      <Feedback state={state} />
      <label htmlFor={id} className="block text-micro font-medium">
        {t.newRole}
      </label>
      <div className="flex flex-col gap-3 sm:flex-row">
        <select id={id} name="role" defaultValue={role} className={`${input} sm:max-w-xs`}>
          {ROLES.map((r) => (
            <option key={r} value={r}>
              {roles[r]}
            </option>
          ))}
        </select>
        <Button type="submit" variant="dark" disabled={pending}>
          {pending ? t.wait : t.changeRole}
        </Button>
      </div>
    </form>
  );
}

export function ResetTwoFactorForm({ userId, t }: { userId: string; t: T }) {
  const [state, action, pending] = useActionState(resetTwoFactorAction.bind(null, userId), {});
  return (
    <form action={action} className={`${card} space-y-3`}>
      <h2 className="text-title-s font-semibold">{t.resetTitle}</h2>
      <p className="text-ink-muted">{t.resetHelp}</p>
      <Feedback state={state} />
      <label className="block max-w-sm">
        <span className="mb-1 block text-micro font-medium">{t.password}</span>
        <input name="password" type="password" required autoComplete="current-password" className={input} />
      </label>
      <Confirm label={t.confirmIdentity} />
      <Button type="submit" variant="outline" disabled={pending}>
        {pending ? t.wait : t.reset}
      </Button>
    </form>
  );
}

export function ActiveForm({ userId, active, t }: { userId: string; active: boolean; t: T }) {
  const [state, action, pending] = useActionState(setUserActiveAction.bind(null, userId, !active), {});
  return (
    <form action={action} className={`${card} space-y-3`}>
      <h2 className="text-title-s font-semibold">{active ? t.deactivate : t.reactivate}</h2>
      <p className="text-ink-muted">{active ? t.deactivateHelp : t.reactivateHelp}</p>
      <Feedback state={state} />
      {active && <Confirm label={t.confirmDeactivate} />}
      <Button type="submit" variant={active ? "outline" : "primary"} disabled={pending} className={active ? "border-error text-error" : undefined}>
        {pending ? t.wait : active ? t.deactivate : t.reactivate}
      </Button>
    </form>
  );
}
