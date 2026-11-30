"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { CONSENT_COOKIE, CONSENT_MAX_AGE_DAYS } from "@/lib/browser-storage";
import { DEFAULT_GUEST_LOCALE, isGuestLocale, type GuestLocale } from "@/lib/i18n/locales";
import { localizeHref } from "@/lib/i18n/paths";
import type { SiteUi } from "@/lib/i18n/site";

/**
 * Cookie notice. Sigma sets no optional cookies (no audience measurement, no advertising), so there is nothing
 * to accept or refuse: this only says what is stored and is dismissed once. Non-modal: a labelled region that
 * never takes focus. The cookie's value doesn't matter, only its presence. It is rendered by the root layout, which
 * doesn't know the page's language: it gets the notice in every guest language and reads the document's (<html lang>,
 * set before first paint from the address or the visitor's language cookie).
 */
export function CookieConsent({ notices }: { notices: Record<GuestLocale, SiteUi["cookies"]> }) {
  const [show, setShow] = useState(false);
  const [locale, setLocale] = useState<GuestLocale>(DEFAULT_GUEST_LOCALE);

  useEffect(() => {
    // Read after mount so the server render never depends on cookies.
    // The guest welcome guide (/guide/…) sets no cookie and is in the guest's language: no notice there.
    const lang = document.documentElement.lang;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (isGuestLocale(lang)) setLocale(lang);
    setShow(!window.location.pathname.startsWith("/guide/") && !document.cookie.split("; ").some((c) => c.startsWith(`${CONSENT_COOKIE}=`)));
  }, []);

  // The notice is fixed over the bottom of the viewport and stays up while people browse: reserve its height
  // (plus its offset from the bottom edge) at the end of the page, so the footer's last links and the © line
  // can still be scrolled clear of it. offsetHeight ignores the pop-in transform.
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!show || !el) return;
    const root = document.documentElement;
    const update = () => {
      const space = el.offsetHeight + parseFloat(getComputedStyle(el).bottom) + 16;
      root.style.setProperty("--cookie-notice-space", `${Math.ceil(space)}px`);
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    window.addEventListener("resize", update);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", update);
      root.style.removeProperty("--cookie-notice-space");
    };
  }, [show]);

  if (!show) return null;
  const dismiss = () => {
    document.cookie = `${CONSENT_COOKIE}=ok; max-age=${60 * 60 * 24 * CONSENT_MAX_AGE_DAYS}; path=/; samesite=lax`;
    setShow(false);
  };

  const t = notices[locale] ?? notices[DEFAULT_GUEST_LOCALE];
  return (
    <section
      ref={ref}
      lang={locale}
      dir={locale === "ar" ? "rtl" : "ltr"}
      aria-labelledby="cookie-title"
      data-testid="cookie-notice"
      className="fixed bottom-20 left-1/2 z-50 w-[min(720px,calc(100%-32px))] -translate-x-1/2 animate-pop-in rounded-lg bg-white p-6 shadow-modal md:bottom-6"
    >
      <h2 id="cookie-title" className="mb-2 text-title-s font-semibold">
        {t.title}
      </h2>
      <p>{t.body}</p>
      <div className="mt-4 flex flex-wrap items-center gap-4">
        <Button onClick={dismiss}>{t.close}</Button>
        <Link href={localizeHref("/aide#cookies", locale)} className="font-semibold underline underline-offset-2">
          {t.details}
        </Link>
      </div>
    </section>
  );
}
