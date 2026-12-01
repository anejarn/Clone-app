import "server-only";
import { cookies, headers } from "next/headers";
import { notFound } from "next/navigation";
import { COOWNER_LOCALE_COOKIE, coownerMessages, negotiateCoownerLocale, type CoownerLocale, type CoownerMessages } from "@/lib/i18n/coowner";
import { requireCoownerPage, type Authorized } from "../authz";
import { db } from "../db";
import { memberships, viewerOf, type CoownerViewer, type Membership } from "./coowner";

export interface CoownerContext {
  access: Authorized;
  viewer: CoownerViewer;
  locale: CoownerLocale;
  t: CoownerMessages;
  organizationName: string;
  memberships: Membership[];
  /** The copropriété of the page (when it names one), the account being one of its copropriétaires. */
  current: Membership | null;
}

/** The copropriétaires' language from the cookie, else the browser's, else French. */
export async function coownerLocale(): Promise<CoownerLocale> {
  const [jar, h] = await Promise.all([cookies(), headers()]);
  return negotiateCoownerLocale({ cookie: jar.get(COOWNER_LOCALE_COOKIE)?.value, acceptLanguage: h.get("accept-language") });
}

/**
 * Every page of the copropriétaires' portal (V2-5): the access (requireCoownerPage), the language, the account's
 * copropriétés; with `coproprieteId`, a copropriété the account is not a copropriétaire of is a 404.
 */
export async function coownerContext(href: string, coproprieteId?: string): Promise<CoownerContext> {
  const access = await requireCoownerPage(href);
  const viewer = viewerOf(access);
  const [locale, org, list] = await Promise.all([coownerLocale(), db.organization.findUnique({ where: { id: viewer.organizationId }, select: { name: true } }), memberships(viewer)]);
  const current = coproprieteId ? (list.find((m) => m.coproprieteId === coproprieteId) ?? null) : null;
  if (coproprieteId && !current) notFound();
  return { access, viewer, locale, t: coownerMessages(locale), organizationName: org?.name ?? "", memberships: list, current };
}

/** The frame's props for a copropriété page. */
export function frameOf(c: CoownerContext) {
  return {
    locale: c.locale,
    t: c.t,
    copro: c.current ? { id: c.current.coproprieteId, name: c.current.coproprieteName } : null,
    others: c.memberships.filter((m) => m.coproprieteId !== c.current?.coproprieteId).map((m) => ({ id: m.coproprieteId, name: m.coproprieteName })),
  };
}
