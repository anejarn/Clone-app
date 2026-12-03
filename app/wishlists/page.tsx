import type { Metadata } from "next";
import { GuestShell } from "@/components/i18n/GuestShell";
import { Footer } from "@/components/layout/Footer";
import { Header } from "@/components/layout/Header";
import { MobileBottomNav } from "@/components/layout/MobileBottomNav";
import { siteMessages } from "@/lib/i18n/site";
import { guestLocale } from "@/lib/server/guest-locale";
import { privateMetadata } from "@/lib/server/guest-metadata";
import { SavedGrid } from "./SavedGrid";

/** In the visitor's language (their cookie, else their browser's): rendered at request time. */
export const instant = false;

export function generateMetadata(): Promise<Metadata> {
  return privateMetadata((m) => ({ title: m.pages.wishlists.title }));
}

export default async function Page() {
  const locale = await guestLocale();
  return (
    <GuestShell locale={locale}>
      <Header variant="compact" />
      <main className="gutter mx-auto min-h-[60vh] max-w-[1760px] pb-16 pt-8">
        <h1 className="mb-8 font-display text-display md:text-[40px] md:leading-[46px] font-semibold">{siteMessages(locale).pages.wishlists.title}</h1>
        <SavedGrid />
      </main>
      <Footer />
      <MobileBottomNav active="wishlists" />
    </GuestShell>
  );
}
