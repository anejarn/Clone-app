import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * The back-office's language, through the real server action: stored on the member's own account only, read back by
 * checkAccess, refused without a session or double authentification, unknown languages ignored, only back-office
 * paths as the return address; a member of another organization keeps theirs.
 */
const ctx = vi.hoisted(() => ({ headers: new Headers() }));
vi.mock("next/headers", () => ({
  headers: async () => ctx.headers,
  cookies: async () => ({ get: () => undefined, getAll: () => [], has: () => false, set: () => {}, delete: () => {} }),
}));

const { setInterfaceLocaleAction } = await import("@/app/admin/langue/actions");
const { checkAccess } = await import("@/lib/server/authz");
const { STAFF_ROLES } = await import("@/lib/admin/sections");
const { db } = await import("@/lib/server/db");
const { sigmaOrgId } = await import("./helpers");
const { signedInMember } = await import("./staff");

const TOKEN = `L${Date.now()}`;
let otherOrg: string;

function form(values: Record<string, string>) {
  const f = new FormData();
  for (const [k, v] of Object.entries(values)) f.append(k, v);
  return f;
}
/** The action ends with a redirect (an error whose digest holds the target). */
async function submit(values: Record<string, string>): Promise<string> {
  try {
    await setInterfaceLocaleAction(form(values));
  } catch (e) {
    const digest = String((e as { digest?: string }).digest ?? "");
    if (digest.startsWith("NEXT_REDIRECT")) return digest.split(";")[2];
    throw e;
  }
  throw new Error("no redirect");
}
const stored = async (id: string) => (await db.user.findUniqueOrThrow({ where: { id }, select: { interfaceLocale: true } })).interfaceLocale;

beforeAll(async () => {
  otherOrg = (await db.organization.create({ data: { name: "Autre conciergerie", slug: `lg-${TOKEN.toLowerCase()}` } })).id;
});
afterAll(async () => {
  await db.user.deleteMany({ where: { organizationId: otherOrg } });
  await db.organization.delete({ where: { id: otherOrg } });
});

describe("back-office language", () => {
  it("is French by default, stored on the member's account, and read back by checkAccess", async () => {
    const sigma = await sigmaOrgId();
    const agent = await signedInMember({ role: "AGENT", organizationId: sigma, twoFactor: true, name: `Agent ${TOKEN}` });
    const other = await signedInMember({ role: "ADMIN", organizationId: otherOrg, twoFactor: true, name: `Autre ${TOKEN}` });
    expect(await stored(agent.user.id)).toBe("fr");

    ctx.headers = agent.headers;
    expect(await submit({ locale: "ar", retour: "/admin/ma-journee" })).toBe("/admin/ma-journee");
    expect(await stored(agent.user.id)).toBe("ar");
    const access = await checkAccess(STAFF_ROLES);
    expect(access.ok && access.user.locale).toBe("ar");
    // The other organization's member is untouched.
    expect(await stored(other.user.id)).toBe("fr");

    // Unknown language: nothing changes; foreign return address: back to /admin.
    expect(await submit({ locale: "de", retour: "https://exemple.test/" })).toBe("/admin");
    expect(await stored(agent.user.id)).toBe("ar");
    expect(await submit({ locale: "en", retour: "//exemple.test/admin" })).toBe("/admin");
    expect(await stored(agent.user.id)).toBe("en");
  });

  it("is refused without a session, and before double authentification", async () => {
    const sigma = await sigmaOrgId();
    ctx.headers = new Headers();
    await expect(setInterfaceLocaleAction(form({ locale: "ar" }))).rejects.toThrow();
    const newcomer = await signedInMember({ role: "AGENT", organizationId: sigma, twoFactor: false, name: `Nouveau ${TOKEN}` });
    ctx.headers = newcomer.headers;
    await expect(setInterfaceLocaleAction(form({ locale: "ar" }))).rejects.toThrow();
    expect(await stored(newcomer.user.id)).toBe("fr");
  });
});
