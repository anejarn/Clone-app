import { CmiPaymentProvider } from "./cmi";
import { DisabledPaymentProvider } from "./disabled";
import { InternationalPaymentProvider } from "./international";
import { SimulatedPaymentProvider } from "./simulated";
import type { PaymentProvider } from "./types";

/**
 * The payment provider of the process (V2-1), from the environment (PAYMENTS_PROVIDER):
 * - unset or "disabled": no online payment — the V1 flow is unchanged (the default);
 * - "simulated": the local simulation (lib/payments/simulated.ts) — tests, e2e, demos; refused in production unless
 *   PAYMENTS_ALLOW_SIMULATED=1 (only the e2e server sets it). Its secret: PAYMENTS_SIMULATED_SECRET, else derived from
 *   BETTER_AUTH_SECRET;
 * - "cmi", "international": NOT IMPLEMENTED yet (stubs documenting what to plug): disabled, with a notice.
 * The provider is only half of it: each organization turns online payment on in Paiements → Paramètres (off by
 * default), and chooses deposit or full payment, per home if needed.
 */

export type { CallbackAck, CreatedPayment, CreatePaymentInput, PaymentProvider, ProviderEvent, ProviderPaymentStatus, RefundInput, RefundResult } from "./types";
export { PaymentError } from "./types";

export function createPaymentsProvider(env: Record<string, string | undefined> = process.env): PaymentProvider {
  const choice = env.PAYMENTS_PROVIDER?.trim().toLowerCase();
  if (!choice || choice === "disabled" || choice === "off") return new DisabledPaymentProvider();
  if (choice === "simulated") {
    if (env.NODE_ENV === "production" && env.PAYMENTS_ALLOW_SIMULATED !== "1") return new DisabledPaymentProvider("Le paiement simulé est refusé en production (PAYMENTS_ALLOW_SIMULATED).");
    const secret = env.PAYMENTS_SIMULATED_SECRET?.trim() || env.BETTER_AUTH_SECRET?.trim();
    if (!secret || secret.length < 16) return new DisabledPaymentProvider("Paiement simulé : secret manquant (PAYMENTS_SIMULATED_SECRET ou BETTER_AUTH_SECRET).");
    return new SimulatedPaymentProvider(secret);
  }
  if (choice === "cmi") return new CmiPaymentProvider();
  if (choice === "international") return new InternationalPaymentProvider();
  return new DisabledPaymentProvider(`Fournisseur de paiement inconnu : ${choice.slice(0, 40)}.`);
}

let current: PaymentProvider | undefined;

export function paymentsProvider(): PaymentProvider {
  current ??= createPaymentsProvider();
  return current;
}

/** Tests replace the provider; undefined goes back to the environment's. */
export function setPaymentsProvider(p: PaymentProvider | undefined) {
  current = p;
}
