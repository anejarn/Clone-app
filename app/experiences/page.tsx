import type { Metadata } from "next";
import { HomePage } from "@/components/home/HomePage";
import { publicMetadata } from "@/lib/server/guest-metadata";

/** In the address's language (proxy.ts): rendered at request time, the rows themselves are cached per language. */
export const instant = false;

export function generateMetadata(): Promise<Metadata> {
  return publicMetadata("/experiences", (m) => ({ title: m.ui.categories.experiences, description: m.pages.meta.description }));
}

export default function Page() {
  return <HomePage category="experiences" />;
}
