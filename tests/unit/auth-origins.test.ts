import { describe, expect, it } from "vitest";
import { configuredOrigins, isPrivateLanOrigin, trustedOriginsFor } from "@/lib/auth-origins";

/** The origins allowed to sign in (lib/auth-origins.ts): strict in production, localhost and LAN in development. */

describe("trusted origins", () => {
  it("production: only BETTER_AUTH_TRUSTED_ORIGINS (BETTER_AUTH_URL is trusted by Better Auth itself)", () => {
    expect(trustedOriginsFor({ NODE_ENV: "production" }, "http://127.0.0.1:3000")).toEqual([]);
    expect(trustedOriginsFor({ NODE_ENV: "production" }, "http://192.168.1.20:3000")).toEqual([]);
    expect(trustedOriginsFor({ NODE_ENV: "production", BETTER_AUTH_TRUSTED_ORIGINS: " https://sigma.ma, https://www.sigma.ma/ ,," })).toEqual(["https://sigma.ma", "https://www.sigma.ma"]);
  });

  it("development: localhost, 127.0.0.1 and [::1] on any port, and the private LAN address the request comes from", () => {
    const dev = trustedOriginsFor({ NODE_ENV: "development" });
    expect(dev).toEqual(expect.arrayContaining(["http://localhost:*", "http://127.0.0.1:*", "http://[::1]:*"]));
    expect(trustedOriginsFor({ NODE_ENV: "development" }, "http://192.168.1.20:3000")).toContain("http://192.168.1.20:3000");
    expect(trustedOriginsFor({ NODE_ENV: "test" }, "http://10.0.0.5:3000")).toContain("http://10.0.0.5:3000");
    expect(trustedOriginsFor({ NODE_ENV: "development" }, "https://evil.example")).not.toContain("https://evil.example");
    expect(trustedOriginsFor({ NODE_ENV: "development", BETTER_AUTH_TRUSTED_ORIGINS: "https://demo.sigma.ma" })).toContain("https://demo.sigma.ma");
  });

  it("a LAN address is a private IPv4 address exactly, never a name that looks like one", () => {
    for (const o of ["http://10.1.2.3:3000", "http://172.16.0.1:3000", "http://172.31.255.255", "http://192.168.0.10:3000", "https://192.168.1.2"]) expect(isPrivateLanOrigin(o), o).toBe(true);
    for (const o of ["http://10.example.com", "http://10.1.2.3.example.com", "http://172.32.0.1", "http://192.169.0.1", "http://8.8.8.8", "http://10.1.2.300", "ftp://10.1.2.3", "http://10.1.2.3:3000/path", "nope", null]) expect(isPrivateLanOrigin(o), String(o)).toBe(false);
  });

  it("reads the environment variable as a trimmed list", () => {
    expect(configuredOrigins(undefined)).toEqual([]);
    expect(configuredOrigins("https://a.test,https://b.test/")).toEqual(["https://a.test", "https://b.test"]);
  });
});
