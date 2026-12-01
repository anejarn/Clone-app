import { dirhamsToCentimes, percentToBps } from "../money";
import { DEFAULT_TIERS, normalizeTiers, parseTiers, POLICIES, type PolicyKey, type Tier } from "./cancellation";

/**
 * An organization's online-payment parameters (V2-1, payment_settings; this default without a row), pure. Nothing
 * Sigma-specific is hard-coded: every value is the organization's own, the defaults are PLACEHOLDERS « à valider ».
 */

export type ModeKey = "NONE" | "DEPOSIT" | "FULL";
export const MODES: readonly ModeKey[] = ["NONE", "DEPOSIT", "FULL"];
export const DISPLAY_CURRENCIES = ["EUR", "GBP", "USD"] as const;
export type DisplayCurrency = (typeof DISPLAY_CURRENCIES)[number];

export interface PaymentSettingsValues {
  enabled: boolean;
  bookingMode: ModeKey;
  depositBps: number;
  balanceDueDays: number;
  requireForConfirmation: boolean;
  servicesEnabled: boolean;
  residentEnabled: boolean;
  feeBps: number;
  feeFixedCents: number;
  displayCurrencies: DisplayCurrency[];
  cancellationDefault: PolicyKey;
  cancellationTiers: Record<PolicyKey, Tier[]>;
  checkoutMinutes: number;
  balanceReminderDays: number;
  receiptPrefix: string;
}

export const DEFAULT_PAYMENT_SETTINGS: PaymentSettingsValues = {
  enabled: false,
  bookingMode: "DEPOSIT",
  depositBps: 3000,
  balanceDueDays: 14,
  requireForConfirmation: true,
  servicesEnabled: true,
  residentEnabled: true,
  feeBps: 0,
  feeFixedCents: 0,
  displayCurrencies: ["EUR"],
  cancellationDefault: "MODERATE",
  cancellationTiers: DEFAULT_TIERS,
  checkoutMinutes: 30,
  balanceReminderDays: 3,
  receiptPrefix: "RC-",
};

/** The bounds of payment_settings_check. */
export const BOUNDS = {
  depositBps: [100, 10_000],
  balanceDueDays: [0, 90],
  feeBps: [0, 2000],
  feeFixedCents: [0, 100_000],
  checkoutMinutes: [5, 1440],
  balanceReminderDays: [0, 30],
} as const;

/** A stored row (or none) as values; unknown currencies and invalid tiers fall back to their defaults. */
export function settingsOf(row: Partial<Omit<PaymentSettingsValues, "cancellationTiers" | "displayCurrencies">> & { cancellationTiers?: unknown; displayCurrencies?: string[] } | null | undefined): PaymentSettingsValues {
  if (!row) return DEFAULT_PAYMENT_SETTINGS;
  return {
    ...DEFAULT_PAYMENT_SETTINGS,
    ...Object.fromEntries(Object.entries(row).filter(([, v]) => v !== undefined && v !== null)),
    displayCurrencies: (row.displayCurrencies ?? DEFAULT_PAYMENT_SETTINGS.displayCurrencies).filter((c): c is DisplayCurrency => (DISPLAY_CURRENCIES as readonly string[]).includes(c)),
    cancellationTiers: parseTiers(row.cancellationTiers),
  } as PaymentSettingsValues;
}

/** The home's mode: its own, else the organization's. */
export function effectiveMode(settings: Pick<PaymentSettingsValues, "bookingMode">, listingMode: ModeKey | null | undefined): ModeKey {
  return listingMode ?? settings.bookingMode;
}

export function effectivePolicy(settings: Pick<PaymentSettingsValues, "cancellationDefault">, listingPolicy: PolicyKey | null | undefined): PolicyKey {
  return listingPolicy ?? settings.cancellationDefault;
}

export type SettingsField = keyof PaymentSettingsValues | `tiers.${PolicyKey}`;

/**
 * The form of Paiements → Paramètres. Amounts in dirhams, rates in percent; tiers typed « 5:100, 1:50 » (days before
 * arrival : refund %). Returns the values or the fields in error.
 */
