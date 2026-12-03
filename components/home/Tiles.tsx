import { Camera, Car, ChefHat, Mountain, Plane, ShoppingBasket, Sparkles, SprayCan, type LucideIcon } from "lucide-react";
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

/** Three tones that alternate along the row of neighbourhoods. */
const PLACE_TONES = ["bg-brand-deep text-white", "bg-sand text-brand-deep", "bg-terracotta text-white"];

/**
 * A neighbourhood tile: its name set in the display face on a tinted square with the Sigma pattern. Drawn, not
 * photographed: until the team has its own photos of each quarter, a stock image would say nothing about the place.
 */
export function DestinationTile({ place, index = 0 }: { place: Place; index?: number }) {
  const tone = PLACE_TONES[index % PLACE_TONES.length];
  return (
    <Link href={`/s/${place.slug}/homes`} className="group block">
      <div className={`relative aspect-square overflow-hidden rounded-lg shadow-e1 transition duration-300 ease-standard group-hover:-translate-y-0.5 group-hover:shadow-card ${tone}`}>
        <span aria-hidden className={`sigma-pattern absolute inset-0 transition-opacity duration-500 ${tone.includes("bg-sand") ? "opacity-[0.0]" : "opacity-[0.35] group-hover:opacity-55"}`} />
        {tone.includes("bg-sand") && <span aria-hidden className="sigma-pattern-ink absolute inset-0 opacity-[0.22] transition-opacity duration-500 group-hover:opacity-40" />}
        <span aria-hidden className="absolute start-3 top-3 h-0.5 w-5 rounded-full bg-gold" />
        <span aria-hidden className="absolute inset-x-3 bottom-3 font-display text-[17px] font-semibold leading-5 tracking-[-0.01em] [overflow-wrap:anywhere]">
          {place.name}
        </span>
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
