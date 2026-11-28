import { describe, expect, it, vi } from "vitest";
import { createAiProvider } from "@/lib/ai";
import { DeepSeekProvider, type FetchLike } from "@/lib/ai/deepseek";
import { MockAiProvider } from "@/lib/ai/mock";
import { costMicroUsd } from "@/lib/ai/models";
import { parseJsonObject, parseListingText, parseTaskSuggestion, translationMessages } from "@/lib/ai/prompts";
import { AiError } from "@/lib/ai/types";

/** Lot 13: the provider layer (never the real API: fetch is a fake), the costs, the parsers. */

const ok = (content: string, usage = { prompt_tokens: 100, completion_tokens: 20, prompt_cache_hit_tokens: 40 }) => ({ ok: true, status: 200, headers: { get: () => null }, json: async () => ({ model: "deepseek-chat", choices: [{ message: { content } }], usage }) });
const status = (s: number, retryAfter: string | null = null) => ({ ok: false, status: s, headers: { get: (h: string) => (h === "retry-after" ? retryAfter : null) }, json: async () => ({}) });
const req = { kind: "MESSAGE_TRANSLATION" as const, messages: [{ role: "user" as const, content: "Hola" }] };

function provider(responses: (ReturnType<typeof ok> | ReturnType<typeof status> | Error | "hang")[], extra: Partial<ConstructorParameters<typeof DeepSeekProvider>[0]> = {}) {
  const calls: { url: string; init: Parameters<FetchLike>[1] }[] = [];
  const sleeps: number[] = [];
  const fetchImpl: FetchLike = async (url, init) => {
    calls.push({ url, init });
    const r = responses.shift();
    if (r === "hang") return new Promise((_, reject) => init.signal.addEventListener("abort", () => reject(new Error("aborted"))));
    if (r instanceof Error) throw r;
    if (!r) throw new Error("no more responses");
    return r;
  };
  const p = new DeepSeekProvider({ apiKey: "sk-test", fetchImpl, sleep: async (ms) => void sleeps.push(ms), backoffMs: 100, ...extra });
  return { p, calls, sleeps };
}

