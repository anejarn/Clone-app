import { DeepSeekProvider } from "./deepseek";
import { DisabledAiProvider } from "./disabled";
import { MockAiProvider } from "./mock";
import type { AiProvider } from "./types";

/**
 * The AI provider of the process (Lot 13), from the environment:
 * - DEEPSEEK_API_KEY set: DeepSeek (DEEPSEEK_MODEL, default deepseek-chat; DEEPSEEK_BASE_URL, default
 *   https://api.deepseek.com; AI_TIMEOUT_MS, default 30 000 per attempt);
 * - AI_PROVIDER=off: disabled even with a key; AI_PROVIDER=mock: the local simulation (tests, e2e — never real data),
 *   refused in production unless AI_ALLOW_MOCK=1 (only the e2e server sets it);
 * - nothing: disabled. Everything then shows « IA non configurée » and no request leaves the server.
 * The provider is only half of it: each organization turns each feature on in Paramètres → IA (off by default).
 */

export type { AiProvider, CompletionRequest, CompletionResult, ChatMessage, AiKindKey } from "./types";
export { AiError } from "./types";

export function createAiProvider(env: Record<string, string | undefined> = process.env): AiProvider {
  const choice = env.AI_PROVIDER?.trim().toLowerCase();
  if (choice === "off") return new DisabledAiProvider();
  if (choice === "mock") {
    if (env.NODE_ENV === "production" && env.AI_ALLOW_MOCK !== "1") return new DisabledAiProvider();
    return new MockAiProvider();
  }
  const apiKey = env.DEEPSEEK_API_KEY?.trim();
  if (!apiKey) return new DisabledAiProvider();
  const timeout = Number(env.AI_TIMEOUT_MS);
  return new DeepSeekProvider({ apiKey, baseUrl: env.DEEPSEEK_BASE_URL, model: env.DEEPSEEK_MODEL, timeoutMs: Number.isFinite(timeout) && timeout >= 1000 ? timeout : undefined });
}

let current: AiProvider | undefined;

export function aiProvider(): AiProvider {
  current ??= createAiProvider();
  return current;
}

/** Tests replace the provider (MockAiProvider); undefined goes back to the environment's. */
export function setAiProvider(p: AiProvider | undefined) {
  current = p;
}
