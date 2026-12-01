import { undoBatchAction } from "@/app/admin/revenus/actions";
import { ActionForm } from "@/components/quality/ActionForm";
import { fill, plural, staffDateTime, staffMad, type StaffLocale, type StaffMessages } from "@/lib/i18n/staff";
import { isolate } from "@/lib/i18n/staff/text";
import type { JournalBatch } from "@/lib/server/revenue/journal";

/**
 * The price journal's batches (V2-4): what changed (nights, a home's base values, a season or event), before → after,
 * who or which tool, why, and « Annuler » when it can still be undone. Server component (the undo form is a client
 * island bound to the batch on the server).
 */
export function JournalList({ batches, t, locale, showListing = true }: { batches: readonly JournalBatch[]; t: StaffMessages["dynamic"]["journal"]; locale: StaffLocale; showListing?: boolean }) {
  const day = (iso: string) => isolate(`${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`, locale);
  const mad = (c: number) => staffMad(c, locale);
  if (!batches.length) return <p className="mt-2 text-ink-muted">{t.empty}</p>;
  return (
    <ul className="mt-3 divide-y divide-line" data-testid="price-journal">
      {batches.map((b) => {
        const who = b.actorName ?? (b.origin === "IMPORT" ? fill(t.tool, { name: b.source ?? "—" }) : b.origin === "AUTO" ? t.worker : "—");
        let what: string;
        if (b.target === "NIGHT") what = fill(t.nightsLine, { nights: plural(t.nights, b.changes, locale), from: day(b.first!), to: day(b.last!) });
        else if (b.target === "LISTING" && b.before && b.after)
          what = fill(t.listingLine, {
            before: mad(b.before.priceCents),
            after: mad(b.after.priceCents),
            minBefore: b.before.minNights,
            minAfter: b.after.minNights,
            cleanBefore: mad(b.before.cleaningFeeCents),
            cleanAfter: mad(b.after.cleaningFeeCents),
          });
        else what = fill(b.ruleEvent === "created" ? t.ruleCreated : b.ruleEvent === "deleted" ? t.ruleDeleted : t.ruleUpdated, { name: b.ruleName ?? "—" });
        return (
          <li key={b.batchId} className="flex flex-col gap-2 py-3 md:flex-row md:items-start md:justify-between" data-testid="journal-batch" data-target={b.target} data-origin={b.origin}>
            <div className="min-w-0">
              <p className="font-medium">
                {t.origin[b.origin]} · {t.target[b.target]}
                {showListing && b.listingTitle && <> · {b.listingTitle}</>}
                {b.undone && <span className="ms-2 rounded-pill bg-surface-3 px-2 py-0.5 text-micro">{t.undone}</span>}
              </p>
              <p className="text-body">{what}</p>
              {b.sample.length > 0 && (
                <p className="text-caption text-ink-muted">
                  {b.sample.map((s) => `${day(s.night)} : ${mad(s.beforeCents)} → ${mad(s.afterCents)}`).join(" ; ")}
                  {b.changes > b.sample.length && " …"}
                </p>
              )}
              <p className="text-caption text-ink-muted">
                {staffDateTime(b.at, locale)} · {who}
                {b.undoOf && <> · {t.undoOf}</>}
              </p>
              {b.reason && <p className="text-caption text-ink-muted break-words">{fill(t.reason, { reason: b.reason.length > 300 ? `${b.reason.slice(0, 300)}…` : b.reason })}</p>}
            </div>
            {b.undoable && <ActionForm action={undoBatchAction.bind(null, b.batchId)} submit={t.undo} variant="outline" className="shrink-0 space-y-2" confirmText={t.confirmUndo} testId="journal-undo" />}
          </li>
        );
      })}
    </ul>
  );
}
