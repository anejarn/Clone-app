"use client";

import { Link2, RefreshCw, Trash2 } from "lucide-react";
import { useActionState, useId, useState, useTransition } from "react";
import {
  issueExportLinkAction,
  removeImportUrlAction,
  revokeExportLinkAction,
  saveBookingRulesAction,
  setImportUrlAction,
  syncNowAction,
  type ChannelFormState,
} from "@/app/admin/biens/channel-actions";
import { resolveConflictAction } from "@/app/admin/synchronisation/actions";
import { CopyButton } from "@/components/guide/CopyButton";
import { Button } from "@/components/ui/Button";
import type { ChecklistItem, PlatformGuide } from "@/lib/channels/guides";
import type { StaffMessages } from "@/lib/i18n/staff";
import { fill } from "@/lib/i18n/staff/text";
import { SetupGuide } from "./SetupGuide";

/**
 * Back-office forms of the calendar synchronisation (Lot 7). The server actions re-check everything. Texts in the
 * member's language, from the page (lib/i18n/staff `sync.forms`, `sync.guide`).
 */
type T = StaffMessages["sync"]["forms"];

const input =
  "h-11 w-full rounded-sm border border-ink-faint bg-white px-3 text-body outline-none focus:border-ink focus:ring-1 focus:ring-ink aria-[invalid=true]:border-error";

function Feedback({ state }: { state: ChannelFormState }) {
  return (
    <>
      {state.error && (
        <p role="alert" className="rounded-sm border border-error bg-[#fdecea] p-3 text-error">
          {state.error}
        </p>
      )}
      {state.warning && (
        <p role="status" className="rounded-sm border border-[#8a5a00] bg-[#fff6e0] p-3 text-[#5c3c00]">
          {state.warning}
        </p>
      )}
      {state.message && (
        <p role="status" className="rounded-sm bg-brand-tint p-3 font-medium text-brand-deep">
          {state.message}
        </p>
      )}
    </>
  );
}

function useAction() {
  const [state, setState] = useState<ChannelFormState>({});
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<ChannelFormState>) => start(async () => setState(await fn()));
  return { state, pending, run };
}

export interface FeedCardProps {
  listingId: string;
  source: string;
  label: string;
  exportUrl: string | null;
  exportRevoked: boolean;
  importHost: string | null;
  importHint: string;
  exportHint: string;
  /** Already formatted on the server. */
  status: { tone: "ok" | "warn" | "error" | "none"; text: string };
  /** Lot 7b: the connection guide, its checklist and the platform's names of the home. */
  guide: PlatformGuide;
  caveat: string;
  test: string;
  checklist: ChecklistItem[];
  platformListingId: string | null;
  platformListingName: string | null;
  t: T;
  guideTexts: StaffMessages["sync"]["guide"];
}

