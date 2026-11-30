import type { Metadata } from "next";
import { Suspense } from "react";
import { GuestShell } from "@/components/i18n/GuestShell";
import { Header } from "@/components/layout/Header";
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
      <main className="gutter mx-auto max-w-[480px] py-12">
        <Suspense>
          <LoginForm />
        </Suspense>
      </main>
      <MobileBottomNav active="login" />
    </GuestShell>
  );
}
