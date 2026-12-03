import type { Metadata } from "next";
import { Suspense } from "react";
import { GuestShell } from "@/components/i18n/GuestShell";
import { Header } from "@/components/layout/Header";
import { LogoMark } from "@/components/layout/Logo";
import { MobileBottomNav } from "@/components/layout/MobileBottomNav";
import { privateMetadata } from "@/lib/server/guest-metadata";
import { LoginForm } from "./LoginForm";

/** In the visitor's language (their cookie, else their browser's): rendered at request time. */
export const instant = false;

export function generateMetadata(): Promise<Metadata> {
  return privateMetadata((m) => ({ title: m.pages.login.title }));
}

export default function Page() {
  return (
    <GuestShell>
      <Header variant="compact" />
      <main className="relative min-h-[calc(100dvh-81px)] overflow-hidden bg-sand py-10 md:py-16">
        <div aria-hidden className="sigma-pattern-ink pointer-events-none absolute inset-0 opacity-[0.12]" />
        <div className="gutter relative mx-auto max-w-[480px]">
          <div className="rounded-xl bg-white p-6 shadow-card ring-1 ring-black/5 md:p-10">
            <div className="mb-6 flex justify-center">
              <span className="grid size-14 place-items-center rounded-full bg-brand text-white shadow-e3">
                <LogoMark className="size-7" />
              </span>
            </div>
            <Suspense>
              <LoginForm />
            </Suspense>
          </div>
        </div>
      </main>
      <MobileBottomNav active="login" />
    </GuestShell>
  );
}
