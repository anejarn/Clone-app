import { Construction } from "lucide-react";
import type { ReactNode } from "react";
import { STAFF_LOCALE_INFO, staffMessages, type StaffLocale } from "@/lib/i18n/staff";

/**
 * Title row and body of a back-office page, in `locale` (lib/i18n/staff) with its direction. A page not translated yet
 * passes no locale and stays French, left to right, inside an Arabic frame.
 */
export function AdminPage({ title, intro, children, locale = "fr" }: { title: string; intro?: ReactNode; children: ReactNode; locale?: StaffLocale }) {
  return (
    <main lang={locale} dir={STAFF_LOCALE_INFO[locale].dir} className="mx-auto w-full max-w-[1200px] px-4 py-6 md:px-8 md:py-10">
      <h1 className="text-title-l font-semibold md:text-display">{title}</h1>
      {intro && <p className="mt-2 max-w-2xl text-ink-muted">{intro}</p>}
      <div className="mt-6 md:mt-8">{children}</div>
    </main>
  );
}

/** Body of a section that comes in a later lot. */
export function ComingSoon({ children, locale = "fr" }: { children: ReactNode; locale?: StaffLocale }) {
  return (
    <div className="flex max-w-2xl items-start gap-4 rounded-lg border border-dashed border-sep bg-white p-5 md:p-6">
      <Construction className="mt-0.5 size-6 shrink-0 text-brand" aria-hidden="true" />
      <div>
        <p className="font-semibold">{staffMessages(locale).chrome.comingSoon}</p>
        <p className="mt-1 text-ink-muted">{children}</p>
      </div>
    </div>
  );
}

/** Shown while the session is read, before the member's language is known (prerendered shell): French. */
export function AdminPageFallback() {
  return (
    <main className="mx-auto w-full max-w-[1200px] px-4 py-6 md:px-8 md:py-10" aria-busy="true">
      <p className="text-ink-muted">Chargement…</p>
    </main>
  );
}
