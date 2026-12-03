import type { Metadata } from "next";
import type { ReactNode } from "react";
import { GuestShell } from "@/components/i18n/GuestShell";
import { Rich } from "@/components/i18n/Rich";
import { LocaleLink as Link } from "@/components/i18n/SiteI18n";
import { Footer } from "@/components/layout/Footer";
import { Header } from "@/components/layout/Header";
import { MobileBottomNav } from "@/components/layout/MobileBottomNav";
import {
  AUTH_BROADCAST_STORAGE_KEY,
  AUTH_SESSION_CACHE_COOKIE,
  AUTH_SESSION_COOKIE,
  CONSENT_COOKIE,
  CONSENT_MAX_AGE_DAYS,
  SESSION_CACHE_MINUTES,
  SESSION_DAYS,
  WISHLIST_STORAGE_KEY,
} from "@/lib/browser-storage";
import { fill } from "@/lib/i18n/format";
import { GUEST_LOCALE_COOKIE, GUEST_LOCALE_COOKIE_MAX_AGE } from "@/lib/i18n/locales";
import { helpMessages, type HelpMessages } from "@/lib/i18n/site/help";
import { OFFLINE_DB_NAME } from "@/lib/offline/idb";
import { SERVICE_FEE_RATE } from "@/lib/pricing";
import { MAX_GUESTS } from "@/lib/search/params";
import { guestLocale } from "@/lib/server/guest-locale";
import { publicMetadata } from "@/lib/server/guest-metadata";

/** In the address's language (proxy.ts): rendered at request time. The texts are in lib/i18n/site/help/. */
export const instant = false;

export async function generateMetadata(): Promise<Metadata> {
  const h = helpMessages(await guestLocale());
  return publicMetadata("/aide", () => ({ title: h.meta.title, description: h.meta.description }));
}

/** Sections, in page order; their ids are linked from the footer, the user menu and the cookie notice. */
const SECTIONS = ["rechercher", "sejours", "favoris", "compte", "cookies", "proprietaires"] as const;
type SectionId = (typeof SECTIONS)[number];

const link = "font-semibold underline underline-offset-2";
const servicePercent = `${Math.round(SERVICE_FEE_RATE * 100)}\u00a0%`;
/** The management offer to owners, from the business plan. */
const OWNER_COMMISSION = "20\u00a0%";
const OWNER_SERVICES = ["platforms", "pricing", "welcome", "cleaning", "maintenance", "photos", "report"] as const;

const LINKS = {
  trips: (label: ReactNode) => (
    <Link href="/trips" className={link}>
      {label}
    </Link>
  ),
  wishlists: (label: ReactNode) => (
    <Link href="/wishlists" className={link}>
      {label}
    </Link>
  ),
  login: (label: ReactNode) => (
    <Link href="/login" className={link}>
      {label}
    </Link>
  ),
};

