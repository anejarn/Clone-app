import "server-only";
import type { Prisma } from "@/lib/generated/prisma/client";
import { parseNeighbourhoodTexts, type NeighbourhoodTexts } from "@/lib/site/neighbourhood";
import { recordAudit } from "./audit";
import type { Authorized } from "./authz";
import { PUBLISHED } from "./catalog";
import { db } from "./db";
import { AppError } from "./errors";

/**
 * Neighbourhood pages of the direct site (V2-3): /{locale}/quartiers/<place slug>, one per neighbourhood where the
 * organization has a published home (derived from the homes' place), with the staff's texts per language
 * (neighbourhood_pages; associés, Site direct → Pages quartiers). Reads take the organization (public site:
 * publicOrgId()); writes are audited.
 */

export interface NeighbourhoodSummary {
  placeId: string;
  slug: string;
  name: string;
  tagline: string;
  /** Published homes there. */
  homes: number;
  /** Languages with the staff's own text. */
  languages: string[];
  updatedAt: Date | null;
}

const homesWhere = (organizationId: string): Prisma.ListingWhereInput => ({ organizationId, category: "HOME", ...PUBLISHED });

/** The neighbourhoods having a published home of the organization, by name. */
export async function neighbourhoods(organizationId: string): Promise<NeighbourhoodSummary[]> {
  const [counts, pages] = await Promise.all([
    db.listing.groupBy({ by: ["placeId"], where: homesWhere(organizationId), _count: { _all: true }, _max: { updatedAt: true } }),
    db.neighbourhoodPage.findMany({ where: { organizationId }, select: { placeId: true, texts: true, updatedAt: true } }),
  ]);
  if (!counts.length) return [];
  const places = await db.place.findMany({ where: { id: { in: counts.map((c) => c.placeId) } }, select: { id: true, slug: true, name: true, tagline: true } });
  const pageOf = new Map(pages.map((p) => [p.placeId, p]));
  return places
    .map((p) => {
      const c = counts.find((x) => x.placeId === p.id)!;
      const page = pageOf.get(p.id);
      const listingUpdated = c._max.updatedAt ?? null;
      const updatedAt = page && (!listingUpdated || page.updatedAt > listingUpdated) ? page.updatedAt : listingUpdated;
      return { placeId: p.id, slug: p.slug, name: p.name, tagline: p.tagline, homes: c._count._all, languages: Object.keys(parseNeighbourhoodTexts(page?.texts)), updatedAt };
    })
    .sort((a, b) => a.name.localeCompare(b.name, "fr"));
}

export interface NeighbourhoodPageData {
  place: { id: string; slug: string; name: string; tagline: string; lat: number; lng: number };
  texts: NeighbourhoodTexts;
  homes: number;
}

/** A neighbourhood page, or null when the organization has no published home there (or the slug is unknown). */
export async function neighbourhoodPage(organizationId: string, slug: string): Promise<NeighbourhoodPageData | null> {
  if (!/^[a-z0-9-]{1,80}$/.test(slug)) return null;
  const place = await db.place.findUnique({ where: { slug }, select: { id: true, slug: true, name: true, tagline: true, lat: true, lng: true } });
  if (!place) return null;
  const [homes, page] = await Promise.all([
    db.listing.count({ where: { ...homesWhere(organizationId), placeId: place.id } }),
    db.neighbourhoodPage.findUnique({ where: { organizationId_placeId: { organizationId, placeId: place.id } }, select: { texts: true } }),
  ]);
  if (!homes) return null;
  return { place, texts: parseNeighbourhoodTexts(page?.texts), homes };
}

/** Whether the neighbourhood page exists (proxy.ts: a real 404 otherwise, the page itself streams). */
export async function publicNeighbourhoodExists(organizationId: string, slug: string): Promise<boolean> {
  if (!/^[a-z0-9-]{1,80}$/.test(slug)) return false;
  return (await db.listing.count({ where: { ...homesWhere(organizationId), place: { slug } }, take: 1 })) > 0;
}

/** The staff's texts of a neighbourhood (any place: the page shows once a home is published there). */
export async function neighbourhoodTexts(organizationId: string, slug: string): Promise<{ place: { id: string; slug: string; name: string }; texts: NeighbourhoodTexts } | null> {
  const place = await db.place.findUnique({ where: { slug }, select: { id: true, slug: true, name: true } });
  if (!place) return null;
  const page = await db.neighbourhoodPage.findUnique({ where: { organizationId_placeId: { organizationId, placeId: place.id } }, select: { texts: true } });
  return { place, texts: parseNeighbourhoodTexts(page?.texts) };
}

export async function saveNeighbourhoodTexts(actor: Authorized, slug: string, texts: NeighbourhoodTexts): Promise<void> {
  const { organizationId } = actor;
  const place = await db.place.findUnique({ where: { slug }, select: { id: true } });
  if (!place) throw new AppError(404, "NOT_FOUND", "Quartier introuvable.");
  const clean = parseNeighbourhoodTexts(texts) as Prisma.InputJsonObject;
  await db.$transaction(async (tx) => {
    await tx.neighbourhoodPage.upsert({
      where: { organizationId_placeId: { organizationId, placeId: place.id } },
      create: { organizationId, placeId: place.id, texts: clean, updatedById: actor.user.id },
      update: { texts: clean, updatedById: actor.user.id },
    });
    await recordAudit(tx, { organizationId, actorId: actor.user.id, action: "neighbourhood_page.updated", targetType: "neighbourhood_page", targetId: place.id, details: { slug, languages: Object.keys(clean) } });
  });
}

/** Every public path of the organization's site, for the sitemap (unprefixed, with a last change when known). */
export async function publicPaths(organizationId: string): Promise<{ path: string; lastModified?: Date }[]> {
  const [homes, hoods] = await Promise.all([
    db.listing.findMany({ where: homesWhere(organizationId), select: { id: true, updatedAt: true }, orderBy: { id: "asc" } }),
    neighbourhoods(organizationId),
  ]);
  return [
    { path: "/" },
    { path: "/homes" },
    { path: "/experiences" },
    { path: "/services" },
    { path: "/aide" },
    ...hoods.map((n) => ({ path: `/quartiers/${n.slug}`, ...(n.updatedAt && { lastModified: n.updatedAt }) })),
    ...hoods.map((n) => ({ path: `/s/${n.slug}/homes` })),
    ...homes.map((h) => ({ path: `/logements/${h.id}`, lastModified: h.updatedAt })),
  ];
}
