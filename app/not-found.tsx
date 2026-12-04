import { Suspense } from "react";
import { DocumentLang } from "@/components/guide/DocumentLang";
import { LogoMark } from "@/components/layout/Logo";
import { LOCALE_INFO } from "@/lib/i18n/locales";
import { localizeHref } from "@/lib/i18n/paths";
import { siteMessages } from "@/lib/i18n/site";
import { guestLocale } from "@/lib/server/guest-locale";

/**
 * The site's 404 page, in the visitor's language: the address's prefix when it has one (proxy.ts), else their
 * remembered language, else their browser's. The language is request-time data, so the text streams in right after
 * the (empty) shell; the status is already 404.
 */
export default function NotFound() {
  return (
    <Suspense fallback={<main className="min-h-dvh" aria-busy />}>
      <Content />
    </Suspense>
  );
}

async function Content() {
  const locale = await guestLocale();
  const t = siteMessages(locale).pages.notFound;
  const dir = LOCALE_INFO[locale].dir;
  return (
    <main lang={locale} dir={dir} className="gutter mx-auto flex min-h-dvh max-w-xl flex-col items-start justify-center gap-4" data-testid="not-found">
      <DocumentLang lang={locale} dir={dir} />
      <LogoMark className="size-10 text-brand" />
      <h1 className="title-rule font-display text-display font-semibold">{t.title}</h1>
      <p className="text-body-l text-ink-muted">{t.body}</p>
      {/* A plain link: a full page load, so the home page starts from a clean document. */}
      <a href={localizeHref("/", locale)} className="font-semibold underline">
        {t.home}
      </a>
    </main>
  );
}
