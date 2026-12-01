import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { PaymentError, type CallbackAck, type CallbackRequest, type CreatedPayment, type CreatePaymentInput, type PaymentProvider, type ProviderEvent, type ProviderPaymentStatus, type RefundResult } from "./types";

/**
 * The simulated provider (PAYMENTS_PROVIDER=simulated): a local « hosted payment page » served by Sigma itself
 * (/paiement/simulation) where the tester chooses success, failure or cancel — no bank, no card, nothing leaves the
 * server. It behaves like a real gateway on purpose:
 * - createPayment returns the page's URL, its parameters (reference, amount, return URL, expiry) signed so that they
 *   can't be changed in the browser (the page refuses a tampered URL);
 * - the outcome comes back as a server-to-server callback (POST /api/payments/callback/simulated) whose body is signed
 *   with HMAC-SHA256 (header `x-simulated-signature: t=<unix seconds>,v1=<hex>`), a timestamp at most 5 minutes old,
 *   and an event id (the same event twice is applied once);
 * - refunds succeed at once.
 * The secret is per environment: PAYMENTS_SIMULATED_SECRET, else derived from BETTER_AUTH_SECRET. Refused in production
 * unless PAYMENTS_ALLOW_SIMULATED=1 (lib/payments/index.ts), like AI_ALLOW_MOCK. Never use it with real guests.
 */

export const SIMULATED_SIGNATURE_HEADER = "x-simulated-signature";
/** How old a signed callback may be (anti-replay outside the idempotency of event ids). */
export const SIMULATED_TOLERANCE_SECONDS = 300;
export const SIMULATED_METHOD_LABEL = "Carte bancaire (simulation)";
const REF_RE = /^sim_[A-Za-z0-9_-]{16,64}$/;

export interface SimulatedPageParams {
  ref: string;
  amount: string;
  currency: string;
  desc: string;
  /** A path on Sigma's site (/paiement/retour/…): never another site. */
  return: string;
  /** Unix seconds after which the page refuses to pay. */
  exp: string;
  sig: string;
}

const PAGE_FIELDS = ["ref", "amount", "currency", "desc", "return", "exp"] as const;

function hmac(key: Buffer, data: string): string {
  return createHmac("sha256", key).update(data).digest("hex");
}

function safeEqualHex(a: string, b: string): boolean {
  if (!/^[0-9a-f]{64}$/.test(a) || !/^[0-9a-f]{64}$/.test(b)) return false;
  return timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"));
}

const random = (bytes = 18) => randomBytes(bytes).toString("base64url");

export class SimulatedPaymentProvider implements PaymentProvider {
  readonly name = "simulated";
  readonly configured = true;
  readonly notice = "Paiement SIMULÉ : aucune banque, aucune carte. Pour les tests et les démonstrations seulement.";
  private readonly pageKey: Buffer;
  private readonly callbackKey: Buffer;

  constructor(
    secret: string,
    private readonly opts: { refundOutcome?: "SUCCEEDED" | "PENDING" | "FAILED"; checkoutSeconds?: number } = {},
  ) {
    if (!secret || secret.length < 16) throw new PaymentError("NOT_CONFIGURED", "Secret du paiement simulé trop court.");
    const base = Buffer.from(secret, "utf8");
    this.pageKey = createHmac("sha256", base).update("sigma.payments.simulated.page").digest();
    this.callbackKey = createHmac("sha256", base).update("sigma.payments.simulated.callback").digest();
  }

  async createPayment(input: CreatePaymentInput): Promise<CreatedPayment> {
    const ref = `sim_${random()}`;
    const returnPath = new URL(input.returnUrl, input.baseUrl);
    const params = this.signPage({
      ref,
      amount: String(input.amountCents),
      currency: input.currency,
      desc: input.description.slice(0, 160),
      return: `${returnPath.pathname}${returnPath.search}`,
      exp: String(Math.floor(Date.now() / 1000) + (this.opts.checkoutSeconds ?? 3600)),
    });
    const url = new URL("/paiement/simulation", input.baseUrl);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    return { providerRef: ref, redirectUrl: url.toString() };
  }

  /** The page's parameters with their signature. */
  signPage(p: Omit<SimulatedPageParams, "sig">): SimulatedPageParams {
    return { ...p, sig: hmac(this.pageKey, PAGE_FIELDS.map((k) => `${k}=${p[k]}`).join("\n")) };
  }

