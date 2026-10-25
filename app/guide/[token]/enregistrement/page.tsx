import { ArrowLeft, ShieldCheck } from "lucide-react";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { CheckinForm } from "@/components/guide/CheckinForm";
import { DocumentLang } from "@/components/guide/DocumentLang";
import { LogoMark } from "@/components/layout/Logo";
import { countriesIn } from "@/lib/declarations/countries";
import { matchLocale } from "@/lib/i18n/locales";
import { fill, messages } from "@/lib/i18n/messages";
import { getGuestCheckin } from "@/lib/server/checkin/guest";

/**
 * The guest's online check-in (Lot 9a), a page of the welcome guide's secret link (/guide/<token>/enregistrement, no
 * account). proxy.ts checks the link first (real 404, rate limit); the page renders without Suspense (instant =
 * false), never cached, never indexed, never sent as a referrer (next.config.ts headers for /guide/*). What it may
 * show: lib/server/checkin/guest.ts — the guest's own fiches (fields only while they may change them), never the
 * team's fiches nor a document photo.
 */
export const instant = false;

export async function generateMetadata({ searchParams }: PageProps<"/guide/[token]/enregistrement">): Promise<Metadata> {
  const lang = matchLocale(String((await searchParams).lang ?? "")) ?? "fr";
  const m = messages(lang);
  return {
    title: m.checkin.pageTitle,
    robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
    referrer: "no-referrer",
  };
}

export default async function Page({ params, searchParams }: PageProps<"/guide/[token]/enregistrement">) {
  await connection();
  const [{ token }, sp, h] = await Promise.all([params, searchParams, headers()]);
  const data = await getGuestCheckin(token, { lang: sp.lang, acceptLanguage: h.get("accept-language") });
  if (!data) notFound();
  const m = messages(data.locale);
  const c = m.checkin;

  return (
    <div lang={data.locale} dir={data.dir} className="min-h-dvh bg-surface-2 pb-12" data-testid="guest-checkin" data-phase={data.phase} data-status={data.status}>
      <DocumentLang lang={data.locale} dir={data.dir} />
      <header className="bg-brand text-white">
        <div className="mx-auto max-w-[680px] px-4 pb-6 pt-4 md:px-6">
          <div className="flex items-center justify-between gap-3">
            <span className="flex items-center gap-1.5">
              <LogoMark className="size-7 text-white" />
              <span className="text-[22px] font-bold tracking-[-0.5px]">sigma</span>
            </span>
            <a href={`/guide/${token}?lang=${data.locale}`} className="inline-flex h-10 items-center gap-1.5 rounded-pill bg-white/15 px-3 text-caption font-semibold hover:bg-white/25">
              <ArrowLeft className="size-4" aria-hidden="true" />
              {c.back}
            </a>
          </div>
          <h1 className="mt-6 text-display font-semibold">{c.pageTitle}</h1>
          <p className="mt-1 text-white/90">{fill(c.stay, { listing: data.listingTitle, from: data.stay.checkIn, to: data.stay.checkOut })}</p>
        </div>
      </header>
      <main className="mx-auto max-w-[680px] space-y-4 px-4 py-5 md:px-6">
        <p className="text-ink">{c.intro}</p>
        <section aria-labelledby="privacy-title" className="rounded-lg border border-line bg-white p-4 text-caption" data-testid="checkin-privacy">
          <h2 id="privacy-title" className="mb-1 flex items-center gap-2 font-semibold">
            <ShieldCheck className="size-4 text-brand" aria-hidden="true" />
            {c.privacy.title}
          </h2>
          <p className="text-ink-muted">{fill(c.privacy.body, { days: data.retentionDays })}</p>
          <p className="mt-1 font-medium text-error" lang="fr">
            {c.privacy.draft}
          </p>
        </section>
        <CheckinForm token={token} data={data} m={c} countries={countriesIn(data.locale)} />
      </main>
    </div>
  );
}
