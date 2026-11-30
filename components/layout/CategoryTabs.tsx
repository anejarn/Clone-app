"use client";

import { Compass, ConciergeBell, House, Sun, type LucideIcon } from "lucide-react";
import { usePathname } from "next/navigation";
import { LocaleLink as Link, useSiteI18n } from "@/components/i18n/SiteI18n";
import { cn } from "@/lib/cn";
import { unlocalizedPath } from "@/lib/i18n/paths";
import type { SiteUi } from "@/lib/i18n/site";

/** Icon tints from Marrakech: saffron, Majorelle blue, terracotta, palm green (each at least 4.8:1 on white). */
const TABS: { href: string; label: Exclude<keyof SiteUi["categories"], "label">; Icon: LucideIcon; tint: string }[] = [
  { href: "/", label: "all", Icon: Compass, tint: "text-[#a16207]" },
  { href: "/homes", label: "homes", Icon: House, tint: "text-brand" },
  { href: "/experiences", label: "experiences", Icon: Sun, tint: "text-[#b5543a]" },
  { href: "/services", label: "services", Icon: ConciergeBell, tint: "text-[#2f6b4f]" },
];

export function CategoryTabs({ variant }: { variant: "bar" | "chips" }) {
  const pathname = unlocalizedPath(usePathname() ?? "/");
  const { t } = useSiteI18n();
  const c = t.categories;
  if (variant === "chips") {
    return (
      <nav aria-label={c.label} className="no-scrollbar -mx-6 flex gap-2 overflow-x-auto px-6 pb-3">
        {TABS.map(({ href, label, Icon, tint }) => {
          const active = pathname === href;
          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex h-10 shrink-0 items-center gap-1.5 rounded-pill border ps-2.5 pe-3.5 font-medium",
                active ? "border-ink shadow-[inset_0_0_0_1px_var(--color-ink)]" : "border-line",
              )}
            >
              <Icon className={cn("size-5", tint)} strokeWidth={1.75} />
              {c[label]}
            </Link>
          );
        })}
      </nav>
    );
  }
  return (
    <nav aria-label={c.label} className="flex h-full items-stretch gap-2 lg:gap-6">
      {TABS.map(({ href, label, Icon, tint }) => {
        const active = pathname === href;
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "group relative flex items-center gap-2.5 px-2 font-medium transition-colors duration-200",
              active ? "text-ink" : "text-ink-muted hover:text-ink",
            )}
          >
            <Icon className={cn("size-8 transition-transform duration-300 ease-standard group-hover:scale-110", tint)} strokeWidth={1.5} />
            {c[label]}
            <span
              aria-hidden
              className={cn(
                "absolute inset-x-0 bottom-[18px] h-[3px] rounded-full bg-ink transition-opacity",
                active ? "opacity-100" : "opacity-0",
              )}
            />
          </Link>
        );
      })}
    </nav>
  );
}
