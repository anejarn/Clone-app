import { AiError, type AiProvider, type CompletionRequest, type CompletionResult } from "./types";
import { DEFAULT_MODEL } from "./models";

/**
 * DeepSeek over its OpenAI-compatible HTTPS API (POST {baseUrl}/chat/completions, Authorization: Bearer
 * DEEPSEEK_API_KEY), with fetch: no SDK. Every attempt has a timeout; a timeout, a network error, 429 and 5xx are
 * retried with exponential backoff (Retry-After honoured, capped); 400, 401/403 and 402 (balance) are not.
 * DeepSeek processes the data in China (a country without adequate protection under loi 09-08): the callers only send
 * redacted texts (lib/ai/redact.ts) and the minimum each feature needs — docs/CNDP.md.
 */

export const DEEPSEEK_BASE_URL = "https://api.deepseek.com";

export type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal: AbortSignal }) => Promise<{
  ok: boolean;
  status: number;
  headers?: { get(name: string): string | null };
  json(): Promise<unknown>;
}>;

export interface DeepSeekConfig {
  apiKey: string;
  baseUrl?: string;
  model?: string;
  /** Per attempt. */
  timeoutMs?: number;
  maxRetries?: number;
  /** First backoff; doubled at each retry. */
  backoffMs?: number;
  fetchImpl?: FetchLike;
  sleep?: (ms: number) => Promise<void>;
}

interface ChatResponse {
  model?: string;
  choices?: { message?: { content?: string | null }; finish_reason?: string }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number; prompt_cache_hit_tokens?: number };
}

const MAX_BACKOFF_MS = 10_000;

export class DeepSeekProvider implements AiProvider {
  readonly name = "deepseek";
  readonly configured = true;
  readonly defaultModel: string;
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly maxRetries: number;
  private readonly backoffMs: number;
  private readonly fetchImpl: FetchLike;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(private readonly config: DeepSeekConfig) {
    this.defaultModel = config.model?.trim() || DEFAULT_MODEL;
    const base = (config.baseUrl?.trim() || DEEPSEEK_BASE_URL).replace(/\/+$/, "");
    if (!/^https:\/\//.test(base)) throw new Error("DEEPSEEK_BASE_URL must be an https:// URL.");
    this.baseUrl = base;
    this.timeoutMs = config.timeoutMs ?? 30_000;
    this.maxRetries = config.maxRetries ?? 2;
    this.backoffMs = config.backoffMs ?? 800;
    this.fetchImpl = config.fetchImpl ?? (fetch as unknown as FetchLike);
    this.sleep = config.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  }

  async complete(req: CompletionRequest, opts: { signal?: AbortSignal } = {}): Promise<CompletionResult> {
    const model = req.model?.trim() || this.defaultModel;
    // `kind` stays here: the provider never sees what the request is for.
    const body = JSON.stringify({
      model,
      messages: req.messages,
      stream: false,
      ...(req.maxTokens && { max_tokens: req.maxTokens }),
      ...(req.temperature !== undefined && { temperature: req.temperature }),
      ...(req.json && { response_format: { type: "json_object" } }),
    });
    let last: AiError | null = null;
    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      if (attempt > 0) await this.sleep(Math.min(MAX_BACKOFF_MS, last?.retryAfterMs ?? this.backoffMs * 2 ** (attempt - 1)));
      if (opts.signal?.aborted) throw new AiError("TIMEOUT", "Requête annulée.");
      try {
        return await this.attempt(model, body, opts.signal);
      } catch (e) {
        last = e instanceof AiError ? e : new AiError("NETWORK", "Réseau injoignable.", true);
        if (!last.retryable) throw last;
      }
    }
    throw last ?? new AiError("PROVIDER", "Échec du fournisseur d'IA.");
  }

  private async attempt(model: string, body: string, outer?: AbortSignal): Promise<CompletionResult> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    const onAbort = () => controller.abort();
    outer?.addEventListener("abort", onAbort);
    try {
      let res;
      try {
        res = await this.fetchImpl(`${this.baseUrl}/chat/completions`, {
          method: "POST",
          headers: { Authorization: `Bearer ${this.config.apiKey}`, "Content-Type": "application/json", Accept: "application/json" },
          body,
          signal: controller.signal,
        });
      } catch {
        if (controller.signal.aborted) throw new AiError("TIMEOUT", "Le fournisseur d'IA n'a pas répondu à temps.", true);
        throw new AiError("NETWORK", "Fournisseur d'IA injoignable.", true);
      }
      if (!res.ok) throw statusError(res.status, res.headers?.get("retry-after") ?? null);
      let data: ChatResponse;
      try {
        data = (await res.json()) as ChatResponse;
      } catch {
        throw new AiError("PROVIDER", "Réponse illisible du fournisseur d'IA.", true);
      }
      const text = data.choices?.[0]?.message?.content;
      if (typeof text !== "string" || !text.trim()) throw new AiError("BAD_OUTPUT", "Réponse vide du fournisseur d'IA.");
      const u = data.usage ?? {};
      return {
        text,
        model: data.model || model,
        usage: { promptTokens: u.prompt_tokens ?? 0, cachedTokens: u.prompt_cache_hit_tokens ?? 0, completionTokens: u.completion_tokens ?? 0 },
      };
    } finally {
      clearTimeout(timer);
      outer?.removeEventListener("abort", onAbort);
    }
  }
}

function statusError(status: number, retryAfter: string | null): AiError {
  if (status === 401 || status === 403) return new AiError("AUTH", "Clé du fournisseur d'IA refusée (DEEPSEEK_API_KEY).");
  if (status === 402) return new AiError("BALANCE", "Solde du compte du fournisseur d'IA épuisé.");
  if (status === 400 || status === 422) return new AiError("BAD_REQUEST", "Requête refusée par le fournisseur d'IA.");
  if (status === 429 || status >= 500) {
    const e = new AiError(status === 429 ? "RATE_LIMITED" : "PROVIDER", status === 429 ? "Fournisseur d'IA saturé." : `Erreur du fournisseur d'IA (${status}).`, true);
    const s = retryAfter ? Number(retryAfter) : NaN;
    if (Number.isFinite(s) && s >= 0) e.retryAfterMs = s * 1000;
    return e;
  }
  return new AiError("PROVIDER", `Erreur du fournisseur d'IA (${status}).`);
}