export function FeedCard(p: FeedCardProps) {
  const t = p.t;
  const id = useId();
  const { state, pending, run } = useAction();
  const [importState, saveImport, saving] = useActionState(setImportUrlAction.bind(null, p.listingId, p.source), {});
  const tone = { ok: "text-success", warn: "text-[#8a5a00]", error: "text-error", none: "text-ink-muted" }[p.status.tone];
  return (
    <section className="rounded-lg border border-line bg-white p-4 md:p-6" aria-labelledby={`${id}-t`} data-testid={`feed-${p.source}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id={`${id}-t`} className="text-title-s font-semibold">
          {p.label}
        </h2>
        <p className={`text-caption font-semibold ${tone}`} data-testid="feed-status">
          {p.status.text}
        </p>
      </div>

      <div className="mt-4 grid gap-5 lg:grid-cols-2">
        <div>
          <h3 className="font-semibold">{fill(t.exportTitle, { label: p.label })}</h3>
          <p className="mt-1 text-caption text-ink-muted">
            {p.exportHint}
            {t.exportSecret}
          </p>
          {p.exportUrl ? (
            <div className="mt-3 space-y-2">
              <input className={input} readOnly value={p.exportUrl} aria-label={fill(t.exportLink, { label: p.label })} data-testid="export-url" onFocus={(e) => e.currentTarget.select()} />
              <div className="flex flex-wrap gap-2">
                <CopyButton value={p.exportUrl} label={t.copyLink} copiedLabel={t.linkCopied} />
                <Button type="button" variant="outline" size="sm" disabled={pending} onClick={() => confirm(t.confirmRegenerate) && run(() => issueExportLinkAction(p.listingId, p.source))}>
                  <RefreshCw className="size-4" aria-hidden="true" />
                  {t.regenerate}
                </Button>
                <Button type="button" variant="outline" size="sm" disabled={pending} onClick={() => confirm(t.confirmRevoke) && run(() => revokeExportLinkAction(p.listingId, p.source))}>
                  <Trash2 className="size-4" aria-hidden="true" />
                  {t.revoke}
                </Button>
              </div>
            </div>
          ) : (
            <div className="mt-3">
              {p.exportRevoked && <p className="mb-2 text-caption text-ink-muted">{t.revoked}</p>}
              <Button type="button" variant="outline" size="sm" disabled={pending} onClick={() => run(() => issueExportLinkAction(p.listingId, p.source))}>
                <Link2 className="size-4" aria-hidden="true" />
                {t.createExport}
              </Button>
            </div>
          )}
        </div>

        <div>
          <h3 className="font-semibold">{fill(t.importTitle, { label: p.label })}</h3>
          <p className="mt-1 text-caption text-ink-muted">
            {p.importHint}
            {t.every10}
          </p>
          {p.importHost && (
            <p className="mt-2 text-body">
              {t.saved}
              <span className="font-semibold" dir="ltr">
                {p.importHost}
              </span>
              {t.encrypted}
            </p>
          )}
          <form action={saveImport} className="mt-3 space-y-2">
            <label htmlFor={`${id}-url`} className="block text-caption font-semibold">
              {p.importHost ? t.replaceUrl : t.platformUrl}
            </label>
            <input id={`${id}-url`} name="url" type="url" required maxLength={2048} placeholder="https://…" className={input} autoComplete="off" />
            <Button type="submit" size="sm" disabled={saving}>
              {t.saveUrl}
            </Button>
          </form>
          {p.importHost && (
            <div className="mt-3 flex flex-wrap gap-2">
              <Button type="button" variant="primary" size="sm" disabled={pending} onClick={() => run(() => syncNowAction(p.listingId, p.source))}>
                <RefreshCw className={`size-4 ${pending ? "animate-spin" : ""}`} aria-hidden="true" />
                {t.syncNow}
              </Button>
              <Button type="button" variant="outline" size="sm" disabled={pending} onClick={() => confirm(t.confirmRemove) && run(() => removeImportUrlAction(p.listingId, p.source))}>
                {t.removeUrl}
              </Button>
            </div>
          )}
          <div className="mt-3 space-y-2" aria-live="polite">
            <Feedback state={importState} />
          </div>
        </div>
      </div>
      <div className="mt-3 space-y-2" aria-live="polite">
        <Feedback state={state} />
      </div>
      <SetupGuide
        listingId={p.listingId}
        source={p.source}
        label={p.label}
        guide={p.guide}
        caveat={p.caveat}
        test={p.test}
        checklist={p.checklist}
        platformListingId={p.platformListingId}
        platformListingName={p.platformListingName}
        t={p.guideTexts}
      />
    </section>
  );
}

export function BookingRulesForm({ listingId, preparationDays, minNoticeDays, t }: { listingId: string; preparationDays: number; minNoticeDays: number; t: T }) {
  const [state, action, pending] = useActionState(saveBookingRulesAction.bind(null, listingId), {});
  return (
    <form action={action} className="rounded-lg border border-line bg-white p-4 md:p-6" aria-labelledby="rules-title">
      <h2 id="rules-title" className="text-title-s font-semibold">
        {t.rules}
      </h2>
      <p className="mt-1 text-ink-muted">
        {t.rulesHelp} <strong>{t.rulesReport}</strong>
        {t.rulesNoIcal}
      </p>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <label className="block">
          <span className="block font-semibold">{t.prep}</span>
          <span className="block text-caption text-ink-muted">{t.prepHint}</span>
          <input name="preparationDays" type="number" min={0} max={7} step={1} required defaultValue={preparationDays} className={`${input} mt-1`} />
        </label>
        <label className="block">
          <span className="block font-semibold">{t.notice}</span>
          <span className="block text-caption text-ink-muted">{t.noticeHint}</span>
          <input name="minNoticeDays" type="number" min={0} max={30} step={1} required defaultValue={minNoticeDays} className={`${input} mt-1`} />
        </label>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Button type="submit" size="sm" disabled={pending}>
          {t.saveRules}
        </Button>
      </div>
      <div className="mt-3 space-y-2" aria-live="polite">
        <Feedback state={state} />
      </div>
    </form>
  );
}

export function ConflictActions({ conflictId, canReplace, t }: { conflictId: string; canReplace: boolean; t: T }) {
  const { state, pending, run } = useAction();
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {canReplace && (
          <Button
            type="button"
            variant="primary"
            size="sm"
            disabled={pending}
            onClick={() => confirm(t.confirmReplace) && run(() => resolveConflictAction(conflictId, "REPLACE"))}
          >
            {t.replace}
          </Button>
        )}
        <Button type="button" variant="outline" size="sm" disabled={pending} onClick={() => run(() => resolveConflictAction(conflictId, "DISMISS"))}>
          {t.dismiss}
        </Button>
      </div>
      <div aria-live="polite">
        <Feedback state={state} />
      </div>
    </div>
  );
}
