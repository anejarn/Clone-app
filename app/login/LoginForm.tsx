"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { Rich } from "@/components/i18n/Rich";
import { LocaleLink as Link, useSiteI18n } from "@/components/i18n/SiteI18n";
import { Button } from "@/components/ui/Button";
import { authClient, useSession } from "@/lib/auth-client";
import { signOut } from "@/lib/sign-out";
import { safeRedirectPath } from "@/lib/safe-redirect";
import { useHydrated } from "@/lib/use-hydrated";

/** The space of a signed-in account, for the « Vous êtes connecté·e » panel (`label`: a key of the sign-in texts). */
export function accountHome(role: unknown): { href: string; label: "homeTeam" | "homeOwner" | "homePartner" | "homeCoowner" | "homeTrips" } {
  if (role === "ADMIN" || role === "AGENT") return { href: "/admin", label: "homeTeam" };
  if (role === "OWNER") return { href: "/proprietaire", label: "homeOwner" };
  if (role === "PARTNER") return { href: "/partenaire", label: "homePartner" };
  if (role === "COOWNER") return { href: "/copropriete", label: "homeCoowner" };
  return { href: "/trips", label: "homeTrips" };
}

/**
 * Shown until the page's JavaScript runs: the forms submit through it (never natively, which would at best send the
 * fields to the server for nothing). Stuck there usually means the page was opened at another address than the
 * app's own (BETTER_AUTH_URL), docs/TESTER_V1.md « Problèmes de connexion ».
 */
function NotReadyHint({ hydrated }: { hydrated: boolean }) {
  const { t } = useSiteI18n();
  if (hydrated) return null;
  return (
    <p className="text-center text-caption text-ink-muted" data-testid="login-not-ready">
      {t.login.notReady}
    </p>
  );
}

/** Team members land in the back-office unless the link said otherwise; a guest lands on the site in their language. */
function destination(next: string | null, role: unknown, localize: (href: string) => string): string {
  if (!next && (role === "ADMIN" || role === "AGENT")) return "/admin";
  if (!next && role === "OWNER") return "/proprietaire";
  if (!next && role === "PARTNER") return "/partenaire";
  if (!next && role === "COOWNER") return "/copropriete";
  return localize(safeRedirectPath(next, window.location.origin));
}

