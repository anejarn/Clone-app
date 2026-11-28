"use client";

import { useActionState, type ReactNode } from "react";
import type { FormState } from "@/lib/quality/form-state";
import { Button } from "@/components/ui/Button";

export const fieldClass = "h-11 w-full rounded-sm border border-ink-faint bg-white px-3 text-body outline-none focus:border-ink focus:ring-1 focus:ring-ink";
export const labelClass = "mb-1 block text-micro font-medium";

/**
 * A form posting to a Lot 11 server action (bound to its ids on the server page), with its feedback (role="alert" /
 * "status") and a submit button that waits. `confirmText`: asked with confirm() before sending.
 */
export function ActionForm({
  action,
  children,
  submit,
  className,
  confirmText,
  label,
  variant = "dark",
  testId,
}: {
  action: (prev: FormState, form: FormData) => Promise<FormState>;
  children?: ReactNode;
  submit: string;
  className?: string;
  confirmText?: string;
  label?: string;
  variant?: "dark" | "outline" | "primary" | "link";
  testId?: string;
}) {
  const [state, run, pending] = useActionState<FormState, FormData>(action, {});
  return (
    <form
      action={run}
      key={state.saved ?? 0}
      aria-label={label}
      data-testid={testId}
      className={className ?? "space-y-3"}
      onSubmit={(e) => {
        if (confirmText && !confirm(confirmText)) e.preventDefault();
      }}
    >
      {state.error && (
        <p role="alert" className="rounded-sm border border-error bg-[#fdecea] p-3 text-error">
          {state.error}
        </p>
      )}
      {state.message && (
        <p role="status" className="rounded-sm bg-brand-tint p-3 font-medium text-brand-deep">
          {state.message}
        </p>
      )}
      {children}
      <Button type="submit" size="sm" variant={variant} disabled={pending}>
        {submit}
      </Button>
    </form>
  );
}
