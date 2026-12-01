import { PaymentError, type CallbackAck, type PaymentProvider, type ProviderEvent, type RefundResult } from "./types";

/**
 * STUB — the CMI gateway (Centre Monétique Interbancaire) of Sigma's bank, for Moroccan cards. NOT IMPLEMENTED: the bank
 * contract is not signed, no credentials exist, and nothing here pretends to work. Selecting PAYMENTS_PROVIDER=cmi
 * gives a disabled provider with this notice (lib/payments/index.ts). What to plug, once the bank has given its
 * integration kit (docs/PAIEMENTS.md § « Brancher CMI »):
 *
 * - createPayment: CMI's hosted page takes an HTML form POST (not a redirect): return the URL of a Sigma page that
 *   renders the auto-submitted form (clientid, oid = paymentId, amount in MAD with a dot, currency 504, okUrl / failUrl
 *   = returnUrl, callbackUrl, rnd, storetype, lang, hash = the bank's hash of these fields with the store key);
 *   providerRef = oid (CMI echoes it back).
 * - verifyCallback: the bank's server-to-server POST to /api/payments/callback/cmi (form-encoded): recompute its HASH
 *   with the store key (constant-time compare), check the source per the bank's instructions (IP list or TLS), map
 *   ProcReturnCode / Response to SUCCEEDED / FAILED, amount and currency (504 → MAD), eventId = oid + TransId.
 * - acknowledge: CMI expects the plain-text answer « ACTION=POSTAUTH » on success (« APPROVED »/« FAILURE » per kit).
 * - refund / fetchStatus: the bank's back-office API (or its manual refund procedure: then refund returns PENDING and an
 *   associé confirms it once done).
 * Environment (to be decided with the bank): PAYMENTS_CMI_CLIENT_ID, PAYMENTS_CMI_STORE_KEY, PAYMENTS_CMI_GATEWAY_URL.
 */
export class CmiPaymentProvider implements PaymentProvider {
  readonly name = "cmi";
  readonly configured = false;
  readonly notice = "CMI n'est pas encore branché (contrat bancaire à signer) : aucun paiement en ligne possible.";
  async createPayment(): Promise<never> {
    throw new PaymentError("NOT_IMPLEMENTED", this.notice);
  }
  verifyCallback(): ProviderEvent {
    throw new PaymentError("NOT_IMPLEMENTED", this.notice);
  }
  acknowledge(ok: boolean): CallbackAck {
    // TODO(CMI): the kit's exact answer.
    return { status: ok ? 200 : 400, body: ok ? "ACTION=POSTAUTH" : "FAILURE", contentType: "text/plain" };
  }
  async refund(): Promise<RefundResult> {
    throw new PaymentError("NOT_IMPLEMENTED", this.notice);
  }
  async fetchStatus(): Promise<ProviderEvent | null> {
    return null;
  }
}
