import type { MetadataRoute } from "next";
import { connection } from "next/server";
import { siteOrigin } from "@/lib/server/guest-locale";

/**
 * /robots.txt (V2-3): the public pages (in every language, /fr/… to /ar/…) are open to search engines; the team
 * space, the portals, the guest's private pages, the guides and the API are not. The sitemap lists every language.
 */
export default async function robots(): Promise<MetadataRoute.Robots> {
  await connection();
  const origin = await siteOrigin();
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: ["/admin", "/proprietaire", "/partenaire", "/copropriete", "/guide/", "/api/", "/ical/", "/media/", "/invitation/", "/trips", "/wishlists", "/login", "/*/trips", "/*/wishlists", "/*/login", "/*/reserver", "/logements/*/reserver"],
      },
    ],
    sitemap: `${origin}/sitemap.xml`,
    host: origin,
  };
}
