import { PaymentError, type CallbackAck, type PaymentProvider } from "./types";

/**
 * No online payment (the default: PAYMENTS_PROVIDER unset or "disabled"). Every page keeps the V1 flow: the booking
 * request is confirmed without payment, services and residents' jobs are paid on the spot and recorded by hand.
 */
export class DisabledPaymentProvider implements PaymentProvider {
  readonly name = "disabled";
  readonly configured = false;
  constructor(readonly notice = "Aucun fournisseur de paiement en ligne n'est configuré (PAYMENTS_PROVIDER).") {}
  async createPayment(): Promise<never> {
    throw new PaymentError("NOT_CONFIGURED", "Paiement en ligne non configuré.");
  }
  verifyCallback(): never {
    throw new PaymentError("NOT_CONFIGURED", "Paiement en ligne non configuré.");
  }
  acknowledge(ok: boolean): CallbackAck {
    return { status: ok ? 200 : 400, body: JSON.stringify({ ok }), contentType: "application/json" };
  }
  async refund(): Promise<never> {
    throw new PaymentError("NOT_CONFIGURED", "Paiement en ligne non configuré.");
  }
  async fetchStatus() {
    return null;
  }
}
