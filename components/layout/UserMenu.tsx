"use client";

import * as Menu from "@radix-ui/react-dropdown-menu";
import { CircleUserRound, Menu as MenuIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { LanguageSwitcher } from "@/components/i18n/LanguageSwitcher";
import { LocaleLink as Link, useSiteI18n } from "@/components/i18n/SiteI18n";
import { useSession } from "@/lib/auth-client";
import { signOut } from "@/lib/sign-out";

/** Sigma's offer to owners, on the help page. */
const OWNERS_HREF = "/aide#proprietaires";
const item = "block w-full rounded-sm px-4 py-3 text-start text-body outline-none data-[highlighted]:bg-surface-2";

export function UserMenu() {
  const { data } = useSession();
  const router = useRouter();
  const { t, fill } = useSiteI18n();
  const m = t.userMenu;
  const user = data?.user;
  // Only a shortcut: /admin checks the role on the server.
  const role = (user as { role?: string } | undefined)?.role;
  const isStaff = role === "ADMIN" || role === "AGENT";

  return (
    <nav aria-label={m.label} className="flex items-center justify-end gap-2">
      <Link href={OWNERS_HREF} className="hidden rounded-pill px-3 py-3 font-medium hover:bg-surface-3 lg:block">
        {m.entrust}
      </Link>
      <LanguageSwitcher variant="header" />
      {user ? (
        <Link
          href="/trips"
          aria-label={fill(m.accountOf, { name: user.name })}
          className="grid size-10 place-items-center rounded-full bg-ink text-body font-semibold uppercase text-white"
          data-testid="cypress-headernav-profile"
        >
          {user.name.trim()[0] ?? "?"}
        </Link>
      ) : (
        <Link href="/login" aria-label={m.signIn} data-testid="cypress-headernav-profile" className="grid size-10 place-items-center rounded-full bg-surface-3 hover:bg-line-soft">
          <CircleUserRound className="size-5" strokeWidth={1.75} />
        </Link>
      )}
      <Menu.Root modal={false}>
        <Menu.Trigger aria-label={m.mainMenu} className="grid size-10 place-items-center rounded-full bg-surface-3 hover:bg-line-soft data-[state=open]:shadow-e1">
          <MenuIcon className="size-4" strokeWidth={2.4} />
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Content align="end" sideOffset={8} className="z-50 w-60 animate-pop-in rounded-lg bg-white py-2 shadow-popover">
            {user ? (
              <>
                <p className="truncate px-4 pb-2 pt-1 text-micro text-ink-muted">{user.email}</p>
                {isStaff && (
                  <Menu.Item asChild>
                    <Link href="/admin" className={`${item} font-semibold text-brand`}>
                      {m.team}
                    </Link>
                  </Menu.Item>
                )}
                <Menu.Item asChild>
                  <Link href="/trips" className={`${item} font-semibold`}>
                    {m.trips}
                  </Link>
                </Menu.Item>
                <Menu.Item asChild>
                  <Link href="/wishlists" className={`${item} font-semibold`}>
                    {m.wishlists}
                  </Link>
                </Menu.Item>
              </>
            ) : (
              <>
                <Menu.Item asChild>
                  <Link href="/login" className={`${item} font-semibold`}>
                    {m.signInOrUp}
                  </Link>
                </Menu.Item>
                <Menu.Item asChild>
                  <Link href="/wishlists" className={item}>
                    {m.wishlists}
                  </Link>
                </Menu.Item>
              </>
            )}
            <Menu.Separator className="my-2 h-px bg-line" />
            <Menu.Item asChild>
              <Link href={OWNERS_HREF} className={item}>
                {m.entrust}
              </Link>
            </Menu.Item>
            <Menu.Item asChild>
              <Link href="/aide" className={item}>
                {m.help}
              </Link>
            </Menu.Item>
            {user && (
              <>
                <Menu.Separator className="my-2 h-px bg-line" />
                <Menu.Item
                  className={item}
                  onSelect={async () => {
                    if (await signOut()) router.refresh();
                  }}
                >
                  {m.signOut}
                </Menu.Item>
              </>
            )}
          </Menu.Content>
        </Menu.Portal>
      </Menu.Root>
    </nav>
  );
}
