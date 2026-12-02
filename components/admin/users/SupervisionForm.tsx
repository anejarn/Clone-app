"use client";

import { useActionState } from "react";
import { setSupervisionAction } from "@/app/admin/utilisateurs/actions";
import { Button } from "@/components/ui/Button";

interface Texts {
  userTitle: string;
  userHint: string;
  userSave: string;
  userNoHomes: string;
  taking: string;
}

/** The homes an agent supervises (their « lot d'appartements »): ticked = they see and assign every task of the home. */
export function SupervisionForm({ userId, homes, supervised, t }: { userId: string; homes: { id: string; title: string; address: string }[]; supervised: string[]; t: Texts }) {
  const [state, action, pending] = useActionState(setSupervisionAction.bind(null, userId), {});
  return (
    <form action={action} className="space-y-3 rounded-lg border border-line bg-white p-4 md:p-6" data-testid="supervision-form">
      <h2 className="text-title-s font-semibold">{t.userTitle}</h2>
      <p className="text-caption text-ink-muted">{t.userHint}</p>
      {state.error && (
        <p role="alert" className="font-semibold text-error">
          {state.error}
        </p>
      )}
      {state.message && (
        <p role="status" className="font-semibold text-success">
          {state.message}
        </p>
      )}
      {homes.length === 0 ? (
        <p className="text-ink-muted">{t.userNoHomes}</p>
      ) : (
        <>
          <ul className="grid gap-2 sm:grid-cols-2">
            {homes.map((h) => (
              <li key={h.id}>
                <label className="flex min-h-11 items-start gap-2">
                  <input type="checkbox" name="listingId" value={h.id} defaultChecked={supervised.includes(h.id)} className="mt-1 size-4" />
                  <span>
                    <span className="font-semibold">{h.title}</span>
                    <span className="block text-caption text-ink-muted">{h.address}</span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
          <Button type="submit" variant="dark" disabled={pending}>
            {pending ? t.taking : t.userSave}
          </Button>
        </>
      )}
    </form>
  );
}