export function LoginForm() {
  const router = useRouter();
  const next = useSearchParams().get("next");
  const { data: session } = useSession();
  const [mode, setMode] = useState<"signin" | "signup" | "twoFactor">("signin");
  const [useBackupCode, setUseBackupCode] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const hydrated = useHydrated();
  const { t, fill, href } = useSiteI18n();
  const x = t.login;
  const errors = x.errors as Record<string, string>;
  const authError = (e: { code?: string; status?: number }) => (e.status === 429 ? errors.TOO_MANY_REQUESTS : (errors[e.code ?? ""] ?? errors.fallback));

  if (session && mode !== "twoFactor") {
    const home = accountHome((session.user as { role?: unknown }).role);
    return (
      <div className="text-center">
        <p className="text-body-l">
          <Rich text={fill(x.signedInAs, { name: session.user.name })} />
        </p>
        <div className="mt-6 flex justify-center gap-3">
          <Link href={home.href} className="inline-flex h-12 items-center rounded-sm bg-ink px-6 font-semibold text-white" data-testid="account-home">
            {x[home.label]}
          </Link>
          <Button
            variant="outline"
            onClick={async () => {
              if (await signOut()) router.refresh();
            }}
          >
            {x.signOut}
          </Button>
        </div>
      </div>
    );
  }

  function done(role: unknown) {
    // Same-origin paths only, so a crafted login link can't send people to another site.
    router.replace(destination(next, role, href));
    router.refresh();
  }

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const email = String(f.get("email") ?? "").trim();
    const password = String(f.get("password") ?? "");
    setBusy(true);
    setError(null);
    const { data, error } =
      mode === "signin"
        ? await authClient.signIn.email({ email, password })
        : await authClient.signUp.email({ email, password, name: String(f.get("name") ?? "").trim() });
    setBusy(false);
    if (error) {
      setError(authError(error));
      return;
    }
    // Double authentification on: no session yet, the code comes next.
    if (data && "twoFactorRedirect" in data && data.twoFactorRedirect) {
      setMode("twoFactor");
      return;
    }
    done(data && "user" in data ? (data.user as { role?: unknown }).role : undefined);
  }

  async function onCode(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const code = String(new FormData(e.currentTarget).get("code") ?? "").replace(/\s/g, "");
    setBusy(true);
    setError(null);
    const { data, error } = useBackupCode
      ? await authClient.twoFactor.verifyBackupCode({ code })
      : await authClient.twoFactor.verifyTotp({ code });
    setBusy(false);
    if (error) {
      setError(authError(error));
      // The challenge is over (expired or too many attempts): start again from the password.
      if (error.code === "INVALID_TWO_FACTOR_COOKIE" || error.code === "TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE") setMode("signin");
      return;
    }
    done((data?.user as { role?: unknown } | undefined)?.role);
  }

  const field = "h-14 w-full rounded-sm border border-ink-faint px-4 text-body-l outline-none focus:border-ink focus:ring-1 focus:ring-ink";

  if (mode === "twoFactor") {
    return (
      <form method="post" onSubmit={onCode} className="space-y-3 text-left">
        <h1 className="mb-2 text-center text-title-l font-semibold">{x.twoFactorTitle}</h1>
        <p className="mb-6 text-center text-ink-muted">
          {useBackupCode
            ? x.backupHint
            : x.totpHint}
        </p>
        <label className="block">
          <span className="mb-1 block text-micro font-medium">{useBackupCode ? x.backupCode : x.totpCode}</span>
          <input
            key={useBackupCode ? "backup" : "totp"}
            name="code"
            required
            autoFocus
            autoComplete="one-time-code"
            inputMode={useBackupCode ? "text" : "numeric"}
            maxLength={useBackupCode ? 32 : 7}
            className={field}
          />
        </label>
        {error && (
          <p role="alert" className="text-error">
            {error}
          </p>
        )}
        <Button type="submit" variant="primary" className="w-full transition-none" disabled={busy || !hydrated}>
          {busy ? x.verifying : x.verify}
        </Button>
        <NotReadyHint hydrated={hydrated} />
        <p className="pt-2 text-center">
          <button
            type="button"
            disabled={!hydrated}
            className="font-semibold text-ink underline"
            onClick={() => {
              setUseBackupCode(!useBackupCode);
              setError(null);
            }}
          >
            {useBackupCode ? x.useApp : x.useBackup}
          </button>
        </p>
      </form>
    );
  }

  return (
    // POST, never GET: even a submit without JavaScript can't put the e-mail and password in the address.
    <form method="post" onSubmit={onSubmit} className="space-y-3 text-left" noValidate={false}>
      <h1 className="mb-6 text-center font-display text-title-l font-semibold">{mode === "signin" ? x.signInTitle : x.signUpTitle}</h1>
      {mode === "signup" && (
        <label className="block">
          <span className="mb-1 block text-micro font-medium">{x.firstName}</span>
          <input name="name" required maxLength={80} autoComplete="given-name" className={field} />
        </label>
      )}
      <label className="block">
        <span className="mb-1 block text-micro font-medium">{x.email}</span>
        <input name="email" type="email" required autoComplete="email" className={field} />
      </label>
      <label className="block">
        <span className="mb-1 block text-micro font-medium">{x.password}</span>
        <input
          name="password"
          type="password"
          required
          minLength={8}
          maxLength={128}
          autoComplete={mode === "signin" ? "current-password" : "new-password"}
          className={field}
        />
      </label>
      {error && (
        <p role="alert" className="text-error">
          {error}
        </p>
      )}
      <Button type="submit" variant="primary" className="w-full transition-none" disabled={busy || !hydrated}>
        {busy ? x.busy : mode === "signin" ? x.signIn : x.signUp}
      </Button>
      <NotReadyHint hydrated={hydrated} />
      <p className="pt-2 text-center text-ink-muted">
        {mode === "signin" ? x.noAccount : x.hasAccount}{" "}
        <button
          type="button"
          // The form is in the page before its script: a click must wait for it rather than be lost.
          disabled={!hydrated}
          className="font-semibold text-ink underline"
          onClick={() => {
            setMode(mode === "signin" ? "signup" : "signin");
            setError(null);
          }}
        >
          {mode === "signin" ? x.goSignUp : x.goSignIn}
        </button>
      </p>
    </form>
  );
}
