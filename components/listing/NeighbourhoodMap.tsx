import type { GuestLocale } from "@/lib/i18n/locales";
import { placeName } from "@/lib/i18n/site/places";
import { NEIGHBOURHOODS } from "@/lib/neighbourhoods";

const W = 640;
const H = 400;
const PAD = 48;

/**
 * Where a home is, to the neighbourhood only: a drawing of Sigma's Marrakech neighbourhoods (lib/neighbourhoods.ts)
 * with the home's highlighted. Built from the neighbourhoods' centres, never from the home's coordinates, and with no
 * map provider: nothing about the visitor leaves the site (loi 09-08). The link opens the neighbourhood's centre on
 * OpenStreetMap, without a referrer.
 */
export function NeighbourhoodMap({
  place,
  locale,
  texts,
}: {
  /** `name` in the page's language. */
  place: { slug: string; name: string; lat: number; lng: number };
  locale: GuestLocale;
  /** `title` names the home's neighbourhood (read by screen readers). */
  texts: { title: string; caption: string; link: string };
}) {
  const points = NEIGHBOURHOODS.some((n) => n.slug === place.slug) ? NEIGHBOURHOODS : [...NEIGHBOURHOODS, { ...place, tagline: "" }];
  const lats = points.map((p) => p.lat);
  const lngs = points.map((p) => p.lng);
  const [minLat, maxLat, minLng, maxLng] = [Math.min(...lats), Math.max(...lats), Math.min(...lngs), Math.max(...lngs)];
  // Same scale on both axes (cos of the latitude for longitudes), centred in the frame.
  const k = Math.cos((((minLat + maxLat) / 2) * Math.PI) / 180);
  const scale = Math.min((W - 2 * PAD) / ((maxLng - minLng) * k || 1), (H - 2 * PAD) / (maxLat - minLat || 1));
  const offX = (W - (maxLng - minLng) * k * scale) / 2;
  const offY = (H - (maxLat - minLat) * scale) / 2;
  const xy = (p: { lat: number; lng: number }) => ({ x: offX + (p.lng - minLng) * k * scale, y: offY + (maxLat - p.lat) * scale });
  const here = xy(place);
  const osm = `https://www.openstreetmap.org/?mlat=${place.lat.toFixed(3)}&mlon=${place.lng.toFixed(3)}#map=14/${place.lat.toFixed(3)}/${place.lng.toFixed(3)}`;
  return (
    <figure className="overflow-hidden rounded-lg border border-line bg-brand-tint">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-labelledby="zone-title" className="block h-auto w-full" data-testid="neighbourhood-map">
        <title id="zone-title">{texts.title}</title>
        <circle cx={here.x} cy={here.y} r={46} className="fill-brand/15 stroke-brand" strokeWidth={2} strokeDasharray="6 6" />
        {points.map((p) => {
          const { x, y } = xy(p);
          const current = p.slug === place.slug;
          return (
            <g key={p.slug}>
              <circle cx={x} cy={y} r={current ? 8 : 4} className={current ? "fill-brand" : "fill-ink-faint"} />
              <text
                x={x}
                y={y - (current ? 16 : 10)}
                textAnchor="middle"
                className={current ? "fill-brand-deep text-[18px] font-semibold" : "fill-ink-muted text-[13px]"}
              >
                {current ? place.name : placeName(p, locale)}
              </text>
            </g>
          );
        })}
      </svg>
      <figcaption className="flex flex-col gap-1 border-t border-line bg-surface px-4 py-3 text-caption text-ink-muted sm:flex-row sm:items-center sm:justify-between">
        <span>{texts.caption}</span>
        <a href={osm} target="_blank" rel="noopener noreferrer" className="shrink-0 font-semibold text-link underline underline-offset-2">
          {texts.link}
        </a>
      </figcaption>
    </figure>
  );
}
