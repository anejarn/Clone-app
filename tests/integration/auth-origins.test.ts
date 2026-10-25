import { describe, expect, it } from "vitest";
import { auth } from "@/lib/server/auth";

/**
 * The real Better Auth instance (lib/server/auth.ts) with the trusted origins of lib/auth-origins.ts: in development
 * and tests, a sign-in from 127.0.0.1 or a private LAN address reaches the password check (401 for a wrong password)
 * instead of being refused for its origin; another site is refused (403).
 */
const signIn = (origin: string) =>
  auth.handler(
    new Request("http://localhost:3000/api/auth/sign-in/email", {
      method: "POST",
      headers: { "content-type": "application/json", origin, cookie: "sigma-test=1" },
      body: JSON.stringify({ email: `personne-${Date.now()}@test.sigma.test`, password: "mauvais-mot-de-passe" }),
    }),
  );

describe("trusted origins of the sign-in", () => {
  it("accepts localhost, 127.0.0.1 and a LAN address in development, refuses another site", async () => {
    expect(process.env.NODE_ENV).not.toBe("production");
    for (const origin of ["http://localhost:3000", "http://127.0.0.1:3000", "http://192.168.1.20:3000"]) {
      const res = await signIn(origin);
      expect(res.status, `${origin}: ${await res.clone().text()}`).toBe(401);
    }
    for (const origin of ["https://evil.example", "http://10.1.2.3.evil.example"]) {
      const res = await signIn(origin);
      expect(res.status, `${origin}: ${await res.clone().text()}`).toBe(403);
    }
  });
});
