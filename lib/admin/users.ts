import { z } from "zod";
import type { Role } from "@/lib/generated/prisma/enums";
import { CONTROL_RE } from "@/lib/server/schemas";
import { toE164 } from "@/lib/phone";

/**
 * Utilisateurs (back-office, ADMIN only): labels, invitation rules and form validation shared by the pages, the
 * server actions (app/admin/utilisateurs/actions.ts, app/invitation/[token]/actions.ts) and the server code
 * (lib/server/admin/users.ts, lib/server/invitations.ts). No database or Node-only code here.
 */

export const ROLE_LABEL: Record<Role, string> = {
  ADMIN: "Associé (admin)",
  AGENT: "Agent terrain",
  OWNER: "Propriétaire",
  GUEST: "Voyageur",
  PARTNER: "Partenaire",
  COOWNER: "Copropriétaire",
};

/** Every role an ADMIN may give to a member of the organization, in the order the forms list them. */
export const ROLES: readonly Role[] = ["ADMIN", "AGENT", "OWNER", "GUEST"];

/** Who can be invited: a guest needs no invitation (public sign-up). */
export const INVITABLE_ROLES = ["OWNER", "AGENT", "ADMIN"] as const satisfies readonly Role[];
export type InvitableRole = (typeof INVITABLE_ROLES)[number];

/** Roles that must turn on double authentification before the back-office (lib/server/authz.ts). */
export const isStaffRole = (role: Role) => role === "ADMIN" || role === "AGENT";

/** An invitation link works for this many days, then must be resent. */
export const INVITATION_DAYS = 7;

export type InvitationStatus = "PENDING" | "ACCEPTED" | "REVOKED" | "EXPIRED";

export const INVITATION_STATUS_LABEL: Record<InvitationStatus, string> = {
  PENDING: "En attente",
  ACCEPTED: "Acceptée",
  REVOKED: "Révoquée",
  EXPIRED: "Expirée",
};

/** Accepted and revoked are final; an open invitation is expired once expiresAt is past. */
export function invitationStatus(inv: { acceptedAt: Date | null; revokedAt: Date | null; expiresAt: Date }, now = new Date()): InvitationStatus {
  if (inv.acceptedAt) return "ACCEPTED";
  if (inv.revokedAt) return "REVOKED";
  return inv.expiresAt.getTime() <= now.getTime() ? "EXPIRED" : "PENDING";
}

export function invitationExpiry(now = new Date(), days = INVITATION_DAYS): Date {
  return new Date(now.getTime() + days * 86_400_000);
}

/**
 * Digits for a wa.me link: international format without "+" or "00" (lib/phone.ts). A number typed the national way
 * (06…, 07…, 05…) gets the default country code (212). Null when it can't be a phone number.
 */
export function whatsappNumber(phone: string | null | undefined, defaultCountryCode?: string): string | null {
  return toE164(phone, defaultCountryCode)?.slice(1) ?? null;
}

/** "Partager sur WhatsApp": a plain wa.me link with the text prefilled (no API, nothing is sent by Sigma). */
export function whatsappShareLink(text: string, phone?: string | null): string {
  const n = whatsappNumber(phone);
  return `https://wa.me/${n ?? ""}?text=${encodeURIComponent(text)}`;
}

type InvitationLocale = "fr" | "ar" | "en";
const INVITATION_ROLE: Record<Exclude<InvitationLocale, "fr">, Record<Role, string>> = {
  en: { ADMIN: "partner (admin)", AGENT: "field agent", OWNER: "owner", GUEST: "guest", PARTNER: "partner", COOWNER: "co-owner" },
  ar: { ADMIN: "شريك (مدير)", AGENT: "عون ميداني", OWNER: "مالك", GUEST: "مسافر", PARTNER: "شريك خدمات", COOWNER: "مالك مشترك" },
};

/**
 * The text of an invitation (WhatsApp share, and later e-mail/WhatsApp providers through lib/notifications), in the
 * language of the member who invites (their back-office language: French, Arabic, English) — the invited person's is
 * not known yet. Arabic: « à relire par un arabophone ».
 */
export function invitationText(opts: { organizationName: string; role: Role; link: string; inviterName?: string | null; locale?: InvitationLocale }): {
  subject: string;
  text: string;
} {
  const org = opts.organizationName;
  if (opts.locale === "en") {
    const who = opts.inviterName ? `${opts.inviterName} invites you` : "You are invited";
    return {
      subject: `Invitation to join ${org}`,
      text: `Hello, ${who} to join ${org} as ${INVITATION_ROLE.en[opts.role]}. Create your access with this personal link (valid ${INVITATION_DAYS} days, once only): ${opts.link}`,
    };
  }
  if (opts.locale === "ar") {
    const who = opts.inviterName ? `يدعوكم ${opts.inviterName}` : "أنتم مدعوون";
    return {
      subject: `دعوة للانضمام إلى ${org}`,
      text: `مرحبًا، ${who} للانضمام إلى ${org} بصفة ${INVITATION_ROLE.ar[opts.role]}. أنشئوا ولوجكم بهذا الرابط الشخصي (صالح ${INVITATION_DAYS} أيام، مرة واحدة فقط): ${opts.link}`,
    };
  }
  const who = opts.inviterName ? `${opts.inviterName} vous invite` : "Vous êtes invité·e";
  const role = ROLE_LABEL[opts.role].toLowerCase();
  return {
    subject: `Invitation à rejoindre ${org}`,
    text: `Bonjour, ${who} à rejoindre ${org} en tant que ${role}. Créez votre accès avec ce lien personnel (valable ${INVITATION_DAYS} jours, une seule fois) : ${opts.link}`,
  };
}

export const USER_LIMITS = {
  name: 80,
  email: 254,
  phone: 30,
  passwordMin: 8,
  passwordMax: 128,
} as const;

const email = z.string().trim().toLowerCase().max(USER_LIMITS.email, "Adresse e-mail trop longue").pipe(z.email("Adresse e-mail invalide"));

const phone = z
  .string()
  .trim()
  .max(USER_LIMITS.phone, "Téléphone trop long")
  .refine((s) => s === "" || /^[+\d][\d\s().-]{5,}$/.test(s), "Téléphone invalide (chiffres, espaces, + au début)")
  .transform((s) => s || null);

export const inviteSchema = z.object({
  email,
  role: z.enum(INVITABLE_ROLES, "Choisissez un rôle"),
  phone,
});
export type InviteInput = z.infer<typeof inviteSchema>;

export const roleSchema = z.enum(["ADMIN", "AGENT", "OWNER", "GUEST"], "Rôle inconnu");

export const acceptSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Nom : champ obligatoire")
    .max(USER_LIMITS.name, "Nom trop long")
    .refine((s) => !CONTROL_RE.test(s), "Nom : caractères non autorisés"),
  password: z
    .string()
    .min(USER_LIMITS.passwordMin, `Le mot de passe doit contenir au moins ${USER_LIMITS.passwordMin} caractères.`)
    .max(USER_LIMITS.passwordMax, "Mot de passe trop long"),
});
export type AcceptInput = z.infer<typeof acceptSchema>;

export type FieldErrors = Partial<Record<string, string>>;

/** zod issues → first message per field. */
export function fieldErrorsOf(error: z.ZodError): FieldErrors {
  const out: FieldErrors = {};
  for (const issue of error.issues) {
    const k = String(issue.path[0] ?? "form");
    out[k] ??= issue.message;
  }
  return out;
}
