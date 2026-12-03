import { Camera, Car, ChefHat, Mountain, Plane, ShoppingBasket, Sparkles, SprayCan, type LucideIcon } from "lucide-react";
import Image from "next/image";
import { LocaleLink as Link } from "@/components/i18n/SiteI18n";
import type { Place, Service } from "@/lib/types";

/** One icon per concierge service (lib/content.ts), each on its own warm tint. */
const SERVICE_TILE: Record<string, { Icon: LucideIcon; tone: string }> = {
  voitures: { Icon: Car, tone: "bg-brand-tint text-brand" },
  transferts: { Icon: Plane, tone: "bg-sand-deep text-brand-deep" },
  excursions: { Icon: Mountain, tone: "bg-terracotta-tint text-terracotta" },
  chef: { Icon: ChefHat, tone: "bg-sand-deep text-terracotta" },
  hammam: { Icon: Sparkles, tone: "bg-brand-tint text-brand-deep" },
  menage: { Icon: SprayCan, tone: "bg-terracotta-tint text-brand" },
  courses: { Icon: ShoppingBasket, tone: "bg-sand-deep text-brand" },
  photographe: { Icon: Camera, tone: "bg-brand-tint text-terracotta" },
};

export function DestinationTile({ place }: { place: Place }) {
  return (
    <Link href={`/s/${place.slug}/homes`} className="group block">
      <div className="relative aspect-square overflow-hidden rounded-lg bg-line-soft shadow-e1 transition-shadow duration-300 group-hover:shadow-card">
        <Image src={place.image} alt="" fill sizes="(max-width: 743px) 36vw, 160px" className="object-cover transition-transform duration-500 ease-standard group-hover:scale-105" />
        <span aria-hidden className="absolute inset-0 bg-gradient-to-t from-black/25 to-transparent" />
      </div>
      <p className="mt-2 truncate text-caption font-medium">{place.name}</p>
      <p className="truncate text-micro text-ink-muted">{place.tagline}</p>
    </Link>
  );
}

export function ServiceTile({ service }: { service: Service }) {
  const tile = SERVICE_TILE[service.slug] ?? SERVICE_TILE.voitures;
  return (
    <Link href="/services" className="group block">
      <div className={`grid aspect-square place-items-center rounded-lg transition-shadow duration-300 group-hover:shadow-card ${tile.tone}`}>
        <tile.Icon aria-hidden className="size-10 transition-transform duration-300 ease-standard group-hover:scale-110" strokeWidth={1.5} />
      </div>
      <p className="mt-2.5 truncate font-medium">{service.label}</p>
    </Link>
  );
}