  /** The page's parameters if untouched and not expired, else null. */
  verifyPage(raw: Partial<Record<keyof SimulatedPageParams, unknown>>, now = new Date()): (SimulatedPageParams & { amountCents: number }) | null {
    const p = {} as SimulatedPageParams;
    for (const k of [...PAGE_FIELDS, "sig"] as const) {
      const v = raw[k];
      if (typeof v !== "string" || v.length > 400) return null;
      p[k] = v;
    }
    if (!REF_RE.test(p.ref) || !/^\d{1,9}$/.test(p.amount) || !/^\d{1,12}$/.test(p.exp)) return null;
    // Only Sigma's own return page: never an open redirect.
    if (!/^\/paiement\/retour\/[A-Za-z0-9_-]{1,64}(\?[A-Za-z0-9_=&.-]{0,200})?$/.test(p.return)) return null;
    if (!safeEqualHex(p.sig, this.signPage(p).sig)) return null;
    if (Number(p.exp) * 1000 < now.getTime()) return null;
    return { ...p, amountCents: Number(p.amount) };
  }

  /** The callback the simulated bank sends for the tester's choice: its body and headers, signed. */
  callbackFor(page: { ref: string; amountCents: number; currency: string }, outcome: ProviderPaymentStatus, now = new Date()): { body: string; headers: Headers } {
    const body = JSON.stringify({
      id: `evt_sim_${random(12)}`,
      ref: page.ref,
      status: outcome,
      amount: page.amountCents,
      currency: page.currency,
      method: outcome === "SUCCEEDED" ? SIMULATED_METHOD_LABEL : undefined,
      reason: outcome === "FAILED" ? "Paiement refusé (simulation)" : outcome === "CANCELLED" ? "Abandon du payeur (simulation)" : undefined,
    });
    return { body, headers: new Headers({ "content-type": "application/json", [SIMULATED_SIGNATURE_HEADER]: this.signCallback(body, now) }) };
  }

  signCallback(rawBody: string, now = new Date()): string {
    const t = Math.floor(now.getTime() / 1000);
    return `t=${t},v1=${hmac(this.callbackKey, `${t}.${rawBody}`)}`;
  }

  verifyCallback({ rawBody, headers, selfOrigin, now = new Date() }: CallbackRequest): ProviderEvent {
    // A browser posting from another site carries its Origin: refused (the simulated bank is Sigma itself).
    const origin = headers.get("origin");
    if (origin && origin !== selfOrigin) throw new PaymentError("BAD_ORIGIN", "Origine non autorisée.");
    const sig = headers.get(SIMULATED_SIGNATURE_HEADER) ?? "";
    const m = /^t=(\d{1,12}),v1=([0-9a-f]{64})$/.exec(sig);
    if (!m) throw new PaymentError("BAD_SIGNATURE", "Signature absente ou illisible.");
    const t = Number(m[1]);
    if (Math.abs(now.getTime() / 1000 - t) > SIMULATED_TOLERANCE_SECONDS) throw new PaymentError("BAD_SIGNATURE", "Signature expirée.");
    if (!safeEqualHex(m[2], hmac(this.callbackKey, `${t}.${rawBody}`))) throw new PaymentError("BAD_SIGNATURE", "Signature invalide.");
    let b: Record<string, unknown>;
    try {
      b = JSON.parse(rawBody);
    } catch {
      throw new PaymentError("BAD_REQUEST", "Corps illisible.");
    }
    const status = b.status;
    if (typeof b.id !== "string" || !/^[A-Za-z0-9_-]{1,100}$/.test(b.id) || typeof b.ref !== "string" || !REF_RE.test(b.ref)) throw new PaymentError("BAD_REQUEST", "Événement incomplet.");
    if (status !== "SUCCEEDED" && status !== "FAILED" && status !== "CANCELLED") throw new PaymentError("BAD_REQUEST", "Statut inconnu.");
    if (!Number.isSafeInteger(b.amount) || typeof b.currency !== "string") throw new PaymentError("BAD_REQUEST", "Montant illisible.");
    return {
      eventId: b.id,
      providerRef: b.ref,
      status,
      amountCents: b.amount as number,
      currency: b.currency,
      ...(typeof b.method === "string" && { methodLabel: b.method.slice(0, 80) }),
      ...(typeof b.reason === "string" && { failureReason: b.reason.slice(0, 500) }),
    };
  }

  acknowledge(ok: boolean): CallbackAck {
    return { status: ok ? 200 : 400, body: JSON.stringify({ ok }), contentType: "application/json" };
  }

  async refund(): Promise<RefundResult> {
    const status = this.opts.refundOutcome ?? "SUCCEEDED";
    return status === "FAILED" ? { status, failureReason: "Remboursement refusé (simulation)" } : { status, providerRef: `simr_${random(12)}` };
  }

  /** The simulated bank keeps no state: the callback is the only source of truth. */
  async fetchStatus(): Promise<ProviderEvent | null> {
    return null;
  }
}
