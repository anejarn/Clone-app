/**
 * The models the settings offer, and their price (US dollars per million tokens, DeepSeek's public price list,
 * November 2026 — TO CHECK on api-docs.deepseek.com before going live: the provider changes them). Used to record the
 * real cost of every request per organization (ai_usage.costMicroUsd). An unknown model is costed as deepseek-chat.
 */

export interface ModelPrice {
  label: string;
  /** Input tokens not in the provider's cache. */
  inputPerMTokUsd: number;
  /** Input tokens read from the cache. */
  cachedInputPerMTokUsd: number;
  outputPerMTokUsd: number;
}

export const DEFAULT_MODEL = "deepseek-chat";

export const AI_MODELS: Record<string, ModelPrice> = {
  "deepseek-chat": { label: "DeepSeek Chat (rapide, par défaut)", inputPerMTokUsd: 0.28, cachedInputPerMTokUsd: 0.028, outputPerMTokUsd: 0.42 },
  "deepseek-reasoner": { label: "DeepSeek Reasoner (raisonnement, plus lent)", inputPerMTokUsd: 0.28, cachedInputPerMTokUsd: 0.028, outputPerMTokUsd: 0.42 },
};

export function isKnownModel(m: unknown): m is string {
  return typeof m === "string" && Object.hasOwn(AI_MODELS, m);
}

/**
 * Cost in millionths of a dollar (a price per million tokens is a price in micro-dollars per token), rounded up so
 * that the total is never under the provider's invoice.
 */
export function costMicroUsd(model: string, usage: { promptTokens: number; cachedTokens: number; completionTokens: number }): number {
  const p = AI_MODELS[model] ?? AI_MODELS[DEFAULT_MODEL];
  const cached = Math.min(Math.max(0, usage.cachedTokens), Math.max(0, usage.promptTokens));
  const uncached = Math.max(0, usage.promptTokens) - cached;
  return Math.ceil(uncached * p.inputPerMTokUsd + cached * p.cachedInputPerMTokUsd + Math.max(0, usage.completionTokens) * p.outputPerMTokUsd);
}

/** 1234567 micro-dollars → « 1,2346 $ ». */
export function formatUsd(micro: number): string {
  return `${(micro / 1_000_000).toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 4 })} $`;
}
