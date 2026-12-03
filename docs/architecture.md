# Architecture: vacation-rental clone (airbnb.fr replica)

Built from the recon in [`recon/airbnb-fr.md`](./recon/airbnb-fr.md) and [`recon/design-tokens.json`](./recon/design-tokens.json).
Product name: **Sigma** since 14 October 2026; this plan was written under the working name Nidou (own brand, own logo, free font: no Airbnb assets).

> **Changes since this plan was written** (see the README and [`api.md`](./api.md) for what is built):
> - Next.js **16** with Cache Components instead of 15; data reads use `"use cache"` + `cacheTag` rather than `revalidate`.
> - **Postgres everywhere** (no SQLite for local dev): Prisma 7 with the `prisma-client` generator and the `pg` driver adapter; `docker-compose.yml` starts a local database.
> - **Better Auth** instead of Auth.js v5, which is still in beta; email + password only so far.
> - Schema differences from §5: `PropertyType` uses enum keys (`APARTMENT`, …) with French labels in `lib/labels.ts`; there is no "Particulier/Professionnel" label any more (`User.isProfessional` was removed in Lot 1: Sigma manages every listing); `hostId` became `ownerId`, the propriétaire (role OWNER, same organization: composite foreign key `(ownerId, organizationId)` and the `listings_owner_role_check` trigger), never exposed by the public API; listings also carry `managementType` (MANAGED = mandat de gestion, SUBLEASE = sous-location), `commissionBps` (0–10000, default from `Organization.defaultCommissionBps`), an internal `address`, the loi 80-14 `licenseNumber` / `licenseExpiresAt`, and `minNights` (≥ 1, enforced by `quoteStay`); `PropertyType` gained `RIAD`; bookings have a `source` (DIRECT, AIRBNB, BOOKING, AGODA, TRIPCOM, EXPEDIA, OWNER = owner block), a platform `externalRef` (unique per organization and source), an optional `guestId` plus internal `guestName`/`guestEmail`/`guestPhone`, and a price snapshot (nightly, cleaning, service fee, total) that is NULL for owner blocks and for platform bookings whose amount isn't known yet (checks by source in migration `20261019090000_booking_sources`); reviews, wishlists and wishlist items carry `organizationId`, held to their listing's organization by composite foreign keys; `Place.searchName` powers accent-insensitive autosuggest; overlapping confirmed stays are blocked by a Postgres exclusion constraint.
> - Autosuggest is fetched from `/api/autosuggest` instead of shipping every place to the client.
> - **Back-office `/admin`** (Lot 2): sections and their roles in `lib/admin/sections.ts`; access control in `lib/server/authz.ts` (`checkAccess` + `requireAdminPage` / `requireAdminAction` / `requireAdminApi`, and `requireRole*` for other role-restricted areas), which reads role, organization and 2FA status from the database on every call and returns the only `organizationId` the caller may use; `proxy.ts` redirects requests without a session cookie to `/login` (optimistic only). Pages read the session inside `<Suspense>` (Cache Components), so a refused page renders the not-found UI with status 200; APIs answer 401/403. Double authentification uses Better Auth's `twoFactor` plugin (TOTP + 10 backup codes, both encrypted with `BETTER_AUTH_SECRET`; table `two_factors`, `users.twoFactorEnabled`, migration `20261020090000_two_factor`); it is compulsory for ADMIN and AGENT, enrolled at `/admin/securite`, and asked for on the login page after the password.
> - **Organization isolation in the database** (« Avant la mise en ligne »): with `DATABASE_RLS=on` (production, integration and e2e suites) every query of `db` runs as role `sigma_app` with `app.organization_id` set, in a transaction (`lib/server/db-scope.ts` wraps the Prisma pg adapter). The organization comes from an explicit scope (`runInOrganization`, `runAsSystem`), else from the request, bound by `checkAccess()` (all `require*` helpers), `publicOrgId()` and the guest-token resolvers (guide, check-in, iCal export, inbound e-mail, invitation), keyed by Next.js's per-request work store; else none: unscoped queries see no organization row (fail closed). `systemDb` (owner role) is for Better Auth and the slug lookup only; the worker and scripts set a system default. Policies: migrations `20261128090000_deploy_health_rls`, `20261202090000_rls_enforced` (listing children via their listing, auth tables via their user, `users` readable but writable only for guests and own members). Bypasses and proofs: `docs/DEPLOIEMENT.md` § 11, `tests/integration/rls-enforced.test.ts`.
> - **Biens** (Lot 2b): `/admin/biens` (list, `nouveau`, `[id]` fiche with photos, `[id]/modifier`), sub-pages guarded with their section's path; logic in `lib/server/admin/listings.ts`, form validation in `lib/admin/listing-form.ts`, 80-14 status in `lib/admin/license.ts` (alert 60 days ahead, today in Africa/Casablanca), dirham/percent conversions in `lib/money.ts`. Migration `20261021090000_listing_management`: `Listing.status` (DRAFT/PUBLISHED, public reads filter on PUBLISHED), `city`, `houseRules`, `updatedAt`, `Photo.storageKey`, and `listings_sublease_commission_check`. Uploads go through `lib/storage/` (local disk for now, served by `app/media/[...key]/route.ts`).
> - **Calendrier et réservations** (Lot 2d): `/admin/calendrier` (timeline from md up, agenda on phones, detail panel; `components/admin/bookings/CalendarBoard.tsx`), `/admin/reservations` (list, `[id]` page with change of dates and cancellation), `/admin/reservations/nouvelle` (ADMIN-only section: direct booking, platform booking, owner block). Logic in `lib/server/admin/bookings.ts`, form validation and amount computations in `lib/admin/booking-form.ts`, grid date math in `lib/admin/calendar.ts` (UTC-midnight days, today in Africa/Casablanca), source labels and colours in `lib/admin/booking-sources.ts`. Migration `20261023090000_booking_entry`: `Booking.channel` (enum `BookingChannel`, DIRECT only: `bookings_channel_check`) and `Booking.note` (≤ 2 000 characters).
> - **Opérations terrain** (Lot 3a): `/admin/operations` (ADMIN: list by day, `[id]`, `nouvelle`) and `/admin/mes-taches` (ADMIN, AGENT: today and tomorrow, `[id]` check-list with photos). Pure rules in `lib/operations/` (`schedule.ts` task windows in Africa/Casablanca, `checklist.ts` templates and the completion rule, `sync.ts` generation from bookings — no `server-only`, also used by the seed and `scripts/backfill-tasks.ts`), reads and writes in `lib/server/operations/tasks.ts`, forms in `lib/admin/task-form.ts`, actions in `app/admin/operations/actions.ts` and `app/admin/mes-taches/actions.ts` (small, one change each, for the offline « Ma journée » later). Migration `20261025090000_field_tasks`: `Task`, `TaskChecklistItem`, `TaskPhoto`, `ChecklistTemplate`, `Organization`/`Listing` `checkInMinutes`/`checkOutMinutes`, composite foreign keys to the organization, checks (window, status timestamps, kinds, lengths) and the `tasks_assignee_check` trigger.
> - **Pannes et Ma journée** (Lot 3b): `/admin/pannes` (ADMIN, AGENT: list, `[id]` with thread and photos, `nouvelle`), rules in `lib/operations/tickets.ts` (pure: who sees and moves a ticket), forms in `lib/admin/ticket-form.ts`, reads and writes in `lib/server/operations/tickets.ts`, actions in `app/admin/pannes/actions.ts`. `/admin/ma-journee` (ADMIN, AGENT) is a client page (`components/admin/journee/MyDay.tsx`) over `lib/offline/` (`idb.ts` tiny IndexedDB wrapper, `queue.ts` pure queue/sync logic, `store.ts` IndexedDB store and fetches, `clear.ts` sign-out cleanup, called by `lib/sign-out.ts`), `GET /api/admin/journee` and `POST /api/admin/journee/operations` (`lib/server/operations/field-sync.ts`: idempotent by `(user, opId)`, server wins, rules in `lib/operations/field-ops.ts`; uses the locked steps of `tasks.ts`). Service worker `public/sw-journee.js` (scope `/admin/ma-journee`), manifest `app/equipe.webmanifest/route.ts` (`lib/admin/manifest.ts`), icons `public/icons/`. Migration `20261026090000_tickets_and_field_sync`: `Ticket`, `TicketEvent`, `TicketPhoto`, `TaskSyncOperation`, `Task.fieldNotes`, checks and the `tickets_check` trigger.

> - **Guide d'accueil** (Lot 4a): guest page `app/guide/[token]/page.tsx` (+ `not-found.tsx`, `photos/[photoId]/route.ts`), checked first by `proxy.ts` (real 404, rate limit); payload built in `lib/server/guide/guest.ts`; back-office in `lib/server/guide/admin.ts`, actions `app/admin/biens/guide-actions.ts`, `app/admin/reservations/guide-actions.ts`, `revealTaskCodesAction` in `app/admin/mes-taches/actions.ts`, pages `app/admin/biens/[id]/guide` and `app/admin/biens/guide-commun`, components `components/admin/guide/` and `components/guide/`. Pure rules: `lib/guide/window.ts` (codes window), `lib/guide/access.ts` (agents' rule), `lib/guide/form.ts`, `lib/guide/token.ts`; encryption `lib/secrets/access-codes.ts` (AES-256-GCM, `ACCESS_CODES_KEY`); guest languages `lib/i18n/` (typed catalogs, negotiation, localized JSON texts, translator hook). Migration `20261027090000_welcome_guide`: `ListingGuide`, `GuideAccessCode`, `GuidePhoto`, `GuideRecommendation`, `GuideLink`, `Booking.guestLocale`, `Organization.conciergePhone`/`conciergeWhatsapp`, envelope checks on every secret column, `guide_recommendations_listing_check` and `guide_links_booking_check` triggers.

