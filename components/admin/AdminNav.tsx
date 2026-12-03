"use client";

import { Award, Banknote, Globe, Building2, Hammer, HandPlatter, ChartLine, CalendarDays, CalendarRange, CalendarSync, ClipboardCheck, ClipboardList, ConciergeBell, CreditCard, FileBadge, Home, Inbox, LayoutDashboard, ListChecks, LogOut, MessagesSquare, Package, Settings, ShieldAlert, ShieldCheck, Smartphone, Sparkles, Star, Tags, Users, Wrench } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { setInterfaceLocaleAction } from "@/app/admin/langue/actions";
import { LogoMark } from "@/components/layout/Logo";
import type { AdminPath } from "@/lib/admin/sections";
import { STAFF_LOCALE_INFO, STAFF_LOCALES, type StaffLocale, type StaffMessages } from "@/lib/i18n/staff";
import { signOut as signOutEverywhere } from "@/lib/sign-out";
import { cn } from "@/lib/cn";

const ICONS: Record<AdminPath, typeof Home> = {
  "/admin": LayoutDashboard,
  "/admin/biens": Home,
  "/admin/reservations": CalendarRange,
  "/admin/reservations/nouvelle": CalendarRange,
  "/admin/calendrier": CalendarDays,
  "/admin/synchronisation": CalendarSync,
  "/admin/operations": ClipboardList,
  "/admin/mes-taches": ListChecks,
  "/admin/supervision": ClipboardCheck,
  "/admin/taches-libres": ClipboardList,
  "/admin/ma-journee": Smartphone,
  "/admin/pannes": Wrench,
  "/admin/inspections": ClipboardCheck,
  "/admin/stocks": Package,
  "/admin/qualite": Award,
  "/admin/declarations": FileBadge,
  "/admin/prix": Tags,
  "/admin/revenus": ChartLine,
  "/admin/site": Globe,
  "/admin/paiements": CreditCard,
  "/admin/conciergerie": ConciergeBell,
  "/admin/conciergerie/gestion": ConciergeBell,
  "/admin/conciergerie/demandes": Inbox,
  "/admin/conciergerie/propositions": Sparkles,
  "/admin/messagerie": MessagesSquare,
  "/admin/avis": Star,
  "/admin/voyageurs-signales": ShieldAlert,
  "/admin/finances": Banknote,
  "/admin/syndic": Building2,
  "/admin/syndic/tickets": Hammer,
  "/admin/rondes": ShieldCheck,
  "/admin/services-residents": HandPlatter,
  "/admin/utilisateurs": Users,
  "/admin/parametres": Settings,
  "/admin/securite": ShieldCheck,
};

export interface NavItem {
  href: AdminPath;
  label: string;
  ready: boolean;
}

export type NavTexts = StaffMessages["chrome"] & { role: string; language: string };

/** FR · ع · EN: a form per language (no JavaScript needed), stored on the member's account. */
function LanguageSwitch({ locale, label, here, className }: { locale: StaffLocale; label: string; here: string; className?: string }) {
  return (
    <div role="group" aria-label={label} className={cn("flex items-center", className)} data-testid="staff-language">
      {STAFF_LOCALES.map((l) => (
        <form key={l} action={setInterfaceLocaleAction}>
          <input type="hidden" name="locale" value={l} />
          <input type="hidden" name="retour" value={here} />
          <button
            type="submit"
            lang={l}
            aria-pressed={l === locale}
            className={cn("inline-flex h-10 min-w-10 items-center justify-center rounded-sm px-2 text-caption font-semibold", l === locale ? "bg-ink text-white" : "text-ink-muted hover:bg-surface-3")}
          >
            {l === "ar" ? "ع" : l.toUpperCase()}
            <span className="sr-only"> {STAFF_LOCALE_INFO[l].nativeName}</span>
          </button>
        </form>
      ))}
    </div>
  );
}

/**
 * Back-office navigation: a sidebar from lg up, a top bar with a scrollable row of sections on phones. The items
 * are those the server allowed for the user's role (navFor); hiding the others is cosmetic, each page checks
 * access again.
 */
