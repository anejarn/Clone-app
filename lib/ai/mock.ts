import { AiError, type AiProvider, type CompletionRequest, type CompletionResult } from "./types";

/**
 * A provider for the tests (and the e2e server, AI_PROVIDER=mock): answers locally, deterministically, by kind, and
 * keeps every request it received (`requests`) so that the tests can check what would have left the server. Never
 * calls anything. The answers start with « [Simulation] » so that nobody mistakes them for real ones.
 */

export type MockHandler = (req: CompletionRequest) => string | Promise<string>;

const tokens = (s: string) => Math.ceil(s.length / 4);
const user = (req: CompletionRequest) => req.messages.filter((m) => m.role === "user").map((m) => m.content).join("\n");

export const defaultMockHandler: MockHandler = (req) => {
  const u = user(req);
  switch (req.kind) {
    case "LISTING_TEXT": {
      const locale = u.match(/Target language: (\w+)/)?.[1] ?? "fr";
      const title = u.match(/Current title: (.*)/)?.[1]?.trim() ?? "Logement";
      return JSON.stringify({ title: `[Simulation ${locale}] ${title}`.slice(0, 120), description: `[Simulation ${locale}] Texte proposé pour « ${title} », à relire.` });
    }
    case "MESSAGE_TRANSLATION":
      return `[Simulation] ${u}`;
    case "REVIEW_REPLY":
      return "[Simulation] Merci pour votre avis : toute l'équipe en tient compte. À bientôt.";
    case "DAILY_SUMMARY": {
      let f: { arrivals?: unknown[]; departures?: unknown[]; tickets?: { open?: number } } = {};
      try {
        f = JSON.parse(u);
      } catch {
        // keep the empty facts
      }
      return `[Simulation] ${f.arrivals?.length ?? 0} arrivée(s), ${f.departures?.length ?? 0} départ(s), ${f.tickets?.open ?? 0} panne(s) à traiter.`;
    }
    case "MESSAGE_TO_TASK": {
      const l = u.toLowerCase();
      const [category, title] = /clim|air ?con|aire acondicionado/.test(l)
        ? ["AIR_CONDITIONING", "Climatisation en panne"]
        : /fuite|eau|leak|water|agua/.test(l)
          ? ["PLUMBING", "Problème d'eau"]
          : /électri|electric|lumière|light|luz/.test(l)
            ? ["ELECTRICITY", "Problème d'électricité"]
            : /serrure|lock|clé|key|cerradura/.test(l)
              ? ["LOCK", "Problème de serrure"]
              : /ne marche|marche pas|broken|panne|cassé|not working|no funciona/.test(l)
                ? ["APPLIANCE", "Équipement en panne"]
                : [null, ""];
      return JSON.stringify(category ? { problem: true, category, priority: "HIGH", title, description: `[Simulation] À vérifier sur place : ${u.slice(0, 200)}` } : { problem: false, category: "OTHER", priority: "NORMAL", title: "", description: "" });
    }
  }
};

export class MockAiProvider implements AiProvider {
  readonly name = "mock";
  readonly configured = true;
  readonly defaultModel = "deepseek-chat";
  readonly requests: CompletionRequest[] = [];
  /** Set to make the next calls fail (tests of the error path). */
  failWith: AiError | null = null;

  constructor(private readonly handler: MockHandler = defaultMockHandler) {}

  async complete(req: CompletionRequest): Promise<CompletionResult> {
    this.requests.push(structuredClone(req));
    if (this.failWith) throw this.failWith;
    const text = await this.handler(req);
    const prompt = req.messages.reduce((n, m) => n + tokens(m.content), 0);
    return { text, model: req.model || this.defaultModel, usage: { promptTokens: prompt, cachedTokens: 0, completionTokens: tokens(text) } };
  }

  /** Everything the provider received, as one string (to look for a leaked value). */
  sentText(): string {
    return this.requests.flatMap((r) => r.messages.map((m) => m.content)).join("\n");
  }
}
