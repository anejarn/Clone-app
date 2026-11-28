import { AiError, type AiProvider, type CompletionResult } from "./types";
import { DEFAULT_MODEL } from "./models";

/** No provider configured (no DEEPSEEK_API_KEY, or AI_PROVIDER=off): every feature shows « IA non configurée ». */
export class DisabledAiProvider implements AiProvider {
  readonly name = "disabled";
  readonly configured = false;
  readonly defaultModel = DEFAULT_MODEL;
  async complete(): Promise<CompletionResult> {
    throw new AiError("NOT_CONFIGURED", "IA non configurée.");
  }
}
