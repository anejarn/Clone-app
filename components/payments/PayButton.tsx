"use client";

import { useState, useTransition } from "react";

/** Starts the payment of what is due (a server action that redirects to the provider's page). */
export function PayButton({ action, label, pendingLabel, failed, testId }: { action: () => Promise<{ error: string } | void>; label: string; pendingLabel: string; failed: string; testId?: string }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="space-y-2">
      <button
        type="button"
        data-testid={testId}
        disabled={pending}
        onClick={() =>
          start(async () => {
            setError(null);
            const r = await action();
            if (r && "error" in r) setError(failed);
          })
        }
        className="h-12 rounded-sm bg-brand px-6 font-semibold text-white hover:bg-brand-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-deep disabled:opacity-60"
      >
        {pending ? pendingLabel : label}
      </button>
      {error && (
        <p role="alert" className="text-error">
          {error}
        </p>
      )}
    </div>
  );
}
