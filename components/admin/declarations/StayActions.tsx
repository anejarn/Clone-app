"use client";

import type { StaffMessages } from "@/lib/i18n/staff";
import { BadgeCheck, Calculator, CheckCircle2, Lock, Undo2, Unlock } from "lucide-react";
import { useState, useTransition } from "react";
import { computeTaxAction, setDeclaredAction, setTaxClosedAction, validateCheckinAction, type SimpleResult } from "@/app/admin/declarations/actions";
import { Button } from "@/components/ui/Button";

/** The buttons' texts in the member's language (lib/i18n/staff `declarations.buttons`), passed by the page. */
type Texts = StaffMessages["declarations"]["buttons"];

/** Small buttons of Déclarations and of a booking's page (ADMIN): declared or not, tax computed / closed / reopened. */

function useRun() {
  const [pending, start] = useTransition();
  const [result, setResult] = useState<SimpleResult>({});
  const run = (fn: () => Promise<SimpleResult>) => {
    setResult({});
    start(async () => setResult(await fn()));
  };
  return { pending, result, run };
}

function Result({ r }: { r: SimpleResult }) {
  if (r.error)
    return (
      <p role="alert" className="text-caption text-error">
        {r.error}
      </p>
    );
  if (r.message)
    return (
      <p role="status" className="text-caption font-medium text-brand-deep">
        {r.message}
      </p>
    );
  return null;
}

export function DeclareButton({ bookingId, declared, t }: { bookingId: string; declared: boolean; t: Texts }) {
  const { pending, result, run } = useRun();
  return (
    <div className="space-y-1" aria-live="polite">
      {declared ? (
        <Button type="button" variant="outline" size="sm" disabled={pending} onClick={() => confirm(t.confirmUndeclare) && run(() => setDeclaredAction(bookingId, false))}>
          <Undo2 className="size-4" aria-hidden="true" />
          {t.undeclare}
        </Button>
      ) : (
        <Button type="button" variant="primary" size="sm" disabled={pending} onClick={() => run(() => setDeclaredAction(bookingId, true))}>
          <CheckCircle2 className="size-4" aria-hidden="true" />
          {t.declare}
        </Button>
      )}
      <Result r={result} />
    </div>
  );
}

export function TaxActions({ bookingId, computed, closed, t }: { bookingId: string; computed: boolean; closed: boolean; t: Texts }) {
  const { pending, result, run } = useRun();
  return (
    <div className="space-y-1" aria-live="polite">
      <div className="flex flex-wrap gap-2">
        {!closed && (
          <Button type="button" variant="outline" size="sm" disabled={pending} onClick={() => run(() => computeTaxAction(bookingId))}>
            <Calculator className="size-4" aria-hidden="true" />
            {computed ? t.recompute : t.compute}
          </Button>
        )}
        {closed ? (
          <Button type="button" variant="outline" size="sm" disabled={pending} onClick={() => confirm(t.confirmReopen) && run(() => setTaxClosedAction(bookingId, false))}>
            <Unlock className="size-4" aria-hidden="true" />
            {t.reopen}
          </Button>
        ) : (
          <Button type="button" variant="outline" size="sm" disabled={pending} onClick={() => confirm(t.confirmClose) && run(() => setTaxClosedAction(bookingId, true))}>
            <Lock className="size-4" aria-hidden="true" />
            {t.close}
          </Button>
        )}
      </div>
      <Result r={result} />
    </div>
  );
}

/** Lot 9a: validates the stay's online check-in (the guest's fiches checked against the documents). */
export function ValidateCheckinButton({ scope, t }: { scope: { bookingId: string } | { taskId: string }; t: Texts }) {
  const { pending, result, run } = useRun();
  return (
    <div className="space-y-1" aria-live="polite">
      <Button
        type="button"
        variant="primary"
        size="sm"
        disabled={pending}
        onClick={() => confirm(t.confirmValidate) && run(() => validateCheckinAction(scope))}
      >
        <BadgeCheck className="size-4" aria-hidden="true" />
        {t.validate}
      </Button>
      <Result r={result} />
    </div>
  );
}