export function AdminNav({ items, user, locale, t, canSwitchLanguage }: { items: NavItem[]; user: { name: string; role: "ADMIN" | "AGENT" }; locale: StaffLocale; t: NavTexts; canSwitchLanguage: boolean }) {
  const pathname = usePathname();
  const matches = (href: string) => (href === "/admin" ? pathname === "/admin" : pathname === href || pathname.startsWith(`${href}/`));
  // The most specific entry wins (Demandes de services, not Conciergerie, on /admin/conciergerie/demandes).
  const current = items.map((it) => it.href).filter(matches).sort((a, b) => b.length - a.length)[0];
  const isActive = (href: string) => href === current;

  async function signOut() {
    if (!(await signOutEverywhere())) return;
    // A full page load: nothing of the staff area stays in memory, and no service worker keeps this page.
    window.location.assign(new URL("/login", window.location.origin));
  }

  const links = items.map((it) => {
    const Icon = ICONS[it.href];
    const active = isActive(it.href);
    return (
      <li key={it.href} className="shrink-0">
        <Link
          href={it.href}
          aria-current={active ? "page" : undefined}
          className={cn(
            "flex items-center gap-3 whitespace-nowrap rounded-sm px-3 py-2.5 font-medium transition-colors",
            active ? "bg-brand text-white" : "text-ink hover:bg-brand-tint",
          )}
        >
          <Icon className="size-[18px] shrink-0" strokeWidth={2} aria-hidden="true" />
          <span>{it.label}</span>
          {!it.ready && (
            <span className={cn("ms-auto rounded-pill px-2 py-0.5 text-micro font-semibold", active ? "bg-white/20" : "bg-surface-3 text-ink-muted")}>
              {t.soon}
            </span>
          )}
        </Link>
      </li>
    );
  });

  return (
    <aside lang={locale} dir={STAFF_LOCALE_INFO[locale].dir} data-staff-dir={STAFF_LOCALE_INFO[locale].dir} className="border-b border-line bg-white lg:sticky lg:top-0 lg:flex lg:h-dvh lg:w-64 lg:shrink-0 lg:flex-col lg:border-b-0 lg:border-e">
      <div className="flex items-center justify-between gap-3 px-4 py-3 lg:px-5 lg:py-5">
        <Link href="/admin" className="flex items-center gap-2 text-brand" aria-label={t.home}>
          <LogoMark className="size-7" />
          <span className="text-title-s font-bold tracking-[-0.3px]">sigma</span>
          <span className="rounded-pill bg-brand-tint px-2 py-0.5 text-micro font-semibold text-brand-strong">{t.brand}</span>
        </Link>
        <div className="flex items-center gap-1 lg:hidden">
          {canSwitchLanguage && <LanguageSwitch locale={locale} label={t.language} here={pathname} />}
          <button type="button" onClick={signOut} className="flex items-center gap-1.5 rounded-sm px-2 py-2 text-body font-medium hover:bg-surface-3">
            <LogOut className="size-4 rtl:-scale-x-100" aria-hidden="true" />
            <span className="max-[420px]:sr-only">{t.signOut}</span>
          </button>
        </div>
      </div>
      <nav aria-label={t.nav} className="lg:flex-1 lg:overflow-y-auto">
        <ul className="no-scrollbar flex gap-1 overflow-x-auto px-3 pb-3 lg:flex-col lg:px-3 lg:pb-0">{links}</ul>
      </nav>
      <div className="hidden border-t border-line p-4 lg:block">
        <p className="truncate font-semibold">{user.name}</p>
        <p className="text-micro text-ink-muted">{t.role}</p>
        <div className="mt-3 flex flex-col gap-1">
          <Link
            href="/admin/securite"
            aria-current={isActive("/admin/securite") ? "page" : undefined}
            className="flex items-center gap-2 rounded-sm px-2 py-2 text-body hover:bg-surface-3 aria-[current=page]:font-semibold"
          >
            <ShieldCheck className="size-4" aria-hidden="true" />
            {t.security}
          </Link>
          <button type="button" onClick={signOut} className="flex items-center gap-2 rounded-sm px-2 py-2 text-start text-body hover:bg-surface-3">
            <LogOut className="size-4 rtl:-scale-x-100" aria-hidden="true" />
            {t.signOut}
          </button>
          {canSwitchLanguage && <LanguageSwitch locale={locale} label={t.language} here={pathname} className="mt-1" />}
        </div>
      </div>
    </aside>
  );
}
