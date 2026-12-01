/**
 * The online payment layer's contract (V2-1): one interface for every provider — `disabled` (the default: no online
 * payment, the manual flow of V1 unchanged), `simulated` (a local hosted page for tests and demos), and later the CMI
 * gateway of Sigma's bank and an international payment link (stubs: lib/payments/cmi.ts, international.ts). The
 * features (lib/server/payments/) never know which one runs. Pure types: no server import.
 *
 * What a provider never gives Sigma, and Sigma never stores: a card number, an expiry, a CVV. Only its own reference of
 * the payment, the status, the amount and currency, and a method label (« Carte bancaire », « Visa »…).
 */

/** Amounts: integer centimes. V2-1 charges in MAD only (other currencies are indicative, lib/i18n/currency.ts). */
export type PaymentCurrency = "MAD";

export interface CreatePaymentInput {
  /** Sigma's payment id: the merchant's order reference sent to the provider. */
  paymentId: string;
  amountCents: number;
  currency: PaymentCurrency;
  /** One line for the provider's page and statement (« Séjour du 12/01/2027 au 15/01/2027 »). No personal data. */
  description: string;
  /** The payer's language (provider pages that support it). */
  locale: string;
  payer: { email?: string | null; name?: string | null };
  /** Absolute URL the provider sends the payer's browser back to at the end (success, failure or cancel). */
  returnUrl: string;
  /** Absolute URL of Sigma's server-to-server callback for this provider (/api/payments/callback/<provider>). */
  callbackUrl: string;
  /** Sigma's own origin (https://…), for providers whose page is served by Sigma (simulated). */
  baseUrl: string;
}

export interface CreatedPayment {
  /** The provider's reference of the payment (unique for the provider): the key of its callbacks. */
  providerRef: string;
  /** Where to send the payer's browser: the provider's hosted page (or Sigma's launch page for a form POST). */
  redirectUrl: string;
}

export type ProviderPaymentStatus = "SUCCEEDED" | "FAILED" | "CANCELLED";

/** A provider's callback (or status), once its signature is verified. */
export interface ProviderEvent {
  /** Unique per provider: the same event received twice is applied once (payment_events). */
  eventId: string;
  providerRef: string;
  status: ProviderPaymentStatus;
  /** What the provider says was charged: checked against the expected payment before anything is applied. */
  amountCents: number;
  currency: string;
  methodLabel?: string;
  failureReason?: string;
}

export interface RefundInput {
  providerRef: string;
  /** Sigma's refund id (idempotency key for providers that take one). */
  refundId: string;
  amountCents: number;
  currency: PaymentCurrency;
}

export interface RefundResult {
  status: "SUCCEEDED" | "PENDING" | "FAILED";
  providerRef?: string;
  failureReason?: string;
}

export interface CallbackRequest {
  rawBody: string;
  headers: Headers;
  /** Sigma's own origin, for the adapter's origin check. */
  selfOrigin: string;
  now?: Date;
}

/** What to answer the provider (a gateway may expect a given text, e.g. CMI's « ACTION=POSTAUTH »). */
export interface CallbackAck {
  status: number;
  body: string;
  contentType: string;
}

export interface PaymentProvider {
  /** "disabled", "simulated", "cmi"…: kept on every payment (payments.provider) and shown to the team. */
  readonly name: string;
  /** False: nothing can be paid online (the sites show the manual flow). */
  readonly configured: boolean;
  /** Why it isn't configured (shown to the associés in Paiements → Paramètres). */
  readonly notice?: string;
  createPayment(input: CreatePaymentInput): Promise<CreatedPayment>;
  /**
   * Checks a callback's origin (CSRF: a browser posting from another site is refused) and signature, then parses it.
   * Throws PaymentError("BAD_ORIGIN" | "BAD_SIGNATURE" | "BAD_REQUEST") — nothing is applied then.
   */
  verifyCallback(req: CallbackRequest): ProviderEvent;
  acknowledge(ok: boolean): CallbackAck;
  refund(input: RefundInput): Promise<RefundResult>;
  /** The payment's status at the provider (return page, reconciliation); null when the provider can't tell. */
  fetchStatus(providerRef: string): Promise<ProviderEvent | null>;
}

export type PaymentErrorCode = "NOT_CONFIGURED" | "BAD_ORIGIN" | "BAD_SIGNATURE" | "BAD_REQUEST" | "PROVIDER" | "NOT_IMPLEMENTED";

export class PaymentError extends Error {
  constructor(
    readonly code: PaymentErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "PaymentError";
  }
}
