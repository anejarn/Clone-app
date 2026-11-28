/**
 * The AI layer's contract (Lot 13): one interface for every provider (DeepSeek, a disabled one, a mock for tests), so
 * that the provider can change without touching the features. Pure types: no server import.
 */

export type AiKindKey = "LISTING_TEXT" | "MESSAGE_TRANSLATION" | "REVIEW_REPLY" | "DAILY_SUMMARY" | "MESSAGE_TO_TASK";

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface CompletionRequest {
  /** What the request is for: journaled, and read by the mock; never sent to the provider. */
  kind: AiKindKey;
  messages: ChatMessage[];
  /** Ask for a JSON object (the prompt must say « JSON »). */
  json?: boolean;
  maxTokens?: number;
  temperature?: number;
  /** The model; the provider's default otherwise. */
  model?: string;
}

export interface CompletionUsage {
  /** All the input tokens, cached ones included. */
  promptTokens: number;
  /** Of which read from the provider's cache (cheaper). */
  cachedTokens: number;
  completionTokens: number;
}

export interface CompletionResult {
  text: string;
  model: string;
  usage: CompletionUsage;
}

export interface AiProvider {
  /** "deepseek", "mock", "disabled": journaled with every request and shown to the team. */
  readonly name: string;
  /** False: nothing can be asked (no key). */
  readonly configured: boolean;
  readonly defaultModel: string;
  complete(req: CompletionRequest, opts?: { signal?: AbortSignal }): Promise<CompletionResult>;
}

export type AiErrorCode = "NOT_CONFIGURED" | "TIMEOUT" | "RATE_LIMITED" | "AUTH" | "BALANCE" | "BAD_REQUEST" | "PROVIDER" | "NETWORK" | "BAD_OUTPUT";

export class AiError extends Error {
  /** For a 429 / 5xx: how long the provider asked to wait (Retry-After). */
  retryAfterMs?: number;
  constructor(
    readonly code: AiErrorCode,
    message: string,
    readonly retryable = false,
  ) {
    super(message);
    this.name = "AiError";
  }
}
