import { revalidateTag } from "next/cache";
import { TAGS } from "@/lib/data/repo";
import { handle, readBodyBytes } from "@/lib/server/http";
import { processCallback } from "@/lib/server/payments/callback";
import { clientKey, RateLimiter } from "@/lib/server/rate-limit";
import { AppError } from "@/lib/server/errors";

/**
 * POST /api/payments/callback/<provider> (V2-1): the payment provider's server-to-server notification. No session and
 * no cookie: the adapter checks the origin (a browser posting from another site is refused) and the signature
 * (lib/payments/<provider>.ts) before anything; the amount and currency must be the expected payment's; the same event
 * twice is applied once (lib/server/payments/callback.ts). 64 KB at most; 300 callbacks per client address in 10
 * minutes. Answers what the provider expects (adapter's acknowledge). Never cached.
 */

const callbackLimiter = new RateLimiter(300, 10 * 60_000);

export const POST = handle(async (request: Request, ctx: RouteContext<"/api/payments/callback/[provider]">) => {
  const { provider } = await ctx.params;
  const client = clientKey(request.headers);
  if (client && !callbackLimiter.take(client)) throw new AppError(429, "RATE_LIMITED", "Trop de requêtes.");
  if (!/^[a-z0-9_-]{1,32}$/.test(provider)) throw new AppError(404, "NOT_FOUND", "Introuvable.");
  const raw = new TextDecoder().decode(await readBodyBytes(request, 64 * 1024));
  const r = await processCallback(provider, raw, request.headers, new URL(request.url).origin);
  if (r.outcome === "APPLIED") revalidateTag(TAGS.availability, "max");
  return new Response(r.body, { status: r.status, headers: { "Content-Type": r.contentType, "Cache-Control": "no-store" } });
});