> - **Conciergerie** (Lot 4b): sections `/admin/conciergerie` (ADMIN, AGENT: catalogue; agents without partner prices), `/admin/conciergerie/gestion` (ADMIN: partners, `services/nouveau`, `services/[id]`, `partenaires/[id]`) and `/admin/conciergerie/demandes` (ADMIN: list, `[id]`); actions `app/admin/conciergerie/actions.ts`, `app/admin/conciergerie/demandes/actions.ts`, the guest's `app/guide/[token]/actions.ts`; route `app/guide/[token]/services/[serviceId]/route.ts` (service photo for the link's holder; `/media` serves `services/…` to the staff); components `components/admin/concierge/`, `components/guide/ServiceCatalog.tsx`. Pure rules: `lib/concierge/` (`catalog.ts` labels, status moves, who sees partner prices; `pricing.ts` line totals, margin and rate in integer centimes; `form.ts` back-office forms; `request.ts` the guest's form and the stay window / lead time rule in Africa/Casablanca; `partner-message.ts` the partner's French message, wa.me and mailto: links); server `lib/server/concierge/` (`admin.ts` partners and services, `requests.ts` requests, sending through `lib/notifications`, status, final price, payment, dashboard figures; `guest.ts` creation and rate limits; `guest-view.ts` what the guide shows). `lib/format.ts` gained `formatMad` (to the centime). Migrations `20261031090000_conciergerie` (`Partner`, `Service`, `ServiceRequest`, enums, composite foreign keys to the organization, price / fields / status / payment checks, `service_requests_booking_check` trigger), `20261031090100_conciergerie_status_check` and `20261031090200_services_title_check` (the same checks made NULL-safe: a CHECK that evaluates to NULL passes).

