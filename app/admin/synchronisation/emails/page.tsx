import Link from "next/link";
import { Suspense } from "react";
import { AdminPage, AdminPageFallback } from "@/components/admin/AdminPage";
import { DropEmailForm, EmailQueueActions, InboundAddressActions } from "@/components/admin/channels/EmailForms";
import { SyncTabs } from "@/components/admin/channels/SyncTabs";
import { amountValue } from "@/lib/admin/booking-form";
import { PLATFORM_SOURCES } from "@/lib/admin/booking-sources";
import { emailResultText } from "@/lib/admin/emails";
import { fill, staffDate, staffDateTime, staffMessages, type StaffLocale, type StaffMessages } from "@/lib/i18n/staff";
import { isolate } from "@/lib/i18n/staff/text";
import { requireAdminPage } from "@/lib/server/authz";
import { syncAlerts } from "@/lib/server/channels/conflicts";
import { inboundAddress } from "@/lib/server/channels/email/address";
import { INBOUND_EMAIL_RETENTION_DAYS } from "@/lib/server/channels/email/purge";
import { listInboundEmails, queueListingOptions, type InboundEmailView, type QueueFilter } from "@/lib/server/channels/email/queue";
import { publicOrigin } from "@/lib/server/guide/share";
import { staffTitle } from "@/lib/server/staff-metadata";

export const generateMetadata = staffTitle("E-mails de réservation");

/**
 * Synchronisation → E-mails à traiter (ADMIN, Lot 7b): the organization's receiving address (for the receiving service,
 * to be chosen), « Déposer un e-mail », the messages waiting for an associé and those already handled.
 */
export default function Page({ searchParams }: PageProps<"/admin/synchronisation/emails">) {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <Content searchParams={searchParams} />
    </Suspense>
  );
}

const FILTERS: { key: QueueFilter & ("PENDING" | "PROCESSED" | "IGNORED"); param: string }[] = [
  { key: "PENDING", param: "" },
  { key: "PROCESSED", param: "traites" },
  { key: "IGNORED", param: "ignores" },
];

