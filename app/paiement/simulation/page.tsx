import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { paymentsProvider } from "@/lib/payments";
import { SimulatedPaymentProvider } from "@/lib/payments/simulated";
import { formatStatementMad } from "@/lib/finance/statement-pdf";

/** Rendered at request time (cookies, the payment's state). */
export const instant = false;

export const metadata: Metadata = { title: "Paiement simulé", robots: { index: false, follow: false } };

/**
 * V2-1, PAYMENTS_PROVIDER=simulated only: the simulated bank's hosted page. The tester chooses the outcome; the form
 * posts to /api/payments/simulated, which sends the signed callback and comes back to Sigma's return page. A tampered or
 * expired URL is refused. Deliberately plain and bilingual: it stands for a bank's page, not one of Sigma's.
 */
export default async function Page({ searchParams }: PageProps<"/paiement/simulation">) {
  await connection();
  const provider = paymentsProvider();
  if (!(provider instanceof SimulatedPaymentProvider)) notFound();
  const raw = await searchParams;
  const page = provider.verifyPage(Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v])));
  return (
    <main className="mx-auto min-h-screen max-w-[520px] px-4 py-10" data-testid="simulated-bank">
      <div className="rounded-lg border-2 border-dashed border-ink-faint bg-white p-6">
        <p className="text-caption font-semibold uppercase tracking-wide text-ink-muted">Banque simulée · Simulated bank</p>
        <h1 className="mt-2 font-display text-title font-semibold">Paiement de démonstration</h1>
        <p className="mt-1 text-ink-muted">Aucune carte, aucun débit réel. No card, nothing is charged.</p>
        {!page ? (
          <p role="alert" className="mt-6 text-error" data-testid="simulated-invalid">
            Lien de paiement invalide ou expiré. Invalid or expired payment link.
          </p>
        ) : (
          <>
            <dl className="mt-6 space-y-1">
              <div className="flex justify-between gap-4">
                <dt>Montant · Amount</dt>
                <dd className="font-semibold tabular-nums" data-testid="simulated-amount">
                  {formatStatementMad(page.amountCents)}
                </dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt>Objet · For</dt>
                <dd className="text-end">{page.desc}</dd>
              </div>
            </dl>
            <form method="post" action="/api/payments/simulated" className="mt-6 flex flex-col gap-3">
              {(["ref", "amount", "currency", "desc", "return", "exp", "sig"] as const).map((k) => (
                <input key={k} type="hidden" name={k} value={page[k]} />
              ))}
              <button name="outcome" value="success" className="h-12 rounded-sm bg-brand px-6 font-semibold text-white hover:bg-brand-strong">
                Payer (succès) · Pay (success)
              </button>
              <button name="outcome" value="failure" className="h-12 rounded-sm border border-ink px-6 font-semibold">
                Refuser le paiement · Decline
              </button>
              <button name="outcome" value="cancel" className="h-12 rounded-sm px-6 font-semibold underline">
                Abandonner · Cancel
              </button>
            </form>
          </>
        )}
      </div>
    </main>
  );
}
