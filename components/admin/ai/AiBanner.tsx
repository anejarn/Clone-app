import Link from "next/link";

/** Shown wherever an AI feature would be: the provider's key is missing on the server (Lot 13). */
export function AiNotConfiguredBanner({ compact = false, text }: { compact?: boolean; text?: string }) {
  if (compact) {
    return (
      <p className="text-caption text-ink-muted" data-testid="ai-not-configured">
        IA non configurée (clé DEEPSEEK_API_KEY absente du serveur).
      </p>
    );
  }
  return (
    <p role="note" className="rounded-lg border-2 border-error bg-white p-4 font-medium text-error" data-testid="ai-not-configured">
      {text ?? <>IA non configurée : la clé du fournisseur (DEEPSEEK_API_KEY) n&apos;est pas installée sur le serveur. Aucune fonction d&apos;IA ne peut être utilisée et rien n&apos;est envoyé.
      Voir docs/DEPLOIEMENT.md et la notice ci-dessous.</>}
    </p>
  );
}

/** Why a feature isn't offered, with the way to the settings. */
const NOTE_FR = { notConfigured: "IA non configurée (clé DEEPSEEK_API_KEY absente du serveur).", off: "IA désactivée pour cette fonction.", settings: "Paramètres → IA" };

/** `t`: the member's texts (lib/i18n/staff `listings.ai.note`) on a translated page; French otherwise. */
export function AiUnavailableNote({ reason, t = NOTE_FR }: { reason: "NOT_CONFIGURED" | "NOTICE" | "OFF"; t?: typeof NOTE_FR }) {
  return (
    <p className="text-caption text-ink-muted" data-testid={reason === "NOT_CONFIGURED" ? "ai-not-configured" : "ai-off"}>
      {reason === "NOT_CONFIGURED" ? t.notConfigured : t.off}{" "}
      <Link href="/admin/parametres/ia" className="underline underline-offset-2">
        {t.settings}
      </Link>
    </p>
  );
}
