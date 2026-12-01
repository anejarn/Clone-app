import type { MetadataRoute } from "next";
import { connection } from "next/server";
import { sitemapEntries } from "@/lib/site/seo";
import { siteOrigin } from "@/lib/server/guest-locale";
import { publicPaths } from "@/lib/server/neighbourhoods";
import { publicOrgId } from "@/lib/server/org";

/**
 * /sitemap.xml (V2-3): every public page of the site — home, lists, help, each neighbourhood page and search, each
 * published home — in each of the seven languages, every entry with its hreflang alternates and x-default. Built at
 * request time (homes change). Private pages (account, booking request, guide…) are never listed.
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  await connection();
  const [origin, orgId] = await Promise.all([siteOrigin(), publicOrgId()]);
  return sitemapEntries(origin, await publicPaths(orgId));
}
