import type { Metadata } from "next";

export const metadata: Metadata = {
  title: { default: "Espace copropriétaire", template: "%s · Espace copropriétaire" },
  robots: { index: false, follow: false },
};

/**
 * The copropriétaires' portal (V2-5). Access is checked by every page (requireCoownerPage and the copropriété's
 * membership, through coownerContext), every action and route, and first by proxy.ts for visitors without a session;
 * each page draws its frame (CoownerFrame) in the copropriétaire's language.
 */
export default function CoownerLayout({ children }: LayoutProps<"/copropriete">) {
  return children;
}