async function Content({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { organizationId, user } = await requireAdminPage("/admin/synchronisation");
  const locale = user.locale ?? "fr";
  const st = staffMessages(locale);
  const s = st.sync;
  const x = s.emails;
  const vue = (await searchParams).vue;
  const filter = FILTERS.find((f) => f.param === (typeof vue === "string" ? vue : ""))?.key ?? "PENDING";
  const [alerts, address, emails, listings] = await Promise.all([
    syncAlerts(organizationId),
    inboundAddress(organizationId, await publicOrigin()),
    listInboundEmails(organizationId, filter),
    queueListingOptions(organizationId),
  ]);
  return (
    <AdminPage title={st.titles["E-mails de réservation"]} intro={x.intro} locale={locale}>
      <SyncTabs current="emails" alerts={alerts} t={s.tabs} />
      <div className="space-y-6">
        <section className="rounded-lg border border-line bg-white p-4 md:p-6" aria-labelledby="address-title">
          <h2 id="address-title" className="text-title-s font-semibold">
            {x.address}
          </h2>
          <p className="mt-1 text-ink-muted">
            <strong>{x.notChosen}</strong>
            {fill(x.addressHelp, { days: INBOUND_EMAIL_RETENTION_DAYS })}
          </p>
          <div className="mt-3">
            <InboundAddressActions url={address.url} t={s.emailForms} />
            {address.issuedAt && <p className="mt-2 text-caption text-ink-muted">{fill(x.createdOn, { date: staffDateTime(address.issuedAt, locale) })}</p>}
          </div>
        </section>

        <DropEmailForm t={s.emailForms} />

        <section aria-labelledby="queue-title">
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="queue-title" className="text-title-s font-semibold">
              {x.titles[filter === "PENDING" || filter === "PROCESSED" ? filter : "IGNORED"]}
            </h2>
            <nav aria-label={x.filterLabel} className="flex gap-3 text-caption font-semibold">
              {FILTERS.map((f) => (
                <Link key={f.key} href={f.param ? `?vue=${f.param}` : "?"} aria-current={f.key === filter ? "page" : undefined} className={f.key === filter ? "underline underline-offset-4" : "text-ink-muted hover:text-ink"}>
                  {x.filters[f.key]}
                </Link>
              ))}
            </nav>
          </div>
          {emails.length === 0 ? (
            <p className="rounded-lg border border-line bg-white p-4 text-ink-muted" data-testid="no-emails">
              {filter === "PENDING" ? x.nonePending : x.none}
            </p>
          ) : (
            <ul className="space-y-3" data-testid="email-list">
              {emails.map((e) => (
                <EmailItem key={e.id} e={e} listings={listings} t={st} locale={locale} />
              ))}
            </ul>
          )}
        </section>
      </div>
    </AdminPage>
  );
}

function EmailItem({ e, listings, t, locale }: { e: InboundEmailView; listings: { id: string; title: string }[]; t: StaffMessages; locale: StaffLocale }) {
  const s = t.sync;
  const x = s.emails;
  const src = t.bookings.source;
  const day = (v: string | null) => (v ? staffDate(new Date(`${v}T00:00:00Z`), locale) : "?");
  const d = e.details;
  const pending = e.status === "PENDING";
  const amount = d?.amount
    ? `${isolate(`${(d.amount.cents / 100).toLocaleString(locale === "en" ? "en-GB" : "fr-FR", { minimumFractionDigits: 2 })} ${d.amount.currency}`, locale)} (${d.amount.kind === "PAYOUT" ? x.payout : x.paidByGuest})`
    : null;
  return (
    <li className={`rounded-lg bg-white p-4 md:p-5 ${pending ? "border-2 border-[#8a5a00]" : "border border-line"}`} data-testid="inbound-email" data-status={e.status}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="font-semibold">
          {e.source ? src[e.source] : x.unknownPlatform} · {s.emailKind[e.kind]}
          {e.externalRef && fill(x.ref, { ref: isolate(e.externalRef, locale) })}
        </p>
        <p className="text-caption text-ink-muted">
          {fill(x.received, { status: s.emailStatus[e.status], date: staffDateTime(e.receivedAt, locale) })}
          {e.via === "MANUAL" ? x.dropped : ""}
        </p>
      </div>
      {d?.subject && <p className="mt-1 break-words">« {d.subject} »</p>}
      <dl className="mt-2 grid gap-x-6 gap-y-1 text-caption sm:grid-cols-2">
        <div>
          <dt className="inline text-ink-muted">{x.stay}</dt>
          <dd className="inline">{e.checkIn || e.checkOut ? fill(x.stayDates, { from: day(e.checkIn), to: day(e.checkOut) }) : x.noDates}</dd>
        </div>
        <div>
          <dt className="inline text-ink-muted">{x.listing}</dt>
          <dd className="inline">{e.listingTitle ?? (d?.listing.name ? fill(x.unrecognized, { name: d.listing.name }) : x.notGiven)}</dd>
        </div>
        {d?.guestName && (
          <div>
            <dt className="inline text-ink-muted">{x.guest}</dt>
            <dd className="inline">
              {d.guestName}
              {d.adults ? `${fill(x.adults, { n: d.adults })}${d.children ? fill(x.children, { n: d.children }) : ""}` : ""}
            </dd>
          </div>
        )}
        {amount && (
          <div>
            <dt className="inline text-ink-muted">{x.amount}</dt>
            <dd className="inline">{amount}</dd>
          </div>
        )}
        <div>
          <dt className="inline text-ink-muted">{x.sender}</dt>
          <dd className="inline">
            {e.senderDomain ?? "?"}
            {d?.forwarded ? x.forwarded : ""}
          </dd>
        </div>
      </dl>
      <p className={`mt-2 font-medium ${pending ? "text-[#5c3c00]" : ""}`}>
        {pending ? fill(x.toHandle, { reason: (s.emailReason as Record<string, string>)[e.reason ?? ""] ?? x.toCheck }) : emailResultText(e, s)}
        {e.bookingId && (
          <>
            {" "}
            <Link href={`/admin/reservations/${e.bookingId}`} className="underline underline-offset-2">
              {x.seeBooking}
            </Link>
          </>
        )}
        {e.conflictId && (
          <>
            {" "}
            <Link href="/admin/synchronisation/conflits" className="underline underline-offset-2">
              {x.seeConflict}
            </Link>
          </>
        )}
      </p>
      {d?.excerpt && (
        <details className="mt-2">
          <summary className="cursor-pointer text-caption font-semibold">{x.text}</summary>
          <pre className="mt-2 max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-sm bg-surface-2 p-3 text-caption">{d.excerpt}</pre>
        </details>
      )}
      {!d && e.purged && <p className="mt-2 text-caption text-ink-muted">{x.purged}</p>}
      {pending && (
        <EmailQueueActions
          emailId={e.id}
          listings={listings}
          candidates={d?.candidates ?? []}
          canRemember={!!e.source && !!(d?.listing.platformId || d?.listing.name)}
          sources={PLATFORM_SOURCES.map((p) => ({ value: p, label: src[p] }))}
          t={s.emailForms}
          defaults={{
            listingId: e.listingId ?? (d?.candidates?.length === 1 ? d.candidates[0] : ""),
            source: e.source ?? "",
            externalRef: e.externalRef ?? "",
            checkIn: e.checkIn ?? "",
            checkOut: e.checkOut ?? "",
            guestName: d?.guestName ?? "",
            adults: String(d?.adults ?? 1),
            children: String(d?.children ?? 0),
            total: d?.amount?.currency === "MAD" ? amountValue(d.amount.cents) : "",
          }}
        />
      )}
    </li>
  );
}
