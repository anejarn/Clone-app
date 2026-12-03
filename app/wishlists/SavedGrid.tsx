"use client";

import { Heart } from "lucide-react";
import { useEffect, useState } from "react";
import { LocaleLink as Link, useSiteI18n } from "@/components/i18n/SiteI18n";
import { ListingCard } from "@/components/listing/ListingCard";
import type { CardData } from "@/lib/server/cards";
import { useWishlist } from "@/lib/wishlist";
import { getSavedCards } from "./actions";

export function SavedGrid() {
  const { ids, ready } = useWishlist();
  const [cards, setCards] = useState<{ key: string; cards: CardData[] } | null>(null);
  const key = ids.join(",");
  const { t, locale } = useSiteI18n();
  const w = t.wishlists;

  useEffect(() => {
    if (!ready) return;
    let live = true;
    getSavedCards(key ? key.split(",") : [], locale).then((c) => live && setCards({ key, cards: c }));
    return () => {
      live = false;
    };
  }, [key, ready, locale]);

  if (!cards) return <p className="text-ink-muted">{w.loading}</p>;
  if (cards.cards.length === 0) {
    return (
      <div className="max-w-md rounded-xl bg-sand p-8">
        <span aria-hidden className="mb-5 grid size-14 place-items-center rounded-full bg-white text-terracotta shadow-e1">
          <Heart className="size-6" />
        </span>
        <p className="font-display text-title font-semibold">{w.emptyTitle}</p>
        <p className="mt-2 text-ink-muted">{w.emptyBody}</p>
        <Link href="/homes" className="mt-6 inline-flex h-12 items-center rounded-pill bg-brand px-7 font-semibold text-white shadow-e3 transition hover:bg-brand-strong">
          {w.seeHomes}
        </Link>
      </div>
    );
  }
  return (
    <div className="grid gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
      {cards.cards.map((c) => (
        <ListingCard key={c.id} card={c} variant="grid" />
      ))}
    </div>
  );
}
