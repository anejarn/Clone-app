import type { NextConfig } from "next";

/**
 * `pnpm dev` only (ignored by `next build` / `next start`): the dev server serves its scripts to other hostnames than
 * localhost only when listed — without them, a page opened at http://127.0.0.1:3000 or from a phone at the computer's
 * LAN address never hydrates and nothing works (sign-in included). Hostnames, « * » = one label (allowedDevOrigins
 * docs). Sign-in from these addresses also needs Better Auth to trust them: lib/auth-origins.ts.
 */
const DEV_ORIGINS = ["127.0.0.1", "[::1]", "10.*.*.*", "192.168.*.*", ...Array.from({ length: 16 }, (_, i) => `172.${16 + i}.*.*`)];

const nextConfig: NextConfig = {
  // The production image (Dockerfile) builds with NEXT_OUTPUT=standalone: .next/standalone holds the server and only
  // the node_modules it uses. Local `pnpm build && pnpm start` (and the e2e suite) keep the default output.
  ...(process.env.NEXT_OUTPUT === "standalone" && { output: "standalone" as const }),
  cacheComponents: true,
  // The Arabic PDFs read their font from the disk (lib/pdf/fonts.ts): shipped with the standalone server too.
  outputFileTracingIncludes: { "/*": ["./lib/pdf/fonts/*.ttf"] },
  ...(process.env.NODE_ENV !== "production" && { allowedDevOrigins: DEV_ORIGINS }),
  // `pnpm dev` only: Next's floating badge sits in the bottom-left corner, over the back-office's language switch and
  // the phone's bottom bar. Build and runtime errors still open their overlay.
  devIndicators: false,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  poweredByHeader: false,
  experimental: {
    // Listing photos are uploaded one per server action (lib/storage/images.ts: 5 MB at most, plus multipart overhead).
    serverActions: { bodySizeLimit: "6mb" },
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(self), payment=()" },
          // No framing (clickjacking); no plugins; forms and <base> stay on this site. Scripts are not
          // restricted here: that needs nonces for Next.js inline scripts.
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'" },
          { key: "X-Frame-Options", value: "DENY" },
          // Ignored by browsers over plain http (local dev).
          { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
        ],
      },
      {
        // Guest welcome guides (/guide/<token>, Lot 4a): the URL is a secret and the page can hold access codes.
        // Never stored by a browser or a proxy, never indexed, never sent on as a referrer.
        source: "/guide/:path*",
        headers: [
          { key: "Cache-Control", value: "private, no-store, max-age=0" },
          { key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" },
          { key: "Referrer-Policy", value: "no-referrer" },
        ],
      },
      {
        // « Ma journée »'s service worker (public/sw-journee.js): always checked for a new version, same-origin only.
        source: "/sw-journee.js",
        headers: [
          { key: "Content-Type", value: "application/javascript; charset=utf-8" },
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Content-Security-Policy", value: "default-src 'self'; script-src 'self'" },
        ],
      },
    ];
  },
  images: {
    // AVIF first (about a third lighter than WebP on phones), WebP otherwise. Fewer candidate widths than the defaults:
    // the photos are at most a phone screen wide × its pixel ratio (1920), and each width is one more srcset entry in
    // every card of the HTML (docs/PERFORMANCE.md).
    formats: ["image/avif", "image/webp"],
    deviceSizes: [640, 750, 828, 1080, 1200, 1920],
    imageSizes: [128, 256, 384],
    // Seed imagery comes from picsum.photos (Unsplash-sourced, license-free), which redirects to fastly.
    remotePatterns: [
      { protocol: "https", hostname: "picsum.photos" },
      { protocol: "https", hostname: "fastly.picsum.photos" },
    ],
  },
};

export default nextConfig;
