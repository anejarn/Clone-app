import { PaymentError, type CallbackAck, type PaymentProvider, type ProviderEvent, type RefundResult } from "./types";

/**
 * STUB — the international payment link for foreign guests (a provider to be chosen with the bank: NONE is chosen
 * here). NOT IMPLEMENTED and never pretends to work: PAYMENTS_PROVIDER=international gives a disabled provider with
 * this notice. What any such provider must give the adapter (docs/PAIEMENTS.md § « Lien international »):
 *
 * - createPayment: a hosted payment page or link for an amount in MAD (or the provider's presentment currency, with the
 *   MAD amount settled — to be validated with the Office des changes), returning its URL and the provider's reference;
 * - verifyCallback: a signed webhook (HMAC or public-key signature, timestamp, event id) — verified before anything;
 * - refund (partial and full) and fetchStatus through its API;
 * - no card data ever reaching Sigma (hosted page or tokenised fields only: no PCI DSS scope beyond SAQ A).
 * Several providers can coexist later (CMI for Moroccan cards, this one for foreign cards): the adapter would then
 * choose by the payer's card country or a choice on the payment step — not done in V2-1.
 */
export class InternationalPaymentProvider implements PaymentProvider {
  readonly name = "international";
  readonly configured = false;
  readonly notice = "Le lien de paiement international n'est pas encore choisi ni branché : aucun paiement en ligne possible.";
  async createPayment(): Promise<never> {
    throw new PaymentError("NOT_IMPLEMENTED", this.notice);
  }
  verifyCallback(): ProviderEvent {
    throw new PaymentError("NOT_IMPLEMENTED", this.notice);
  }
  acknowledge(ok: boolean): CallbackAck {
    return { status: ok ? 200 : 400, body: JSON.stringify({ ok }), contentType: "application/json" };
  }
  async refund(): Promise<RefundResult> {
    throw new PaymentError("NOT_IMPLEMENTED", this.notice);
  }
  async fetchStatus(): Promise<ProviderEvent | null> {
    return null;
  }
}
