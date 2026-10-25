/**
 * The origins Better Auth accepts sign-in and other auth requests from (lib/server/auth.ts `trustedOrigins`), pure.
 * BETTER_AUTH_URL's own origin is always trusted by Better Auth.
 * - Every environment: BETTER_AUTH_TRUSTED_ORIGINS, comma-separated origins (e.g. "https://sigma.ma,https://www.sigma.ma";
 *   Better Auth's patterns like "https://*.sigma.ma" work too). Production trusts nothing else: keep it strict.
 * - Development only (NODE_ENV not "production"): the same machine under its other names (localhost, 127.0.0.1, [::1],
 *   any port) and a private LAN address (10.x, 172.16–31.x, 192.168.x, any port), so the app opened from a phone on
 *   the same Wi-Fi signs in. A LAN origin is accepted only when the request comes from it (exact IPv4 address check,
 *   not a pattern: « 10.* » would also match a public name like 10.example.com).
 */

export const DEV_LOOPBACK_ORIGINS = ["http://localhost:*", "http://127.0.0.1:*", "http://[::1]:*", "http://localhost", "http://127.0.0.1", "http://[::1]"] as const;

/** An http(s) origin whose host is a private IPv4 address (RFC 1918), else false. */
export function isPrivateLanOrigin(origin: string | null | undefined): boolean {
  if (!origin) return false;
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    return false;
  }
  if ((url.protocol !== "http:" && url.protocol !== "https:") || url.origin !== origin) return false;
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(url.hostname);
  if (!m) return false;
  const [a, b, c, d] = m.slice(1).map(Number);
  if ([a, b, c, d].some((n) => n > 255)) return false;
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

/** BETTER_AUTH_TRUSTED_ORIGINS, trimmed. */
export function configuredOrigins(value: string | undefined): string[] {
  return (value ?? "")
    .split(",")
    .map((s) => s.trim().replace(/\/+$/, ""))
    .filter(Boolean);
}

/** The trusted origins for a request coming from `origin` (its Origin header), in this environment. */
export function trustedOriginsFor(env: Record<string, string | undefined>, origin?: string | null): string[] {
  const list = configuredOrigins(env.BETTER_AUTH_TRUSTED_ORIGINS);
  if (env.NODE_ENV === "production") return list;
  list.push(...DEV_LOOPBACK_ORIGINS);
  if (origin && isPrivateLanOrigin(origin)) list.push(origin);
  return list;
}
