import "server-only";
import type { KnownSecrets } from "@/lib/ai/redact";
import { decryptSecret, type SecretContext } from "@/lib/secrets/access-codes";
import { db } from "../db";

/**
 * The values a home's texts must never carry to the AI (Lot 13): its exact address, its owner's name and contacts,
 * its access codes and Wi-Fi password. The secrets are decrypted in memory only to be looked for and replaced by the
 * Redactor (lib/ai/redact.ts); they are never shown, logged or sent.
 */
export async function homeSecrets(organizationId: string, listingId: string | null | undefined): Promise<KnownSecrets> {
  if (!listingId) return {};
  const l = await db.listing.findFirst({
    where: { id: listingId, organizationId },
    select: {
      address: true,
      owner: { select: { name: true, email: true, phone: true } },
      guide: { select: { wifiPasswordEnc: true } },
      guideAccessCodes: { select: { valueEnc: true } },
    },
  });
  if (!l) return {};
  const open = (envelope: string | null | undefined, ctx: SecretContext) => {
    if (!envelope) return null;
    try {
      return decryptSecret(envelope, ctx);
    } catch {
      return null;
    }
  };
  return {
    addresses: [l.address],
    names: [l.owner?.name],
    emails: [l.owner?.email],
    phones: [l.owner?.phone],
    wifiPasswords: [open(l.guide?.wifiPasswordEnc, { organizationId, listingId, purpose: "wifi" })],
    codes: l.guideAccessCodes.map((c) => open(c.valueEnc, { organizationId, listingId, purpose: "access-code" })),
  };
}

export function mergeSecrets(...all: KnownSecrets[]): KnownSecrets {
  const out: Required<KnownSecrets> = { names: [], addresses: [], codes: [], wifiPasswords: [], documents: [], phones: [], emails: [] };
  for (const k of all) for (const key of Object.keys(out) as (keyof KnownSecrets)[]) out[key].push(...(k[key] ?? []));
  return out;
}