export default async function Page() {
  const locale = await guestLocale();
  const h = helpMessages(locale);
  const c = h.cookies;
  return (
    <GuestShell locale={locale}>
      <Header variant="compact" />
      <main className="gutter mx-auto max-w-[820px] pb-16 pt-8 md:pt-12">
        <h1 className="font-display text-display md:text-[40px] md:leading-[46px] font-semibold tracking-[-0.5px] max-md:text-title-l">{h.meta.title}</h1>
        <p className="mt-3 text-body-l text-ink-muted">{h.intro}</p>
        <p className="mt-3 text-body-l text-ink-muted" data-testid="help-support-languages">
          {h.support}
        </p>

        <nav aria-label={h.toc} className="mt-8 rounded-xl bg-sand p-6 md:p-8">
          <ul className="grid gap-3 sm:grid-cols-2">
            {SECTIONS.map((id) => (
              <li key={id}>
                <a href={`#${id}`} className="font-medium underline-offset-2 hover:underline">
                  {h.sections[id]}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <Section id="rechercher" h={h}>
          <p>{h.search.intro}</p>
          <ul className="list-disc space-y-2 ps-6">
            <li>
              <Rich text={h.search.where} />
            </li>
            <li>
              <Rich text={h.search.dates} />
            </li>
            <li>
              <Rich text={fill(h.search.guests, { max: MAX_GUESTS })} />
            </li>
          </ul>
          <p>
            {h.search.prices}
            {SERVICE_FEE_RATE > 0 ? fill(h.search.pricesWithFee, { percent: servicePercent }) : h.search.pricesNoFee} {h.search.minStay}
          </p>
          <p>{h.search.currencies}</p>
        </Section>

        <Section id="sejours" h={h}>
          <p>
            <Rich text={h.stays.list} links={LINKS} />
          </p>
          <p>{h.stays.cancellation}</p>
        </Section>

        <Section id="favoris" h={h}>
          <p>
            <Rich text={h.wishlists} links={LINKS} />
          </p>
        </Section>

        <Section id="compte" h={h}>
          <p>
            <Rich text={h.account.create} links={LINKS} />
          </p>
          <p>{fill(h.account.session, { days: SESSION_DAYS })}</p>
        </Section>

        <Section id="cookies" h={h}>
          <p>{c.intro}</p>
          <ul data-testid="storage-list" className="divide-y divide-line border-y border-line">
            <StorageRow name={AUTH_SESSION_COOKIE} kind={c.kindCookie} lifetime={fill(c.days, { n: SESSION_DAYS })}>
              {c.session}
            </StorageRow>
            <StorageRow name={AUTH_SESSION_CACHE_COOKIE} kind={c.kindCookie} lifetime={fill(c.minutes, { n: SESSION_CACHE_MINUTES })}>
              {c.sessionCache}
            </StorageRow>
            <StorageRow name={CONSENT_COOKIE} kind={c.kindCookie} lifetime={fill(c.days, { n: CONSENT_MAX_AGE_DAYS })}>
              {c.consent}
            </StorageRow>
            <StorageRow name={GUEST_LOCALE_COOKIE} kind={c.kindCookie} lifetime={fill(c.days, { n: GUEST_LOCALE_COOKIE_MAX_AGE / 86_400 })}>
              {c.language}
            </StorageRow>
            <StorageRow name={WISHLIST_STORAGE_KEY} kind={c.kindLocal} lifetime={c.untilSignIn}>
              {c.wishlist}
            </StorageRow>
            <StorageRow name={AUTH_BROADCAST_STORAGE_KEY} kind={c.kindLocal} lifetime={c.untilCleared}>
              {c.broadcast}
            </StorageRow>
            <StorageRow name={OFFLINE_DB_NAME} kind={c.kindOffline} lifetime={c.untilSignOut}>
              {c.offline}
            </StorageRow>
          </ul>
          <p className="text-micro text-ink-muted">{c.secure}</p>
        </Section>

        <Section id="proprietaires" h={h}>
          <p>
            <Rich text={fill(h.owners.intro, { commission: OWNER_COMMISSION })} />
          </p>
          <h3 id="gestion" className="scroll-mt-28 pt-2 font-display text-title font-semibold">
            {h.owners.managementTitle}
          </h3>
          <ul className="list-disc space-y-1 ps-6">
            {OWNER_SERVICES.map((s) => (
              <li key={s}>{h.owners.services[s]}</li>
            ))}
          </ul>
          <p>{h.owners.decoration}</p>
          <h3 id="autorisation" className="scroll-mt-28 pt-2 font-display text-title font-semibold">
            {h.owners.licenseTitle}
          </h3>
          <p>{h.owners.license}</p>
          <p data-testid="owners-next" className="rounded-md bg-brand-tint p-4 text-brand-strong">
            {h.owners.next}
          </p>
        </Section>
      </main>
      <Footer />
      <MobileBottomNav active="explore" />
    </GuestShell>
  );
}

function Section({ id, h, children }: { id: SectionId; h: HelpMessages; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="mt-12 scroll-mt-28 space-y-3 text-body-l leading-6">
      <h2 id={`${id}-title`} className="mb-4 font-display text-title-l font-semibold text-brand-deep">
        {h.sections[id]}
      </h2>
      {children}
    </section>
  );
}

function StorageRow({ name, kind, lifetime, children }: { name: string; kind: string; lifetime: string; children: ReactNode }) {
  return (
    <li className="py-4">
      <p className="flex flex-wrap items-baseline gap-x-3">
        <code className="font-mono text-body font-semibold" dir="ltr">{name}</code>
        <span className="text-micro text-ink-muted">
          {kind} · {lifetime}
        </span>
      </p>
      <p className="mt-1">{children}</p>
    </li>
  );
}
