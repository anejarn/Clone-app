"use client";

import { CheckCircle2 } from "lucide-react";
import { useState } from "react";
import { QrCode } from "@/components/admin/QrCode";
import { Button } from "@/components/ui/Button";
import { authClient } from "@/lib/auth-client";
import { authErrorMessage } from "@/lib/auth-messages";
import type { StaffMessages } from "@/lib/i18n/staff";
import { useHydrated } from "@/lib/use-hydrated";

const field = "h-12 w-full rounded-sm border border-ink-faint bg-white px-4 text-body-l outline-none focus:border-ink focus:ring-1 focus:ring-ink";
const card = "max-w-2xl rounded-lg border border-line bg-white p-5 md:p-6";

/** The secret from an otpauth:// URI, in groups of four for typing by hand. */
function secretOf(totpURI: string): string {
  const secret = new URL(totpURI).searchParams.get("secret") ?? "";
  return secret.replace(/(.{4})/g, "$1 ").trim();
}

function BackupCodes({ codes }: { codes: string[] }) {
  return (
    <ul data-testid="backup-codes" className="mt-3 grid grid-cols-2 gap-2 font-mono text-body sm:grid-cols-5">
      {codes.map((c) => (
        <li key={c} className="rounded-sm bg-surface-2 px-2 py-1.5 text-center">
          {c}
        </li>
      ))}
    </ul>
  );
}

type Step = { name: "start" } | { name: "scan"; totpURI: string; backupCodes: string[] } | { name: "done"; backupCodes: string[] };

/**
 * Enrollment: password → QR code and secret → first code (which turns double authentification on) → backup codes.
 * Every step goes through Better Auth's twoFactor endpoints (/api/auth/two-factor/*), which check the session. Used by
 * the team (/admin/securite, compulsory) and the owners (/proprietaire/securite, optional): `doneHref` is where to go.
 */
/** Texts from the server page, in the member's language (lib/i18n/staff `twoFactor`); sign-in errors too. */
export function TwoFactorSetup({ enabled, t, doneHref = "/admin", doneLabel = t.done }: { enabled: boolean; t: StaffMessages["twoFactor"]; doneHref?: string; doneLabel?: string }) {
  const [step, setStep] = useState<Step>({ name: "start" });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Submits through JavaScript only (method="post" so a password never reaches an address).
  const hydrated = useHydrated();
  const [newCodes, setNewCodes] = useState<string[] | null>(null);

  async function run<T>(fn: () => Promise<{ data: T | null; error: { code?: string; message?: string; status?: number } | null }>) {
    setBusy(true);
    setError(null);
    const { data, error } = await fn();
    setBusy(false);
    if (error) setError(authErrorMessage(error, t.authErrors));
    return error ? null : data;
  }

  const errorLine = error && (
    <p role="alert" className="mt-3 text-error">
      {error}
    </p>
  );

  if (enabled && step.name !== "done") {
    return (
      <div className={card}>
        <p className="flex items-center gap-2 font-semibold" data-testid="two-factor-on">
          <CheckCircle2 className="size-5 text-success" aria-hidden="true" />
          {t.enabled}
        </p>
        <p className="mt-2 text-ink-muted">{t.enabledText}</p>
        <form
          method="post"
          className="mt-5 space-y-3 border-t border-line pt-5"
          onSubmit={async (e) => {
            e.preventDefault();
            const password = String(new FormData(e.currentTarget).get("password") ?? "");
            const data = await run(() => authClient.twoFactor.generateBackupCodes({ password }));
            if (data) setNewCodes(data.backupCodes);
          }}
        >
          <p className="font-medium">{t.newCodes}</p>
          <p className="text-caption text-ink-muted">{t.oldCodes}</p>
          <label className="block">
            <span className="mb-1 block text-micro font-medium">{t.password}</span>
            <input name="password" type="password" required autoComplete="current-password" className={field} />
          </label>
          <Button type="submit" variant="outline" size="sm" disabled={busy || !hydrated}>
            {t.generate}
          </Button>
          {errorLine}
          {newCodes && <BackupCodes codes={newCodes} />}
        </form>
      </div>
    );
  }

  if (step.name === "start") {
    return (
      <form
        method="post"
        className={`${card} space-y-4`}
        onSubmit={async (e) => {
          e.preventDefault();
          const password = String(new FormData(e.currentTarget).get("password") ?? "");
          const data = await run(() => authClient.twoFactor.enable({ password, issuer: "Sigma" }));
          if (data && "totpURI" in data && data.totpURI) setStep({ name: "scan", totpURI: data.totpURI, backupCodes: data.backupCodes ?? [] });
        }}
      >
        <p className="font-semibold">{t.enable}</p>
        <p className="text-ink-muted">{t.enableText}</p>
        <label className="block">
          <span className="mb-1 block text-micro font-medium">{t.password}</span>
          <input name="password" type="password" required autoComplete="current-password" className={field} />
        </label>
        <Button type="submit" variant="primary" disabled={busy || !hydrated}>
          {busy ? t.wait : t.start}
        </Button>
        {errorLine}
      </form>
    );
  }

  if (step.name === "scan") {
    return (
      <div className={`${card} space-y-5`}>
        <div>
          <p className="font-semibold">{t.step1}</p>
          <p className="mt-1 text-ink-muted">{t.step1Text}</p>
        </div>
        <div className="flex flex-col items-start gap-4 sm:flex-row sm:items-center">
          <QrCode value={step.totpURI} label={t.qrLabel} className="size-44 shrink-0 rounded-sm border border-line" />
          <div className="min-w-0">
            <p className="text-micro font-medium text-ink-muted">{t.key}</p>
            <p data-testid="totp-secret" className="break-all font-mono text-body-l tracking-wide">
              {secretOf(step.totpURI)}
            </p>
          </div>
        </div>
        <form
          method="post"
          className="space-y-3 border-t border-line pt-5"
          onSubmit={async (e) => {
            e.preventDefault();
            const code = String(new FormData(e.currentTarget).get("code") ?? "").replace(/\s/g, "");
            const data = await run(() => authClient.twoFactor.verifyTotp({ code }));
            if (data) setStep({ name: "done", backupCodes: step.backupCodes });
          }}
        >
          <p className="font-semibold">{t.step2}</p>
          <label className="block max-w-xs">
            <span className="mb-1 block text-micro font-medium">{t.code}</span>
            <input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" maxLength={7} required className={field} />
          </label>
          <Button type="submit" variant="primary" disabled={busy || !hydrated}>
            {busy ? t.checking : t.activate}
          </Button>
          {errorLine}
        </form>
      </div>
    );
  }

  return (
    <div className={`${card} space-y-4`}>
      <p className="flex items-center gap-2 font-semibold" data-testid="two-factor-on">
        <CheckCircle2 className="size-5 text-success" aria-hidden="true" />
        {t.enabled}
      </p>
      <div>
        <p className="font-medium">{t.backupCodes}</p>
        <p className="mt-1 text-ink-muted">{t.backupText}</p>
        <BackupCodes codes={step.backupCodes} />
      </div>
      {/* A full page load, so the frame and every cached segment see the new session. */}
      <a href={doneHref} className="inline-flex h-12 items-center rounded-sm bg-brand px-6 font-semibold text-white hover:bg-brand-strong">
        {doneLabel}
      </a>
    </div>
  );
}
