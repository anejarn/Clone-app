"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/Button";
import type { AccessState } from "@/app/admin/syndic/actions";

/** « Donner accès » to a copropriétaire (V2-5): the invitation link (and WhatsApp share) shown once, as for any invitation. */
export function AccessForm({ action, label, whatsappLabel }: { action: (prev: AccessState) => Promise<AccessState>; label: string; whatsappLabel: string }) {
  const [state, run, pending] = useActionState<AccessState>(action, {});
  return (
    <form action={run} className="space-y-2">
      {state.error && (
        <p role="alert" className="text-error">
          {state.error}
        </p>
      )}
      {state.message && (
        <p role="status" className="text-caption">
          {state.message}
        </p>
      )}
      {state.link && (
        <p className="break-all rounded-sm bg-surface-2 p-2 text-caption" data-testid="syndic-invite-link">
          {state.link}
        </p>
      )}
      {state.whatsapp && (
        <a href={state.whatsapp} target="_blank" rel="noopener noreferrer" className="text-caption underline">
          {whatsappLabel}
        </a>
      )}
      {!state.link && !state.message && (
        <Button type="submit" size="sm" variant="outline" disabled={pending}>
          {label}
        </Button>
      )}
    </form>
  );
}