describe("DeepSeek provider (OpenAI-compatible API, fetch)", () => {
  it("posts the chat request and reads the answer and the usage", async () => {
    const { p, calls } = provider([ok("Bonjour")]);
    const r = await p.complete({ ...req, json: true, maxTokens: 50, temperature: 0.2 });
    expect(r).toEqual({ text: "Bonjour", model: "deepseek-chat", usage: { promptTokens: 100, cachedTokens: 40, completionTokens: 20 } });
    expect(calls[0].url).toBe("https://api.deepseek.com/chat/completions");
    expect(calls[0].init.headers.Authorization).toBe("Bearer sk-test");
    const body = JSON.parse(calls[0].init.body);
    expect(body).toMatchObject({ model: "deepseek-chat", messages: req.messages, max_tokens: 50, temperature: 0.2, response_format: { type: "json_object" }, stream: false });
    // What the request is for never leaves.
    expect(body.kind).toBeUndefined();
  });

  it("retries 429 and 5xx with exponential backoff, honouring Retry-After", async () => {
    const { p, calls, sleeps } = provider([status(503), status(429, "2"), ok("ok")]);
    expect((await p.complete(req)).text).toBe("ok");
    expect(calls).toHaveLength(3);
    expect(sleeps).toEqual([100, 2000]);
  });

  it("retries a network error, then gives up after maxRetries", async () => {
    const { p, calls } = provider([new Error("ECONNRESET"), new Error("ECONNRESET"), new Error("ECONNRESET")]);
    await expect(p.complete(req)).rejects.toMatchObject({ code: "NETWORK" });
    expect(calls).toHaveLength(3);
  });

  it.each([
    [401, "AUTH"],
    [402, "BALANCE"],
    [400, "BAD_REQUEST"],
  ])("doesn't retry %i", async (s, code) => {
    const { p, calls } = provider([status(s), ok("never")]);
    await expect(p.complete(req)).rejects.toMatchObject({ code });
    expect(calls).toHaveLength(1);
  });

  it("times out an attempt that hangs, and retries it", async () => {
    vi.useFakeTimers();
    try {
      const { p, calls } = provider(["hang", ok("late but ok")], { timeoutMs: 1000 });
      const pending = p.complete(req);
      await vi.advanceTimersByTimeAsync(1000);
      expect((await pending).text).toBe("late but ok");
      expect(calls).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("an empty answer is a bad output (not retried)", async () => {
    const { p } = provider([ok("  ")]);
    await expect(p.complete(req)).rejects.toMatchObject({ code: "BAD_OUTPUT" });
  });

  it("refuses a non-https base URL", () => {
    expect(() => new DeepSeekProvider({ apiKey: "x", baseUrl: "http://api.deepseek.com" })).toThrow(/https/);
  });
});

describe("the provider from the environment", () => {
  it("is off without a key, DeepSeek with one, the mock on request, off when asked", () => {
    expect(createAiProvider({}).configured).toBe(false);
    expect(createAiProvider({ DEEPSEEK_API_KEY: "  " }).name).toBe("disabled");
    const d = createAiProvider({ DEEPSEEK_API_KEY: "sk-x", DEEPSEEK_MODEL: "deepseek-reasoner" });
    expect([d.name, d.configured, d.defaultModel]).toEqual(["deepseek", true, "deepseek-reasoner"]);
    expect(createAiProvider({ DEEPSEEK_API_KEY: "sk-x" }).defaultModel).toBe("deepseek-chat");
    expect(createAiProvider({ AI_PROVIDER: "mock", NODE_ENV: "production" }).name).toBe("disabled");
    expect(createAiProvider({ AI_PROVIDER: "mock", NODE_ENV: "production", AI_ALLOW_MOCK: "1" }).name).toBe("mock");
    expect(createAiProvider({ AI_PROVIDER: "mock" }).name).toBe("mock");
    expect(createAiProvider({ AI_PROVIDER: "off", DEEPSEEK_API_KEY: "sk-x" }).configured).toBe(false);
  });

  it("the disabled provider never answers", async () => {
    await expect(createAiProvider({}).complete(req)).rejects.toBeInstanceOf(AiError);
  });
});

describe("costs", () => {
  it("prices cached and uncached input and the output, rounded up, in micro-dollars", () => {
    // 1M uncached = 0.28 $, 1M cached = 0.028 $, 1M output = 0.42 $.
    expect(costMicroUsd("deepseek-chat", { promptTokens: 1_000_000, cachedTokens: 0, completionTokens: 0 })).toBe(280_000);
    expect(costMicroUsd("deepseek-chat", { promptTokens: 1_000_000, cachedTokens: 1_000_000, completionTokens: 1_000_000 })).toBe(28_000 + 420_000);
    expect(costMicroUsd("deepseek-chat", { promptTokens: 100, cachedTokens: 40, completionTokens: 20 })).toBe(Math.ceil(60 * 0.28 + 40 * 0.028 + 20 * 0.42));
    expect(costMicroUsd("unknown", { promptTokens: 10, cachedTokens: 0, completionTokens: 0 })).toBe(3);
    expect(costMicroUsd("deepseek-chat", { promptTokens: 0, cachedTokens: 0, completionTokens: 0 })).toBe(0);
  });
});

describe("prompts and parsers", () => {
  it("reads a JSON object, even wrapped", () => {
    expect(parseJsonObject('```json\n{"a": 1}\n```')).toEqual({ a: 1 });
    expect(() => parseJsonObject("pas de JSON")).toThrow(AiError);
  });

  it("listing text: title and description, clipped", () => {
    expect(parseListingText(JSON.stringify({ title: "  Riad   lumineux ", description: "Texte" }))).toEqual({ title: "Riad lumineux", description: "Texte" });
    expect(parseListingText(JSON.stringify({ title: "x".repeat(300), description: "d" })).title).toHaveLength(120);
    expect(() => parseListingText(JSON.stringify({ title: "", description: "" }))).toThrow(AiError);
  });

  it("task suggestion: unknown category or priority fall back", () => {
    expect(parseTaskSuggestion(JSON.stringify({ problem: true, category: "AIR_CONDITIONING", priority: "HIGH", title: "Clim en panne", description: "Vérifier" }))).toEqual({
      problem: true,
      category: "AIR_CONDITIONING",
      priority: "HIGH",
      title: "Clim en panne",
      description: "Vérifier",
    });
    expect(parseTaskSuggestion(JSON.stringify({ problem: true, category: "ROOF", priority: "ASAP", title: "Toit" }))).toMatchObject({ category: "OTHER", priority: "NORMAL" });
    expect(parseTaskSuggestion(JSON.stringify({ problem: false }))).toMatchObject({ problem: false });
  });

  it("every prompt tells the model to keep the placeholders", () => {
    expect(translationMessages({ text: "x", to: "ja" })[0].content).toMatch(/\[NOM_1\][\s\S]*exactly/);
    expect(translationMessages({ text: "x", to: "ja" })[0].content).toContain("Japanese");
  });

  it("the mock answers by kind and keeps the requests", async () => {
    const m = new MockAiProvider();
    const r = await m.complete({ kind: "MESSAGE_TO_TASK", messages: [{ role: "user", content: "La climatisation ne marche pas" }] });
    expect(JSON.parse(r.text)).toMatchObject({ problem: true, category: "AIR_CONDITIONING" });
    expect(m.requests).toHaveLength(1);
    expect(r.usage.promptTokens).toBeGreaterThan(0);
  });
});