> - **Déclaration des voyageurs et taxe de séjour** (Lot 5): sections `/admin/declarations` (ADMIN: list and search, `[id]` a stay's fiches, `taxe` monthly report) and `/admin/parametres` (ADMIN: tax rates, identity retention), the agent's capture page `/admin/mes-taches/[id]/voyageurs`; routes `app/api/admin/declarations/{export,documents/[id],taxe}`; actions `app/admin/declarations/actions.ts`, `app/admin/parametres/actions.ts`; components `components/admin/declarations/`, `components/admin/settings/`. Pure rules: `lib/declarations/` (`traveler-form.ts` fields and validation, `countries.ts`, `access.ts` agent rule, `exporters.ts` behind `DeclarationExporter` (CSV, printable fiches), `csv.ts`, `filters.ts`, `retention.ts`) and `lib/tax/` (`engine.ts` versioned rates, exemptions, per-night tax; `form.ts`). Server: `lib/server/declarations/` (`travelers.ts`, `tax.ts`, `purge.ts`), script `scripts/identity-purge.ts` (`pnpm identity:purge`, run with the `react-server` condition). Encryption: `lib/secrets/envelope.ts` (generic AES-256-GCM keyrings, text and binary envelopes), `lib/secrets/identity.ts` (`IDENTITY_DOCS_KEY`), `lib/secrets/access-codes.ts` now built on it. Migration `20261028090000_travelers_and_tourist_tax`: `Traveler`, `TravelerDocument`, `IdentityPurge`, `TouristTaxRate`, `ListingTouristTaxRate`, `BookingTouristTax`, `Organization.identityRetentionDays`, ciphertext-only and bounds checks, `travelers_booking_check` and `travelers_guardian_check` triggers.

> - **Synchronisation des calendriers** (Lot 7a): channel layer `lib/channels/` (`types.ts` ChannelAdapter, `index.ts` adapterFor, `platforms.ts` descriptors, `ical/parse.ts` RFC 5545 reader, `ical/build.ts` export writer, `ical/adapter.ts`, `nights.ts` nights in Africa/Casablanca, `busy.ts` export ranges and echo detection, `reconcile.ts` pure import planner, `url.ts` + `fetch.ts` SSRF-safe reads, `token.ts`); server `lib/server/channels/` (`feeds.ts` links and rules, `sync.ts` one read under advisory locks, `export.ts`, `conflicts.ts` conflicts, health and journal, `alerts.ts` notifications); background jobs `lib/jobs/scheduler.ts` (pure timing and exclusion) and `lib/server/jobs/` (`locks.ts` Postgres advisory locks, `worker.ts` tick and daily jobs), entry `scripts/worker.ts` (`pnpm worker`); route `app/ical/[file]/route.ts`; pages `app/admin/biens/[id]/plateformes`, `app/admin/synchronisation` (+ `conflits`), actions `app/admin/biens/channel-actions.ts`, `app/admin/synchronisation/actions.ts`, components `components/admin/channels/` (forms, journal, layout banner). Migration `20261029090000_channel_sync`: source `OTHER`, `Listing.preparationDays`/`minNoticeDays`, `Booking.channelFeedId`/`channelBlock`, `ChannelFeed`, `ChannelSyncRun`, `ChannelConflict`, `ScheduledJob`, checks (platform sources only, envelopes only, bounds) and the partial unique index of open conflicts; `bookings_external_ref_check` rewritten for every platform source.
> - **E-mails de réservation, prix à reporter, guide de connexion** (Lot 7b): pure layer `lib/channels/email/` (`types.ts` ParsedBookingEmail and `InboundEmailSource` — the receiving service is to be chosen —, `mime.ts` RFC 822/MIME reader, `text.ts` dates/amounts/guests/labels FR-EN-ES, `extract.ts` per-platform rules for Airbnb, Booking.com, Agoda, Trip.com, `match.ts` home matching and idempotency keys, `sources.ts` pull sources), `lib/channels/price-reminders.ts`, `lib/channels/guides.ts`; `lib/channels/reconcile.ts` adopts an e-mail's booking by its nights (`adoptableByNights`) and never closes an e-mail conflict as gone; server `lib/server/channels/email/` (`address.ts` webhook token, `process.ts` ingest and apply, `queue.ts` « E-mails à traiter » actions, `purge.ts` retention, `limits.ts`), `lib/server/channels/price-reminders.ts` (written by `lib/server/admin/prices.ts` and `listings.ts` in their transactions), `lib/server/channels/feeds.ts` (platform names of a home, guide ticks, export read); encryption `lib/secrets/inbound-email.ts` (ACCESS_CODES_KEY); route `app/api/inbound-email/[token]/route.ts`; pages `app/admin/synchronisation/emails`, `app/admin/synchronisation/prix`, the guide in `app/admin/biens/[id]/plateformes` (`components/admin/channels/SetupGuide.tsx`), tabs `SyncTabs.tsx`, forms `EmailForms.tsx`; actions `app/admin/synchronisation/email-actions.ts`, `app/admin/biens/channel-actions.ts`; worker jobs `inbound-email-purge`, `price-reminders-purge` and the pull-source poll. Migration `20261030090000_booking_emails_and_price_reminders`: `InboundEmail`, `PriceReminder`, `Organization.inboundEmailToken*`, `Booking.channelEventRef` and `platformAmount*`, `ChannelConflict.origin`, `ChannelFeed.exportLastReadAt` / `platformListingId` / `platformListingName` / `setupChecklist`, checks (envelopes only, hashes, bounds) and the partial unique index of open reminders.

> - **Finances (Lot 6a)**: `booking_finances` (the split of each booking, terms kept, inputs typed, months), `financial_entries` (append-only journal: trigger `financial_entries_append_only`; corrections are new entries; a closed month's differences go to the next open month with `originPeriod`), `expenses` (trigger `expenses_immutable` once validated; receipts under `receipts/` in `lib/storage`), `finance_month_closings`; organization parameters `financeCleaningBeneficiary`, `financeCommissionBase`, `financeAllocation`, `platformFeeBps`; listing `cleaningFeeBeneficiary`, `subleaseRentCents`/`subleaseRentFrom`. Pure rules in `lib/finance/`, postings in `lib/finance/post.ts` (called from `syncBookingTasks`, the tax refresh, conciergerie requests done), advisory locks against concurrent postings and closings.
> - **Owner statements and portal (Lot 6b)**: `owner_statements` (one immutable row per statement version: month, figures `data` as JSON, PDF stored by `lib/storage` under `statements/` with its SHA-256 checked at every download, `dataHash` to skip unchanged regenerations; trigger `owner_statements_immutable`), `owner_payouts` (« virement effectué »: date, bank reference, amount, the journal entry it posted — new kind/account `OWNER_PAYOUT`, which never changes the net due —, reversible once; trigger `owner_payouts_immutable`), `owner_documents` (mandate, contract, 80-14 authorisation… per owner and optionally per home, under `owner-documents/`); organization parameters for the statements' header (`legalName`, `legalAddress`, `ice`, `rcNumber`, `taxIdNumber`, `logoKey`, `statementEurRateMicros`, all empty by default). Assembly in `lib/finance/statement.ts` (pure, the overview's rows), PDF with pdf-lib in `lib/finance/statement-pdf.ts`, server side in `lib/server/finance/statements.ts`; the portal `/proprietaire` (role OWNER, `requireOwnerPage`) reads through `lib/server/owner/` with every query filtered by owner and organization, in French, Arabic (RTL) or English (`lib/i18n/owner/`, `lib/i18n/bidi.ts`).
> - **Messagerie (Lot 8a)**: channel adapters `lib/channels/messaging/` (`types.ts` MessagingAdapter, `index.ts` adapterFor / setMessagingAdapter — EMAIL and WHATSAPP through `lib/notifications`, AIRBNB/BOOKING/AGODA/TRIPCOM slots for the official APIs (V3-8) —, `email-inbox.ts` which received e-mails are guests' messages, `whatsapp.ts` the WhatsApp Business webhook provider slot, `links.ts` wa.me / mailto); pure `lib/messaging/` (`template.ts` placeholders and rendering with the French fallback, `schedule.ts` the moments of a stay and late bookings, `plan.ts` syncBookingAutoMessages called by `syncBookingTasks`, `auto.ts` rendering a due message, `store.ts` conversations and messages, `defaults.ts` Sigma's templates, `form.ts`, `labels.ts`); `lib/translation/` (MessageTranslator, no provider); `lib/secrets/messaging.ts`; server `lib/server/messaging/` (`inbox.ts`, `inbound.ts`, `auto.ts` the worker's `auto-messages` job and « À envoyer », `templates.ts`); pages `app/admin/messagerie` (+ `[id]`, `a-envoyer`, `modeles`), actions `app/admin/messagerie/actions.ts`, components `components/admin/messaging/`; routes `app/api/admin/messagerie/pieces/[id]/[index]`, `app/api/messaging/whatsapp`. Migrations `20261103090000_messaging` (Conversation, Message, MessageTemplate, AutoMessage, Listing.autoMessages*, checks and triggers) and `20261103090100_messaging_plan_key`.
> - **Enregistrement en ligne (Lot 9a)**: guest page `app/guide/[token]/enregistrement/page.tsx` (+ `actions.ts`), a page of the guide link (no other token; `proxy.ts` matcher extended), component `components/guide/CheckinForm.tsx`, guide section in `app/guide/[token]/page.tsx` (`GuestGuide.checkin`); catalogs `lib/i18n/messages/*` (`checkin`). Pure: `lib/checkin/` (`window.ts` open until the end of the arrival day, `status.ts`, `form.ts` arrival time and counts, `signature.ts` rules hash and evidence, `crypto.ts` the signature's identity context); `lib/declarations/traveler-form.ts` now validates with error codes (`parseTravelerFormCoded`, French texts unchanged), `countriesIn(locale)`; `lib/guide/token.ts` `checkinUrl`; placeholder `{lien_enregistrement}`. Server: `lib/server/checkin/guest.ts` (payload, fiches, photos, sending, rate limits), `lib/server/checkin/team.ts` (team view, validation, statuses, list to review), `lib/server/declarations/review.ts` (nothing declared, exported or tax-closed before validation); `travelers.ts` exports `resolveScope`, `lockBooking`, `putEncryptedDocument`; the purge and `secrets:rotate` cover the check-in. Admin: `components/admin/declarations/CheckinCard.tsx`, Déclarations, the booking's page, the fiches' pages, `TaskView.booking.expectedArrival`. Migration `20261104090000_online_checkin`: `OnlineCheckin`, `Traveler.submittedOnline/verifiedAt/verifiedById`, `travelers_verification_check`, `online_checkins_check`, `online_checkins_booking_check`.
> - **Ventes au bon moment, avis, voyageurs signalés (Lot 9b-9c)**: no external provider. Pure: `lib/upsell/` (`moments.ts` the moments of a stay that can carry a proposal and their guide window, `feasibility.ts` early check-in / late check-out against the cleaning schedule — neighbouring stays, preparation tasks, adjustments asked, the organization's preparation time —, `message.ts` the proposal block and its guide links, `stats.ts` the conversion in centimes and basis points, `form.ts`, `apply.ts` adjusted stay times and the task shifts of a confirmed adjustment, `proposals.ts` what a stay may be offered, transaction-level, no `server-only`: also used by `lib/messaging/auto.ts` and the seed), `lib/reviews/` (`form.ts`, `labels.ts`, `replies.ts` reply templates, `summary.ts` the dashboard's split by source, `ai-draft.ts` the disabled AI slot), `lib/guest-flags/form.ts` (categories, the provisional loi 09-08 notice, retention) and `lib/secrets/guest-flags.ts` (note envelope, HMAC contact keys purpose « guest-flag » with the legacy SHA-256 fallback: `contactKey`/`contactKeyCandidates` in `lib/secrets/messaging.ts`, phones in E.164 by `lib/phone.ts`). Server: `lib/server/upsell/{admin,guest}.ts`, `lib/server/guide/review.ts`, `lib/server/admin/{reviews,guest-flags}.ts` (with the worker's daily `guest-flags-purge`). Sections `/admin/conciergerie/propositions`, `/admin/avis`, `/admin/voyageurs-signales` (ADMIN, `UPSELL_PATH`, `REVIEWS_PATH`, `GUEST_FLAGS_PATH` + `canSeeGuestFlags`), their `actions.ts`; the guest's `submitGuideReviewAction` and the extended `requestServiceAction` (`offre`, `via`) in `app/guide/[token]/actions.ts`. Migrations `20261105090000_guest_experience` (`upsell_settings`, `upsell_offers`, `guest_flags`, review sources and replies, services' stay adjustments, checks and triggers) and `20261105090100_service_request_stay_adjustment`.
> - **Tableau de bord (Lot 8b)**: `/admin` (`app/admin/page.tsx`) shows the indicators to `canSeeDashboardIndicators` roles (those of `/admin/finances`, `DASHBOARD_INDICATORS_PATH` in `lib/admin/sections.ts`); component `components/admin/dashboard/Indicators.tsx` (GET form, tables, no client JavaScript). Pure rules: `lib/dashboard/period.ts` (periods in Africa/Casablanca local dates), `lib/dashboard/metrics.ts` (occupancy, ADR, RevPAR, by source and by home, reviews; reuses `monthWeights` and `allocate` of the finances), `lib/dashboard/alerts.ts` (next arrival after a late cleaning). Server: `dashboardIndicators` and `lateCleanings` in `lib/server/admin/dashboard.ts` (aggregate queries: one join for the stays and their splits, `groupBy` for reviews); route `app/api/admin/dashboard/indicateurs/route.ts`. No migration.

---

## 1. Goals & scope

| Phase | Scope | Done when |
|---|---|---|
| **P0 – Foundation** | Repo, tooling, design tokens, UI primitives, layout shell (header, footer, mobile bottom nav) | Storybook-free primitives render in both breakpoints; CI green |
| **P1 – Homepage** | Category tabs, big search bar (destination / dates / guests popovers), carousel sections, SEO link grid, cookie modal | Visual parity with recon screenshots at 390 / 1440px |
| **P2 – Search** | `/s/[place]/homes`: results grid, filters modal, map with price pins, pagination | Searching from homepage yields filtered results + map |
| **P3 – Listing** | `/rooms/[id]`: photo mosaic + gallery, details, amenities, reviews, booking card with price breakdown | Can pick dates/guests and see a correct total |
| **P4 – Accounts** | Auth modal (email + OAuth), wishlists (Favoris), trips, booking creation | Logged-in user can save and book |
| **P5 – Hosting** (stretch) | Create/edit listing, calendar availability | – |

Out of scope: payments (mocked "Réserver" flow), messaging, real-time availability, Expériences/Services detail pages (tabs exist, show listing-like cards).

---

## 2. Stack

| Concern | Choice | Why |
|---|---|---|
| Framework | **Next.js 15 (App Router) + React 19 + TypeScript** | SSR/streaming like the original; Server Components keep listing pages fast |
| Styling | **Tailwind CSS v4** with tokens as CSS variables | Recon tokens map 1:1 to `@theme` vars; atomic CSS like Airbnb's Linaria output |
| UI primitives | **Radix UI** (Dialog, Popover, Tabs, DropdownMenu) | Accessible popovers/modals for search segments, menu, cookie dialog |
| Carousels | **Embla Carousel** | Snap scrolling with prev/next buttons, matches `content-scroller` |
| Date range | **react-day-picker v9** + `date-fns` (fr locale) | Two-month range calendar |
| Map | **MapLibre GL** + OpenStreetMap tiles (via `react-map-gl`) | Free; price-pin markers |
| Data | **PostgreSQL + Prisma** (SQLite for local dev) | Relational model fits listings/bookings/reviews |
| Server API | **Server Actions + Route Handlers** (`/api/*`), validated with **Zod** | No separate backend needed |
| Client state | URL search params (single source of truth for search) + **Zustand** for ephemeral UI (open popover, compact header) | Shareable URLs like `/s/Paris/homes?checkin=…` |
| Data fetching (client) | **TanStack Query** for autosuggest, map-bounds search, wishlist toggles | Caching/debouncing |
| Auth | **Auth.js (NextAuth v5)**: credentials + Google | P4 |
| Images | `next/image` + seed photos from Unsplash (license-safe), stored in `/public/seed` or S3-compatible bucket | No `muscache.com` hotlinking |
| i18n | **next-intl**, default `fr`, ready for `en` | Original is FR-first; currency formatting via `Intl.NumberFormat('fr-FR', {currency:'EUR'})` |
| Testing | **Vitest** + Testing Library (unit), **Playwright** (e2e + visual snapshots at 390/1440) | Chromium is preinstalled in the env |
| Quality | ESLint, Prettier, `tsc --noEmit`, GitHub Actions CI | |
| Package manager | **pnpm** | |

---

## 3. Repository layout

```
.
├── app/
│   ├── layout.tsx                 # <html lang="fr">, font, providers, CookieConsent
│   ├── (marketing)/
│   │   └── page.tsx               # Homepage (P1)
│   ├── s/[place]/homes/page.tsx   # Search results (P2)
│   ├── rooms/[id]/
│   │   ├── page.tsx               # Listing detail (P3)
│   │   └── photos/page.tsx        # Full gallery (intercepted modal route)
│   ├── wishlists/page.tsx         # Favoris (P4)
│   ├── trips/page.tsx             # Voyages (P4)
│   ├── help/… terms/…             # Static footer pages (MDX stubs)
│   └── api/
│       ├── autosuggest/route.ts   # GET ?q=   → places
│       ├── listings/route.ts      # GET search (bounds, dates, guests, filters)
│       ├── wishlists/route.ts     # POST/DELETE save toggle
│       └── auth/[...nextauth]/route.ts
├── components/
│   ├── ui/                        # Primitives: Button, IconButton, Pill, Chip, Avatar, Divider, Modal, Popover, Skeleton
│   ├── layout/                    # Header, CategoryTabs, UserMenu, Footer, MobileBottomNav, AppBanner
│   ├── search/                    # BigSearch, CompactSearch, DestinationField, DatesField, GuestsField, MobileSearchSheet
│   ├── listing/                   # ListingCard, ImageCarousel, SaveButton, Badge, PriceLine, Rating
│   ├── home/                      # CarouselSection, DestinationTile, ServiceTile, InspirationGrid
│   ├── results/                   # ResultsGrid, FiltersModal, ResultsMap, PricePin
│   └── room/                      # PhotoMosaic, HostSummary, Amenities, BookingCard, PriceBreakdown, Reviews
├── lib/
│   ├── db.ts                      # Prisma client singleton
│   ├── search/params.ts           # Zod schema ⇄ URLSearchParams (parse/serialize)
│   ├── search/query.ts            # Prisma query builder for listings search
│   ├── pricing.ts                 # nights × price + cleaning + service fee, pure + unit-tested
│   ├── format.ts                  # fr-FR currency/date/range ("8–10 janv.")
│   └── auth.ts
├── styles/
│   ├── tokens.css                 # Generated from docs/recon/design-tokens.json
│   └── globals.css
├── prisma/
│   ├── schema.prisma
│   └── seed.ts                    # ~300 fake listings across ~20 cities (faker fr)
├── scripts/
│   └── build-tokens.ts            # design-tokens.json → styles/tokens.css + Tailwind @theme
├── messages/fr.json, en.json      # next-intl strings
├── tests/
│   ├── unit/…
│   └── e2e/ home.spec.ts, search.spec.ts, room.spec.ts (+ visual snapshots)
└── docs/ recon/, architecture.md
```

---

## 4. Design system

`scripts/build-tokens.ts` turns the recon JSON into CSS variables, exposed to Tailwind v4 via `@theme`:

```css
@theme {
  --color-brand: #FF385C;          /* rausch */
  --color-brand-strong: #DA1249;   /* search button */
  --color-ink: #222222;            /* hof */
  --color-ink-muted: #6A6A6A;      /* foggy */
  --color-line: #DDDDDD;           /* deco */
  --color-surface-2: #F7F7F7;      /* faint */
  --color-error: #C13515; --color-success: #008A05; --color-link: #0D4DAA;
  --font-sans: "Inter Variable", -apple-system, BlinkMacSystemFont, Roboto, "Helvetica Neue", sans-serif;
  --radius-sm: 8px; --radius-md: 12px; --radius-lg: 16px; --radius-xl: 20px; --radius-pill: 32px;
  --shadow-e1: 0 0 0 1px rgb(0 0 0/.02), 0 2px 4px rgb(0 0 0/.16);
  --shadow-e3: 0 0 0 1px rgb(0 0 0/.02), 0 8px 24px rgb(0 0 0/.10);
  --shadow-popover: 0 6px 16px rgb(0 0 0/.12);
  --shadow-modal: 0 8px 28px rgb(0 0 0/.28);
  --ease-standard: cubic-bezier(.2,0,0,1); --ease-enter: cubic-bezier(.1,.9,.2,1);
  --breakpoint-md: 744px; --breakpoint-lg: 1128px; --breakpoint-xl: 1440px;
}
.bg-brand-gradient { background: linear-gradient(to right,#E61E4D,#E31C5F,#D70466); }
```

Type scale utilities: `text-12`, `text-13`, `text-14` (base, lh 20px), `text-16`, `text-18`, `text-22/26 semibold` (section titles), `text-26`, `text-32`.
Page gutter: `px-6 lg:px-10 xl:px-12` (24 → 40 → 48px); max content width 1760px.

Primitive contract (all in `components/ui`): forwardRef, `className` merge via `tailwind-merge`, variants via `cva`. Buttons: `primary` (brand gradient), `dark` (`#222`), `outline`, `ghost`, `icon-circle` (32/40/48px).

---

## 5. Data model (Prisma)

```prisma
model User {
  id        String   @id @default(cuid())
  name      String
  email     String   @unique
  image     String?
  isHost    Boolean  @default(false)
  listings  Listing[] @relation("HostListings")
  bookings  Booking[]
  reviews   Review[]
  wishlists Wishlist[]
  createdAt DateTime @default(now())
}

model Place {                      // cities / regions for autosuggest & SEO grid
  id        String  @id @default(cuid())
  slug      String  @unique        // "paris", "ile-de-re"
  name      String
  country   String
  lat       Float
  lng       Float
  tagline   String?                // "Pour la tour Eiffel"
  imageUrl  String
  listings  Listing[]
}

enum Category   { HOME EXPERIENCE SERVICE }
enum PropertyType { APARTMENT HOUSE VILLA CHALET COTTAGE HOTEL CABIN OTHER }

model Listing {
  id            String   @id @default(cuid())
  category      Category @default(HOME)
  type          PropertyType
  title         String              // "Appartement · Paris" is derived, not stored
  description   String
  placeId       String
  place         Place    @relation(fields: [placeId], references: [id])
  hostId        String
  host          User     @relation("HostListings", fields: [hostId], references: [id])
  lat           Float
  lng           Float
  maxGuests     Int
  bedrooms      Int
  beds          Int
  bathrooms     Float
  pricePerNight Int                 // cents EUR
  cleaningFee   Int      @default(0)
  isGuestFavorite Boolean @default(false)   // "Coup de cœur voyageurs" badge
  isProfessionalHost Boolean @default(false) // "Particulier" vs "Professionnel"
  ratingAvg     Float?               // denormalised, updated on review insert
  reviewCount   Int      @default(0)
  photos        Photo[]
  amenities     ListingAmenity[]
  bookings      Booking[]
  reviews       Review[]
  wishlistItems WishlistItem[]
  createdAt     DateTime @default(now())
  @@index([placeId]) @@index([lat, lng]) @@index([category, type])
}

model Photo     { id String @id @default(cuid()); listingId String; listing Listing @relation(fields:[listingId], references:[id], onDelete: Cascade); url String; alt String; position Int; @@index([listingId, position]) }
model Amenity   { id String @id; label String; icon String; group String; listings ListingAmenity[] }
model ListingAmenity { listingId String; amenityId String; listing Listing @relation(fields:[listingId], references:[id], onDelete: Cascade); amenity Amenity @relation(fields:[amenityId], references:[id]); @@id([listingId, amenityId]) }

enum BookingStatus { PENDING CONFIRMED CANCELLED }
model Booking {
  id        String   @id @default(cuid())
  listingId String
  listing   Listing  @relation(fields: [listingId], references: [id])
  guestId   String
  guest     User     @relation(fields: [guestId], references: [id])
  checkIn   DateTime @db.Date
  checkOut  DateTime @db.Date
  adults    Int
  children  Int      @default(0)
  infants   Int      @default(0)
  pets      Int      @default(0)
  totalCents Int
  status    BookingStatus @default(CONFIRMED)
  createdAt DateTime @default(now())
  @@index([listingId, checkIn, checkOut])
}

model Review    { id String @id @default(cuid()); listingId String; listing Listing @relation(fields:[listingId], references:[id], onDelete: Cascade); authorId String; author User @relation(fields:[authorId], references:[id]); rating Int; body String; createdAt DateTime @default(now()) }
model Wishlist  { id String @id @default(cuid()); userId String; user User @relation(fields:[userId], references:[id]); name String; items WishlistItem[] }
model WishlistItem { wishlistId String; listingId String; wishlist Wishlist @relation(fields:[wishlistId], references:[id], onDelete: Cascade); listing Listing @relation(fields:[listingId], references:[id], onDelete: Cascade); @@id([wishlistId, listingId]) }
```

Availability = no overlapping `CONFIRMED` booking: `NOT EXISTS (b.checkIn < :checkout AND b.checkOut > :checkin)`.

> The block above is the replica's original sketch; the current model is `prisma/schema.prisma`. Prices (Lot 2e): `Listing.priceCents` is the base price; `PriceRule` (+ `PriceRuleListing`) holds the organization's seasons and events; the pure engine `lib/pricing/engine.ts` turns them into per-night prices and a stay's minimum, for the quote, bookings, search and the back-office.

---

## 6. Routes & data flow

### Search params (one Zod schema, shared by server + client)
```
/s/{place}/homes?checkin=2026-01-08&checkout=2026-01-10&adults=2&children=0&infants=0&pets=0
               &price_min=&price_max=&type=apartment,house&bedrooms=&amenities=wifi,pool
               &ne_lat=&ne_lng=&sw_lat=&sw_lng=&cursor=
```
`lib/search/params.ts` exports `parseSearchParams(URLSearchParams) → SearchQuery` and `toSearchParams(SearchQuery)`. The URL is the state; components read via `useSearchParams` and write via `router.push`.

### Pages
| Route | Rendering | Data |
|---|---|---|
| `/` | Server Component, `revalidate: 3600` | `getHomeSections()` → destinations, services, 4–6 listing carousels (by place, "ce week-end", hotels, experiences). Sections stream with `<Suspense>` + card skeletons |
| `/s/[place]/homes` | Server Component, dynamic | First page of results server-rendered; map-bounds moves refetch via TanStack Query → `GET /api/listings` |
| `/rooms/[id]` | Server Component, `revalidate: 600`; booking card is a Client Component | `getListing(id)` + bookings for calendar disabled dates; price via `lib/pricing.ts` |
| `/rooms/[id]/photos` | Intercepting route `(.)photos` → modal gallery | – |
| `/wishlists`, `/trips` | Server, auth-gated | user-scoped queries |

### API (Route Handlers)
| Endpoint | Purpose |
|---|---|
| `GET /api/autosuggest?q=` | Places by prefix (ILIKE / unaccent); returns `{slug,name,country}`; debounced 150ms client-side |
| `GET /api/listings?…` | Same schema as page; returns `{items, nextCursor, total}`, ≤ 24 per page |
| `POST /api/wishlists/toggle` | `{listingId}` → optimistic heart toggle; 401 opens auth modal |
| Server Action `createBooking` | Re-validates availability + price server-side in a transaction |

---

## 7. Key components

**Header** (`layout/Header.tsx`, client): two states driven by scroll (`IntersectionObserver` on a sentinel): *expanded* (96px + BigSearch) → *compact* (80px, `CompactSearch` pill "N'importe où · Une semaine · Ajouter des voyageurs"). Clicking compact re-expands with overlay. Under 744px: `MobileSearchPill` + `CategoryChips`; `MobileBottomNav` fixed bottom.

**BigSearch** (`search/BigSearch.tsx`): `<form role="search" data-testid="big-search">` with three Radix `Popover` segments; the active segment gets white bg + shadow while the bar turns `#EBEBEB`. Submitting serialises to `/s/{slug}/homes?...`. Mobile: full-screen `MobileSearchSheet` with stacked accordion steps.

**ListingCard** (`listing/ListingCard.tsx`, Server Component shell + client `ImageCarousel` & `SaveButton`): props `{id, photos, typeLabel, placeName, dateRange?, hostKind, priceTotalCents | pricePerNightCents, rating?, reviewCount, badge?}`. Keeps recon test IDs: `card-container`, `listing-image`, `listing-card-title`, `listing-card-save-button`.

**CarouselSection** (`home/CarouselSection.tsx`): title (22/26 semibold) + prev/next 32px circles (Embla API), `data-testid="content-scroller"`; responsive slide widths: 2.3 (mobile) → 4 → 6 → 7 per view.

**BookingCard** (`room/BookingCard.tsx`): sticky on lg; dates + guests pickers reuse search components; `PriceBreakdown` from `lib/pricing.ts`; gradient "Réserver" CTA → `createBooking`.

---

## 8. Cross-cutting concerns

- **Page titles:** `components/layout/TitleFallback.tsx` keeps a fallback `<title>` last in `<head>` while a page's streamed title is on its way (client navigations, refreshes): never an untitled document.
- **Accessibility:** Radix gives focus traps/ARIA; carousels have labelled buttons; card link uses `aria-labelledby` on the title like the original; colour contrast checked (foggy `#6A6A6A` on white passes AA).
- **Performance budget:** LCP < 2.5s on homepage (first card image `priority`), JS < 200 KB gz on `/`. Images via `next/image` with `sizes` mirroring recon breakpoints (`(max-width:743px) 342px, (max-width:1127px) 216px, 250px`).
- **SEO:** `generateMetadata` per page, FR titles; inspiration grid gives internal links to `/s/{place}/homes`; sitemap from `Place` table.
- **Cookie consent:** first-visit Radix Dialog storing a `consent` cookie; analytics stubs only load after "Accepter tout".
- **Error/empty states:** route-level `error.tsx`/`not-found.tsx`; the "no carousels" fallback the recon observed (inspiration grid + footer only) is the homepage's degraded state when section queries fail.
- **Config/env:** `DATABASE_URL`, `AUTH_SECRET`, `AUTH_GOOGLE_ID/SECRET`, `NEXT_PUBLIC_MAP_STYLE_URL`. `.env.example` committed.

---

## 9. Testing & CI

- **Unit (Vitest):** `pricing.ts`, `format.ts` (fr date ranges like "8–10 janv.", "30 oct. – 1 nov."), `search/params.ts` round-trip, availability query.
- **Component:** BigSearch interactions, GuestsField counters (min/max rules: adults ≥ 1 when others > 0).
- **E2E (Playwright, Chromium at `/opt/pw-browsers`):** home → search → room → book happy path; wishlist toggle with auth redirect; visual snapshots of home at 390 & 1440 vs `docs/recon/screenshots` as a reference (manual review, not pixel-gated).
- **CI (GitHub Actions):** `pnpm i` → lint → typecheck → unit → `prisma migrate deploy` on SQLite → seed → build → e2e.

---

## 10. Build order (first milestones)

1. `pnpm create next-app`, Tailwind v4, ESLint/Prettier, Vitest, Playwright, CI workflow.
2. `scripts/build-tokens.ts` → `styles/tokens.css`; `components/ui` primitives.
3. Prisma schema + seed (Places with Unsplash images, 300 listings, reviews).
4. Layout shell: Header (static, expanded), Footer, MobileBottomNav.
5. Homepage sections with real seed data + ListingCard + CarouselSection.
6. BigSearch popovers + URL serialisation → stub `/s/[place]/homes` list.
7. Then P2 → P3 → P4 as in §1.

## 11. IP guardrails
Own name/logo, Inter (or similar) instead of Cereal, own icon set (Lucide) instead of Airbnb's 3D tab videos/illustrations, Unsplash/AI-generated imagery, own copy for legal pages. Recon screenshots stay in `docs/` as reference only and are never served by the app.

## Lot 11 — Quality and trust (Sigma)

- **Pure rules** in `lib/quality/` (unit-tested): `mandate.ts` (two mandate types; the commission comes from `Organization.defaultCommissionBps` / `remoteCommissionBps` or the home, never a constant; remote management gives the owner the cleaning fees; termination plan: notice, no fees, keeps the listing « au nom du propriétaire »), `approval.ts` (expense above the owner's threshold), `score.ts` (quality score and alert), `compliance.ts` + `certificate-pdf.ts` (certificate), `operations.ts` (stocks, maintenance dates, inspections, spot-check draw).
- **Server** in `lib/server/quality/` (every function takes the caller's `organizationId`; « introuvable » otherwise; audited): mandates, owner settings (bank account encrypted with `lib/secrets/access-codes.ts`, purpose `owner-bank-account`, rotated by `pnpm secrets:rotate`), approvals, inspections (photos under `inspections/<org>/<listing>/…`, served by `/media` to the organization's staff), stocks, maintenance, score, compliance, settings. Worker daily jobs: `mandate-terminations`, `preventive-maintenance`, `quality-scores`.
- **Tables** (migration `20261129090000_quality_and_mandates`, RLS policies like `20261128090000`): `management_mandates`, `owner_settings`, `inspection_rooms`, `inspections`, `inspection_checks`, `stock_items`, `maintenance_plans`, `quality_scores`; new columns on `expenses` (approval), `owner_documents` (`validUntil`, `addedByOwner`), `organizations` (Lot 11 parameters).
- **What « annonces et encaissements au nom du propriétaire » changes**: a flag of the mandate. Statements (`lib/finance/statement.ts`): the home's section says the owner collected the stays and the summary deducts what they collected (gross − platform fees), so the balance becomes Sigma's commission and cleaning, to invoice; earlier months' collections carry over. The journal (`financial_entries`) and the split are unchanged. At termination the owner keeps the platforms' listing and reviews (`ownerKeepsListing`). Accounting entries and invoicing to validate with the accountant.
- **Introductory commission (« offre propriétaires fondateurs »)**: `management_mandates.introCommissionBps` + `introEndsOn` (both or neither, typed per mandate by an associé; rate ≤ the mandate's commission, last day ≥ its start; `lib/quality/mandate.ts` `introProblem`). The split (`lib/finance/split.ts`, `SplitTerms.intro`) applies it by the rule that already puts a stay in months: allocation **NIGHTS** → night by night, a night up to `introEndsOn` included is at the introductory rate, later nights at the normal one; a stay across the end is cut in two bands in proportion to their nights (largest remainder for the rent and the base, commercial rounding of each band's commission, each band's commission and owner's share shared between the months of its own nights); allocation **CHECKOUT** → the whole stay follows its departure date (≤ `introEndsOn` = introductory rate). SUBLEASE: no commission, no offer. The terms are kept on `booking_finances` (`introCommissionBps`, `introEndsOn`, `months[].introNights`) like the commission: changing the mandate never recomputes existing splits (« Réappliquer les conditions du bien » does, and a closed month's difference is posted to the open month as an adjustment), so closed months and issued statements never change. The rate that applied is written on the stay's COMMISSION journal entry (`financial_entries.intro`), which is what statements read (`StayLine.intro`; PDF sentences `introSentence` / `introStayNote`; owner portal note). Migrations `20261205090000_intro_commission_and_approval_default`, `20261205090100_financial_entry_intro`.
- **Owner approval threshold**: `approvalThreshold(owner, organization)` in `lib/quality/approval.ts` — the owner's own `OwnerSettings.expenseApprovalThresholdCents` wins (0 included), else `Organization.expenseApprovalDefaultCents` (Qualité → Paramètres), else never asked.
- **Office des changes**: owner residency, account holder, bank, last 4 characters of the account and BIC on non-resident statements, with a certification line — format to validate with the bank.


## Lot 12 — Revenue management (Sigma)

- **Pure rules** in `lib/revenue/` (unit-tested, `tests/unit/revenue-rules.test.ts`): `rules.ts` — a free night's suggestion from its *reference price* (the engine's price without revenue prices), in a fixed order: one revenue event (the strongest), occupancy of the window around the night (home or organization, dashboard's rule `lib/dashboard/metrics.ts`), lead time (last minute / far future), isolated gap (discount + minimum stay lowered to the gap); percentages added, fixed amounts added, one rounding to the whole dirham, then clamp to [floor, ceiling]; `applyDailyCap` for the automatic mode (bounds win over the cap). `events-seed.ts`: provisional 2027 calendar (dates to check). `report.ts`: monthly RevPAR / ADR / occupancy, vs previous month and same month last year.
- **Engine**: a night's revenue price (`revenue_night_prices`) is read by `pricingRules` (`lib/server/pricing.ts`) as a FIXED event of that home and night, priority 101 (above Prix's 0–100), with `minNightsCap` (new optional field of `PricingRule`) for the lowered minimum stay; quote, booking, calendar, search (`bookableBetween`) all follow. `revenue: false` gives the reference prices.
- **Server** in `lib/server/revenue/`: `plan.ts` (read: suggestions of the managed homes), `apply.ts` (refresh PENDING suggestions, accept / reject / accept all, automatic mode, undo by batch; every price change journaled in `revenue_price_changes` and reported to the platforms via `recordNightPriceChanges`, subject `revenue:<listing>`, one line a night), `settings.ts`, `views.ts`, `job.ts` (worker daily job `revenue-management` at 05:40: suggestions then automatic mode; a home runs once a day — `lastAutoRunOn` claimed in the transaction).
- **Tables** (migrations `20261130090000_revenue_management`, `20261130090100_revenue_price_reminders`, RLS like `20261128090000`): `revenue_settings`, `revenue_listings`, `revenue_events`, `revenue_suggestions` (one PENDING per home and night), `revenue_night_prices`, `revenue_price_changes`. Pages: `/admin/revenus` (associés only). No external market data (V2-4).


## V2-2 — Partner portal (Sigma)

- **Role and link**: `Role.PARTNER` (migrations `20261206090000_partner_portal`, `20261206090100_partner_portal_rules`). A partner account is a member of one organization linked to one of its concierge partners: `users.partnerId`, composite foreign key `(partnerId, organizationId) → partners(id, organizationId)`, set exactly for PARTNER (`users_partner_check`). No public sign-up: an associé invites from the partner's page (`invitations.partnerId`, same composite key, `invitations_partner_check`), through the existing invitation flow (`lib/server/admin/users.ts createInvitation` with role PARTNER, link shared by `lib/server/admin/invitation-link.ts`, accepted on `/invitation/<token>`). Utilisateurs never gives the role (it would name no partner); a partner's access is removed by deactivation. 2FA optional (`/partenaire/securite`), as for owners. No new table: every new column is on a table already under RLS (`org_isolation`).
- **Access**: `checkAccess` reads `partnerId` (Better Auth additional field, never client input) and refuses a PARTNER without it; `requirePartnerPage` / `requirePartnerAction` (`lib/server/authz.ts`) return a `PartnerViewer { userId, organizationId, partnerId }`. Every query of `lib/server/partner/portal.ts` names both the organization (also enforced by RLS: the request is bound by `checkAccess`) and the partner; the requests shown are the partner's assigned ones (`sentAt` set), never a NEW one. Explicit selects: service, when, meeting point (the home's address), people, options, the guest's first name and note, the partner's price and its payment. Never the sale price, the margin, the guest's full name, e-mail or phone (unless an associé ticks `service_requests.guestPhoneShared` for that request), nor another partner's rows. `proxy.ts` gates `/partenaire` like `/admin` and `/proprietaire` (cookie presence only).
- **Flow**: « Transmettre via l'espace partenaire » = `markSent(…, "PORTAL")` (new `PartnerChannel.PORTAL`, never a preferred channel: `partners_preferred_channel_check`; needs an active partner account). Whatever the channel, the partner's accounts get an e-mail through `lib/notifications` with the link `/partenaire/demandes/<id>` (no guest contact, no organization price). The partner accepts (SENT_TO_PARTNER → CONFIRMED; a quote without price waits), refuses with a reason (→ REFUSED, `refusalReason`), confirms done (CONFIRMED → DONE). These go through `applyStatusMove` (`lib/server/concierge/requests.ts`), shared with the associés' status buttons: same timestamps, journal posting (`syncServiceFinance`), Lot 9b's stay adjustment; audited with the partner's account as actor (`service_request.partner_accepted|partner_refused|partner_done`, details `partnerId`, reference, reason length only). The partner's page in the back-office lists that activity (`recentAudit({ partnerId })`).
- **Statements and payment**: `lib/partner/statement.ts` (pure, unit-tested): a month's services DONE by service date, partner amounts in MAD centimes, total / paid / due; `lib/partner/statement-pdf.ts` draws the PDF with the owner statements' `Writer`, on request (`/partenaire/releves/<yyyy-MM>/pdf`, not stored). Payment to partners is only a mark: `service_requests.partnerPaidAt` / `partnerPaidById` (on DONE requests, `service_requests_partner_paid_check`), set per request or for a whole month by an associé (`lib/server/partner/admin.ts`), audited. No partner payment ledger and no disbursement entry in the journal (the partner cost is already posted as `SERVICE_PARTNER_COST` when DONE).
- **Languages**: `lib/i18n/partner/{fr,ar,en,es}.ts`, the owner portal's pattern (cookie `sigma_partner_lang` set by `/partenaire/langue`, else Accept-Language, else French; `lib/i18n/bidi.ts` formatting). Pages in `app/partenaire/`; frame `components/partner/PartnerFrame.tsx`. Back-office texts in `lib/i18n/staff` (`concierge.portal`).
- **Tests**: `tests/unit/partner-statement.test.ts`, `tests/unit/partner-i18n.test.ts`, `tests/integration/partner-portal.test.ts` (invitation, flow, statement, payment; isolation between partners, organizations, roles, and by RLS alone), `tests/e2e/partenaire.spec.ts` (assign → accept → done → seen by the associé; Arabic on a phone).

## V2-5 — Syndic de copropriété (Sigma)

- **Model** (migrations `20261207090000_syndic`, `20261207090100_syndic_rules`, `20261207090200_syndic_cascades`; RLS `org_isolation` on the 20 new tables): `coproprietes` (with every legal parameter as a column: calls per year, works fund rate, payment delay, reminder delays, quorum, notice, majority thresholds, transparency flags — defaults « à faire valider par un juriste », `lib/syndic/params.ts`), `copro_buildings`, `copro_lots`, `copro_owners` (council flag, `userId` → a COOWNER account), `copro_ownerships` (shares in basis points), `copro_keys` / `copro_tantiemes` (one GENERAL key per copropriété: partial unique index), `copro_budgets` / `copro_budget_lines`, `copro_calls` / `copro_call_items` (per lot and owner, `detail` per key), `copro_payments` (cancelled, never deleted), `copro_reminders`, `copro_invoices`, `copro_files` (lib/storage `syndic/<org>/<copro>/…`, SHA-256 checked), `copro_tickets` / `copro_ticket_events`, `copro_assemblies` / `copro_resolutions` (frozen `result`) / `copro_votes` (unique per resolution and lot; `copro_votes_immutable` and `copro_votes_window_check` triggers). Composite keys `(coproprieteId, organizationId)` and the `copro_links_check` trigger keep every row in its copropriété. **Strictly apart from the organization's finances**: nothing here is read by `financial_entries`, owner statements or dashboards. Details and rules: `docs/SYNDIC.md`.
- **Role**: `Role.COOWNER`. Invitations carry `coproOwnerId` (`invitations_coowner_check`), made from the copropriété (`lib/server/syndic/setup.ts giveCoownerAccess` → `createInvitation` + `shareInvitation`); acceptance links the copropriétaire (`lib/server/invitations.ts linkCoowner`); an existing COOWNER account with the same e-mail is linked directly (one account, several copropriétés). Utilisateurs never gives the role; changing a COOWNER's role unlinks it. `requireCoownerPage` / `requireCoownerAction` (`lib/server/authz.ts`); membership checked on every query (`lib/server/syndic/coowner.ts`: another copropriété is a 404). 2FA optional. `proxy.ts` gates `/copropriete`.
- **Pure rules** (`lib/syndic/`, unit-tested): `allocation.ts` (largest remainder at every level: periods, lots by tantièmes, owners by share; works fund; regularisation), `payments.ts` (oldest call first, advances, balances per owner and lot, collection rate), `reminders.ts` (level reached from the oldest unpaid due date), `votes.ts` (quorum, simple / absolute / qualified / double / unanimity, integer comparisons), `pdf.ts` (convocation, procès-verbal, reminder letter with the statements' `Writer`).
- **Server** `lib/server/syndic/`: `setup.ts`, `accounts.ts` (budgets, calls, year-end, payments, reminders + worker daily job `syndic-reminders` at 06:20 for copropriétés with automatic reminders, invoices, budget vs actual), `tickets.ts`, `assemblies.ts` (convene with the PDF attached to the e-mail — `Notification.attachments`, Brevo `attachment` —, vote, close), `dashboard.ts` (staff overview, copropriétaire transparency: impayés names only for the council / when allowed), `files.ts`. Every write audited (`syndic.*`, details `coproprieteId`; a vote: lot, resolution, choice, weight).
- **Pages**: `/admin/syndic` (associés: list, then per copropriété: overview, lots and tantièmes, copropriétaires, budget, calls, payments, invoices, tickets, assemblies, settings; PDFs and files routes) and `/admin/syndic/tickets` (associés; agents see the tickets assigned to them). Copropriétaires: `/copropriete` (dashboard, account, expenses with invoice files, tickets, assemblies with votes, convocation and PV PDFs, security, language). Languages: staff `lib/i18n/staff/syndic/{fr,ar,en}.ts` (namespace `syndic`), portal `lib/i18n/coowner/{fr,ar,en,es}.ts` (cookie `sigma_coowner_lang`).
- **V2 completion** (migrations `20261211090000_v2_completion`, `20261211090100_v2_completion_rules`; RLS on `copro_proxies`, `copro_ownership_periods`): **proxies** — `copro_proxies` (one active per lot and assembly; a copropriétaire or a named holder; never changed, only revoked), `copro_votes.proxyId`, triggers `copro_proxies_links_check` / `copro_votes_proxy_check`, limit `coproprietes.maxProxiesPerHolder` (« à faire valider »), pure helpers in `lib/syndic/votes.ts` (`proxyLimitReached`, tally `proxyLots` / `proxyWeight`), server in `assemblies.ts` (`giveProxy`, `giveProxyAsStaff`, `revokeProxy*`, `castProxyVoteAsStaff`), PV lists them; **sale of a lot** — `copro_ownerships.since` + `copro_ownership_periods`, `setup.ts recordSale`, calls go to the owners at their issue date (`ownersAt`), year-end regularisation pro rata temporis by days (`ownershipSegments`, `allocateByOwnershipDays`, `computeRegularisation({ segments })`; rule « à faire valider »); **accounting export** — `lib/syndic/export.ts` (pure CSV, fr / machine), `accounts.ts exportCoproAccounts`, route `/admin/syndic/[id]/export`, separate from `lib/finance/csv.ts`. Rules: `docs/SYNDIC.md` § 2, § 4.
- **Not done**: online payment of the charges (V2-1 covers bookings and services); legal validation of every parameter and rule (`docs/SYNDIC.md` § 6).
- **Tests**: `tests/unit/syndic-allocation.test.ts`, `syndic-payments.test.ts`, `syndic-votes.test.ts`, `coowner-i18n.test.ts`; `tests/integration/syndic.test.ts` (whole flow; isolation between copropriétés, copropriétaires, organizations, roles, and by RLS alone); `tests/e2e/syndic.spec.ts` (call issued → seen by the copropriétaire; two votes → closing → result; Arabic on a phone). V2 completion: `tests/unit/syndic-export.test.ts`, the proxies in `syndic-votes.test.ts`, the ownership periods in `syndic-allocation.test.ts`, `tests/integration/syndic-v2.test.ts`, `tests/e2e/v2-completion.spec.ts`.


## V2-6 — Services aux résidents (Sigma)

- **Who**: residents = the copropriétaires of the managed copropriétés (COOWNER accounts, `copro_owners`), for the lots they own (`copro_ownerships`) and — V2 completion — the **owners of the homes the organization manages** (OWNER accounts, owner portal `/proprietaire/services`), for their own homes. A request is at one place (`resident_requests_place_check`): a lot (`coproprieteId`, `lotId`, `coproOwnerId`) or a home (`listingId`, `ownerUserId`, trigger `resident_listing_owner_check`); `lib/server/resident/common.ts` `placeSelect` / `placeOf` read either and `ResidentScope` (`coownerScope`, `ownerScope`) confines a portal user to their own requests, so the same functions serve both portals. Remote monitoring (plans) stays copropriétaires-only.
- **Model** (migrations `20261208090000_resident_services` — tables, `LedgerKind.RESIDENT_SERVICE`, RLS `org_isolation` on the 5 new tables — and `20261208090100_resident_services_rules` — checks and triggers): `resident_offers` (the catalogue, organization parameters: kind MAINTENANCE / GAS / CLEANING / MONITORING, localized label, resident's price and the organization's cost in MAD centimes, cleaning duration, visits per month, the task's check-list), `resident_requests` (lot + copropriétaire + copropriété by composite keys, trigger `resident_owner_check`: the copropriétaire owns the lot; status NEW → QUOTED → ACCEPTED / DECLINED → SCHEDULED → DONE, CANCELLED; totals all null or sale = cost + margin, margin ≥ 0; day and window; partner; payment recorded by hand), `resident_quotes` (devis: JSON lines, totals, validity; one SENT per request), `resident_plans` (remote monitoring per apartment: visits per month and price per visit copied from the offer), `resident_files` (photos under `residents/<org>/<request>/…`). Organization parameters (`organizations.resident*`): notice, online-cancellation delay, devis validity, slots. `tasks.listingId` became optional: a task is at a home **or** at a resident's apartment (`tasks.residentRequestId`, `tasks_place_check`).
- **Pure rules** (`lib/resident/`, unit-tested in `tests/unit/resident-services.test.ts`): `quote.ts` (devis totals and margin in integer centimes, reusing the conciergerie's `marginOf` / `marginBps`; catalogue price × quantity; the editor's rows), `slots.ts` (slots, notice, cancellation delay in Marrakech time), `plan.ts` (when the next monitoring visit is due), `status.ts` (moves by kind, reference « RS-… »), `offers.ts` (localized texts, default check-lists), `report-pdf.ts` (intervention / visit report with the statements' `Writer`, photos as thumbnails).
- **Server** (`lib/server/resident/`): `requests.ts` (resident: ask — maintenance with photos, gas and cleaning priced and scheduled at once —, accept / decline a devis, cancel within the notice; associés: devis, schedule with an agent or a partner, cancel, mark a partner's job done, payment, notes), `tasks.ts` (the operations task of a request: created / moved / reassigned / cancelled; `residentTaskDone` is called by `completeLocked` in `lib/server/operations/tasks.ts`, so Mes tâches and Ma journée — online or offline — finish the request in the task's transaction), `plans.ts` (subscribe, end, `scheduleDueVisits`, worker daily job `resident-visits` at 06:35), `partner.ts` (the partner's jobs: confined to the organization and the partner, price = the devis' cost, never the sale price, the margin or the resident's contact; done with at least one photo), `views.ts` (what the resident, the staff, see), `report.ts`, `notify.ts` (e-mails through `lib/notifications`, in the request's language: received, devis, scheduled, done with the report PDF — « rapport de visite » for monitoring —, cancelled; associés told of new requests and answers; partner told of a job), `catalog.ts`, `files.ts`. Every write audited (`resident.*`).
- **Billing (separation)**: billed by the organization to the resident. When DONE, `syncResidentFinance` (`lib/finance/post.ts`) posts like a conciergerie request — `SERVICE_MARGIN` (the organization's revenue) and `SERVICE_PARTNER_COST` in the month of the service day, by difference, reversed if it ever leaves DONE — under the kind `RESIDENT_SERVICE`, with **no home and no owner** (`financial_entries_resident_check`): never in an owner's statement, never in the copropriété's accounts (`copro_*` are never written; tested).
- **Pages**: staff `/admin/services-residents` (associés: requests with filters, `[id]` devis editor / scheduling / payment / notes / report PDF, `suivis`, `catalogue`), texts `lib/i18n/staff/resident/{fr,ar,en}.ts`; resident `/copropriete/[id]/services` and `/[requestId]` (photo and report routes), texts `lib/i18n/coowner/services/{fr,ar,en,es}.ts`; partner `/partenaire/interventions/[id]` (+ photo route) and a section of `/partenaire`, texts `jobs` in `lib/i18n/partner/*`. Agents: the task in Mes tâches shows the resident and their phone; no breakdown report or access codes (no home). `/media` serves `residents/…` to the organization's staff.
- **Owners' billing** (`lib/server/resident/billing.ts`, `requests.ts setBilling`): per request an associé chooses `resident_requests.billing` — `DIRECT` (paid like a resident's) or `OWNER_STATEMENT`: when the job is DONE (task, partner or staff), `settleOnStatement` creates an `Expense` of the home (paid by the organization, `rebillToOwner`, amount = the sale price, `resident_requests.expenseId`) and runs the existing validation (`lib/server/finance/expenses.ts validateExpenseTx`): validated at once (posted `EXPENSE_REBILLED`, deducted from the owner's net, printed on the statement) or, above the owner's approval threshold (`lib/quality/approval.ts`), pending the owner's approval in their portal. The service's margin and cost stay under `RESIDENT_SERVICE` (no owner): the rebilled expense only moves the sale price out of what is due to the owner. A validated deduction is changed by reversing the expense; a draft (pending / refused) is removed when switching back to DIRECT. **Question for the accountant**: this presentation (margin as service revenue + rebilled expense as the means of payment) and the VAT on these services.
- **Partner statements**: `lib/server/partner/portal.ts statementRows` adds the partner's DONE `resident_requests` (the partner's price = the job's cost; `source: "RESIDENT"`), so statements, months and amounts due include them; `resident_requests.partnerPaidAt` is set by `markPartnerMonthPaid` with the conciergerie's requests.
- **Not done**: remote monitoring for owners of managed homes; online payment of a service from the owner portal; VAT on these services (accountant).
- **Tests**: `tests/unit/resident-services.test.ts`; `tests/integration/resident-services.test.ts` (whole flow, journal and separation from `copro_*`, isolation between residents, copropriétés, organizations, partners, roles, and by RLS alone); `tests/e2e/services-residents.spec.ts` (maintenance requested → devis → accepted → agent → report; Arabic on a phone). V2 completion: `tests/integration/owner-services.test.ts` (owner's request, deduction from the statement with and without approval, refusal, partner statement totals, isolation), `tests/unit/partner-statement.test.ts`, `tests/e2e/v2-completion.spec.ts`.


## V2-4 — Prix dynamique avancé (Sigma)

- **One price journal** (extends Lot 12's `revenue_price_changes`, migration `20261209090000_dynamic_pricing_direct_site` + `…090100_…_rules`): `target` NIGHT (a night's revenue price: `listingId`, `night`, before / after, live prices), LISTING (a home's `{ priceCents, minNights, cleaningFeeCents }` in `beforeData` / `afterData`, written by `updateAdminListing`), RULE (a season or event of Prix: `ruleId` plain id, snapshots = the audit's shape; created → no before, deleted → no after; written by `createPriceRule` / `updatePriceRule` / `deletePriceRule`); `origin` ACCEPTED, AUTO, UNDO, MANUAL, IMPORT; `reason` (typed by the associé — optional field « Raison du changement de prix » in Biens and Prix, required for manual night prices —, the suggestion's reasons, the tool's), `source` (« worker », the tool's name), `actorId`; `undoOfBatchId` on UNDO batches; `revenue_price_changes_target_check`.
- **Undo** (`lib/server/revenue/journal.ts undoBatch`, re-exported by `apply.ts`): a new UNDO batch restoring the before values (nights' revenue prices with their reminders; a home's base values with `recordListingPriceChange`; a rule through `restoreRule` in `lib/server/admin/prices.ts` — recreated with its id when deleted), the batch marked undone, audited. Refused (409 CHANGED_SINCE, « annulez d'abord cette modification plus récente ») when a LATER change of another batch, not undone and not itself an undo, touched the same thing: the same home and night (NIGHT), the same home's base values (LISTING), the same rule (RULE); then also when the current value differs from the batch's after value (safety net; snapshots compared with sorted keys — jsonb reorders them). Past nights are left. Manual night prices: `setManualNightPrices` (≤ 366 nights from today, within floor / ceiling when managed, reason required). Pages: `/admin/revenus/journal` (filters home / target / origin), the home's page (history + manual form), `components/revenue/JournalList.tsx`.
- **Market data** (`lib/market/`, pure, unit-tested `tests/unit/market.test.ts`): `csv.ts` (header aliases fr/en, `,` `;` tab, quoted cells, prices « 1 250,50 », days yyyy-mm-dd or dd/mm/yyyy, booked flag; a line without `ref` gets one from its neighbourhood, bedrooms and rank that night, so re-importing a file replaces its rows), `stats.ts` (median rounded half up, occupancy in bp, window ± days, summary by neighbourhood / bedrooms / month), `signal.ts` (`marketPull` = (median − price) × weight, half up), `provider.ts` (`MarketProvider` interface; `DisabledMarketProvider` by default; `HttpMarketProvider` only with `MARKET_PROVIDER=http` and an https `MARKET_HTTP_URL` — GET with neighbourhoods and dates, JSON array, each observation validated). **No scraping, ever.** Table `market_observations` (RLS `org_isolation`, unique `(organizationId, source, ref, date)`). Server `lib/server/market/` (import, fetch, clear, settings, overview), page `/admin/revenus/marche`.
- **Market signal in the suggestions**: `revenue_settings.marketWeightBps` (0 = off, default), `marketMinSamples` (3), `marketWindowDays` (3) — organization parameters (`marketParams`, kept out of `RevenueParams`). `planRevenue` reads the organization's observations of each managed home's neighbourhood (its place's slug) and bedrooms around each night; `suggestNight` applies it as step 5 (after event, occupancy, lead time, gap): price + pull, rounded to the whole dirham, reason `MARKET`, then floor / ceiling as always.
- **External pricing tool**: `organizations.pricingToolName`, `pricingToolTokenHash` (unique, lookup) / `pricingToolTokenEnc` (purpose `pricing-tool-token`, rotated by `pnpm secrets:rotate`) / `pricingToolTokenIssuedAt`; `revenue_listings.externalPricing` (needs the home under revenue management). `POST /api/pricing-import/<token>` (`lib/server/revenue/tool.ts`): token looked up by hash with `runAsSystem` then the request bound to its organization (like the inbound e-mail token), 20 bad tokens / client / 10 min and 60 imports / organization / 10 min → 429; JSON ≤ 512 KB, ≤ 2 000 lines; all lines checked first (home of the organization and handed to the tool, night today … +730 days, no duplicate, floor ≤ price ≤ ceiling, home's minimum stay ≤ minNights ≤ 60) → 422 with every line's error and nothing written; else one IMPORT batch (actor null, source = the tool's name) through `writeNights` (reminders to the platforms), audited. `planRevenue` and `runAutoPricing` skip `externalPricing` homes. Page `/admin/revenus/outil-externe`.
- **Tests**: `tests/unit/market.test.ts`; `tests/integration/dynamic-pricing.test.ts` (roles; journal and undo for nights, base price, rules, later-change refusal; CSV, statistics, signal within floor / ceiling, another organization's data ignored; tool: authentication, validation, journal, automation skipped, isolation, RLS alone through the route); e2e `tests/e2e/site-direct.spec.ts` (manual price undone from the journal).

## V2-3 — Site de réservation directe (Sigma)

- **Neighbourhood pages**: `/{locale}/quartiers/<place slug>` (`app/quartiers/[slug]`, public path in `lib/i18n/paths.ts` and the proxy's matcher), one per place where the public organization has a published home (`lib/server/neighbourhoods.ts`; unknown or empty → 404). Text: the staff's `neighbourhood_pages.texts` `{ <locale>: { intro, body } }` (`lib/site/neighbourhood.ts`), else the site's generic wording in that language (`pages.neighbourhood`, 7 catalogs) — never another language's text. Metadata through `publicMetadata` (canonical per language, hreflang × 7 + x-default). Staff: `/admin/site/quartiers` (new section `/admin/site` « Site direct », associés). The listing page links to its neighbourhood.
- **Sitemap and robots**: `app/sitemap.ts` (`lib/site/seo.ts sitemapEntries`: every public path — home, lists, help, neighbourhood pages and searches, published homes — in the seven languages, each with its alternates and x-default; request time), `app/robots.ts` (team space, portals, private guest pages, guides, API, media excluded; sitemap URL).
- **Structured data**: the listing page embeds `application/ld+json` (`listingJsonLd`: LodgingBusiness with an Accommodation, the neighbourhood's coordinates only, capacity, amenities, base price in MAD, the site's rating; brand = the organization's name; `jsonLdText` escapes `<`, `>`, `&`).
- **Promo codes** (`lib/promo/`, pure, unit-tested `tests/unit/promo.test.ts`): a percentage (half up to the centime) or a fixed amount **off the nights only**, never more than the nights, never the cleaning fee, never the taxe de séjour (its own rule, unchanged); conditions in order: active, dates (booking day in Marrakech), homes, minimum nights, max uses (confirmed bookings), once per guest account. Tables `promo_codes`, `promo_code_listings`, `promo_redemptions` (RLS `org_isolation`, composite keys to the organization's homes and bookings, `promo_codes_check`), `bookings.discountCents` (`bookings_discount_check`: DIRECT only). The request page (`?promo=`) shows the line and the lowered totals (`staySummary(discountCents)`), `ConfirmRequest` sends `promoCode`; `createBooking` evaluates it again with the code's row locked (`FOR UPDATE`), stores `totalCents` = Σ nights − discount + cleaning + service and the redemption, audited (`promo.redeemed`); refusals are AppError codes `PROMO_*`, translated in `ui.errors`. A cancelled booking frees its use. Finances split the booking's total as usual (the discount lowers the owner's base — to confirm with the accountant). Staff: `/admin/site/codes-promo` (fr / ar / en, `lib/i18n/staff/direct/`), a used code can only be turned off; every write audited.
- **Guide sent on confirmation**: `lib/server/guide/send.ts sendGuideOnBooking` after a site booking (`POST /api/bookings`) and a direct booking typed by the team: the stay's guide link (`stayGuideLink`, issued if none, never re-issued after a revocation) e-mailed through `lib/notifications` in `bookings.guestLocale` (`guideMail` in `lib/i18n/messages/*`), no access code; audited (`guide.sent_on_booking`, delivered or not); never fails the booking.
- **Central calendar**: the site's quote and booking already read every CONFIRMED booking of any source (`availableAround`, `bookings_no_overlap`); `tests/integration/direct-site.test.ts` checks that nights imported from a platform's iCal feed refuse a direct booking.
- **Online payment**: V2-1 below (simulated provider; CMI and the international link still to plug).

## V2-1 — Paiement en ligne (Sigma)

Built with a **simulated** provider; no real provider is chosen or integrated. Detail and what remains: `docs/PAIEMENTS.md`.

- **Adapter** (`lib/payments/`, pure): `PaymentProvider` (createPayment → hosted-page URL, verifyCallback = origin +
  signature + parse, acknowledge, refund, fetchStatus); `disabled` (default: V1 flow unchanged), `simulated` (page
  `/paiement/simulation`, signed parameters, HMAC-signed server-to-server callback, per-environment secret, refused in
  production unless `PAYMENTS_ALLOW_SIMULATED=1`), `cmi.ts` / `international.ts` stubs. Chosen by `PAYMENTS_PROVIDER`;
  per-organization parameters in `payment_settings` (deposit %, balance due days, require payment for confirmation,
  services / residents on, provider fee, currencies shown, cancellation policies and tiers, receipt prefix and counter)
  and per-home `listings.paymentMode` / `cancellationPolicy`.
- **Money rules** (`lib/payments/amounts.ts`, `cancellation.ts`): MAD centimes, lot 6 rounding; deposit / balance /
  due now; provider fee; refund by policy tiers (keep ≤ paid). Tourist tax not collected online.
- **Server** (`lib/server/payments/`): checkout (booking with a `draft` when payment confirms it, balance, conciergerie
  request from the guide, resident request from the portal), callback (event recorded once per (provider, eventId),
  payment row locked, amount/currency checked, receipt number, request marked paid ONLINE, journal), booking finalized
  from the draft (`bookStayInTx` with the paid snapshot; dates taken → full automatic refund), refunds (associé,
  guest cancellation by policy → kept part becomes the cancelled stay's gross), receipts (PDF + e-mail in the payer's
  language), views (list, detail, reconciliation, « Mes séjours », return page), worker job `payments` (10 min).
- **Journal**: kinds `PAYMENT` / `PAYMENT_REFUND`, accounts `PAYMENT_RECEIVED` / `PAYMENT_FEE` / `PAYMENT_REFUNDED`
  (`syncPaymentFinance`, posting by difference, `financial_entries_payment_check`: never an owner); `PAYMENT_FEE`
  lowers Sigma's result. Reconciliation (`lib/payments/reconcile.ts`): payments vs journal, bookings vs due, rejected
  callbacks.
- **UI**: tunnel payment step and return page (7 guest languages, `lib/i18n/site`), « Mes séjours » paid / due / pay the
  balance / receipts, guide « Payer en ligne » and e-mails (`lib/i18n/messages`), copropriétaire pay button
  (`lib/i18n/coowner/services`), staff « Paiements » (fr/ar/en, `lib/i18n/staff/payments`, associés only).
- **Security**: RLS on the 5 tables; callback origin + signature + amount checks; idempotency; rate limits on
  checkout (per guest) and callbacks (per address); return key 256 bits (hash stored); balance link HMAC.
- **Tests**: `tests/unit/payments.test.ts`, `tests/integration/payments.test.ts`, `tests/e2e/paiements.spec.ts`.

## V2 completion — languages of documents, promo commission base, one account = one role (Sigma)

- **Documents in the recipient's language** (`lib/i18n/documents/{fr,ar,en,es}.ts`, typed catalogs with the same keys, unit-tested in `tests/unit/documents-i18n.test.ts`): the e-mails to partners (request transmitted, job given) and to copropriétaires (convocation, call notice, reminder, access), and the PDFs (partner statement, convocation, procès-verbal, reminder letter, resident / owner report). The language is the one the account last chose in its portal — `users.portalLocale`, written by the three `/langue` routes next to their cookie (`lib/server/portal-locale.ts`) —, else `copro_owners.locale` (typed by the team), else the request's (`resident_requests.locale`), else French. E-mails to the team stay French.
- **Arabic PDFs**: the PDFs of these documents are printed in Arabic too. `lib/pdf/fonts.ts pdfWriter(doc, locale)` gives the statements' `Writer` with, for `ar`, the Cairo font (SIL OFL, `lib/pdf/fonts/`, embedded as a subset through `@pdf-lib/fontkit`) next to Helvetica; the writer then mirrors every text box on the page's axis and draws a mixed line run by run (`lib/pdf/bidi.ts`: Arabic right to left, amounts, dates and Latin names left to right, brackets mirrored — a small subset of the Unicode bidirectional algorithm, unit-tested in `tests/unit/pdf-bidi.test.ts`). pdf-lib applies glyph substitutions but not glyph positioning: a font that places dots by positioning (Noto Naskh, Amiri) comes out broken, hence Cairo. The fonts are read from the disk (`outputFileTracingIncludes` ships them with the standalone server). Not in Arabic: the owner statement, the payment receipt and the compliance certificate (not handled by `pdfWriter` yet). Arabic wording to be proofread by a native speaker.
- **Team's validation messages**: the `text()` helpers of `lib/server/syndic` and `lib/server/resident` throw « Libellé : 1 à 160 caractères. »; `staffErrorText` now falls back to `lib/i18n/staff/fields.ts knownFieldErrorText` (label and rule both known, never half translated) after the fixed messages and the templates; the messages built with values (keys, notice, proxies limit) are in `errors/templates.ts`.
- **Promo code and commission** (`lib/finance/split.ts`): `organizations.financePromoBase` (`AFTER_DISCOUNT` default = the behaviour before the parameter; `BEFORE_DISCOUNT` adds `bookings.discountCents` back to the commission base, the commission still capped by the rent) — kept on each split with the other terms (`booking_finances.promoBase`), so it changes existing bookings only through « Réappliquer les conditions du bien ». Finances → Paramètres. Tests: `tests/unit/finance-split.test.ts`, `tests/integration/owner-services.test.ts`. **A question for the accountant** (who bears a promo discount).
- **One account = one role** (known limit, not redesigned): `users.email` is unique and `users.role` single; a person with two roles (owner of a managed home and copropriétaire, associé and owner…) uses one e-mail address per role. Stated on the invitation page (Utilisateurs → Inviter) and on the syndic's Copropriétaires tab; `docs/SYNDIC.md` § 1.