export function parseSettingsForm(get: (k: string) => string, getAll: (k: string) => string[]): { ok: true; values: PaymentSettingsValues } | { ok: false; fields: SettingsField[] } {
  const bad: SettingsField[] = [];
  const int = (k: keyof typeof BOUNDS, raw: string | null, parse: (s: string) => number | null = (s) => (/^\d{1,6}$/.test(s.trim()) ? Number(s.trim()) : null)) => {
    const v = raw === null ? null : parse(raw);
    if (v === null || v < BOUNDS[k][0] || v > BOUNDS[k][1]) {
      bad.push(k);
      return DEFAULT_PAYMENT_SETTINGS[k];
    }
    return v;
  };
  const mode = get("bookingMode") as ModeKey;
  if (!MODES.includes(mode)) bad.push("bookingMode");
  const policy = get("cancellationDefault") as PolicyKey;
  if (!POLICIES.includes(policy)) bad.push("cancellationDefault");
  const tiers = {} as Record<PolicyKey, Tier[]>;
  for (const p of POLICIES) {
    const t = parseTierText(get(`tiers.${p}`));
    if (!t) bad.push(`tiers.${p}`);
    tiers[p] = t ?? DEFAULT_TIERS[p];
  }
  const prefix = get("receiptPrefix").trim().toUpperCase();
  if (!/^[A-Z0-9-]{0,12}$/.test(prefix)) bad.push("receiptPrefix");
  const values: PaymentSettingsValues = {
    enabled: get("enabled") === "on",
    bookingMode: MODES.includes(mode) ? mode : DEFAULT_PAYMENT_SETTINGS.bookingMode,
    depositBps: int("depositBps", get("depositPercent"), percentToBps),
    balanceDueDays: int("balanceDueDays", get("balanceDueDays")),
    requireForConfirmation: get("requireForConfirmation") === "on",
    servicesEnabled: get("servicesEnabled") === "on",
    residentEnabled: get("residentEnabled") === "on",
    feeBps: int("feeBps", get("feePercent"), percentToBps),
    feeFixedCents: int("feeFixedCents", get("feeFixed") || "0", dirhamsToCentimes),
    displayCurrencies: getAll("displayCurrencies").filter((c): c is DisplayCurrency => (DISPLAY_CURRENCIES as readonly string[]).includes(c)),
    cancellationDefault: POLICIES.includes(policy) ? policy : DEFAULT_PAYMENT_SETTINGS.cancellationDefault,
    cancellationTiers: tiers,
    checkoutMinutes: int("checkoutMinutes", get("checkoutMinutes")),
    balanceReminderDays: int("balanceReminderDays", get("balanceReminderDays")),
    receiptPrefix: prefix,
  };
  return bad.length ? { ok: false, fields: bad } : { ok: true, values };
}

/** « 5:100, 1:50 » → [{ days: 5, refundBps: 10000 }, { days: 1, refundBps: 5000 }]; « » → [] (no refund); null if invalid. */
export function parseTierText(text: string): Tier[] | null {
  // A comma separates tiers when a « days: » follows it; otherwise it is a decimal comma (« 3:33,33 »).
  const parts = text.split(/[;\n]|,(?=\s*\d+\s*:)/).map((s) => s.trim()).filter(Boolean);
  const raw: Tier[] = [];
  for (const p of parts) {
    const m = /^(\d{1,3})\s*:\s*(\d{1,3}(?:[.,]\d{1,2})?)\s*%?$/.exec(p);
    if (!m) return null;
    const bps = percentToBps(m[2]);
    if (bps === null) return null;
    raw.push({ days: Number(m[1]), refundBps: bps });
  }
  return normalizeTiers(raw);
}

/** The inverse of parseTierText, for the form (« 5:100, 1:50 »). */
export function tierText(tiers: readonly Tier[]): string {
  return tiers.map((t) => `${t.days}:${t.refundBps % 100 === 0 ? t.refundBps / 100 : (t.refundBps / 100).toFixed(2).replace(".", ",")}`).join(", ");
}
