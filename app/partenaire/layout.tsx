import type { Metadata } from "next";

export const metadata: Metadata = {
  title: { default: "Espace partenaire", template: "%s · Espace partenaire" },
  robots: { index: false, follow: false },
};

/**
 * The partner portal (V2-2). Access is checked by every page (requirePartnerPage, through partnerContext), every
 * action and the statement's PDF route, and first by proxy.ts for visitors without a session; each page draws its
 * frame (PartnerFrame) in the partner's language.
 */
export default function PartnerLayout({ children }: LayoutProps<"/partenaire">) {
  return children;
}
