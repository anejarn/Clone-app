import { fill, staffDateTime, staffMessages, type StaffLocale } from "@/lib/i18n/staff";
import type { RunView } from "@/lib/server/channels/conflicts";

/** The sync journal (Lot 7): one row per read of a feed, in the member's language. Server component. */
export function SyncJournal({ runs, showListing, locale = "fr" }: { runs: RunView[]; showListing: boolean; locale?: StaffLocale }) {
  const st = staffMessages(locale);
  const s = st.sync;
  const j = s.journal;
  if (!runs.length) return <p className="rounded-lg border border-line bg-white p-4 text-ink-muted">{j.none}</p>;
  return (
    <div className="overflow-x-auto rounded-lg border border-line bg-white">
      <table className="w-full min-w-[640px] text-start text-body" data-testid="sync-journal">
        <thead className="border-b border-line text-caption text-ink-muted">
          <tr>
            <th className="px-3 py-2 text-start font-semibold">{j.time}</th>
            {showListing && <th className="px-3 py-2 text-start font-semibold">{j.listing}</th>}
            <th className="px-3 py-2 text-start font-semibold">{j.platform}</th>
            <th className="px-3 py-2 text-start font-semibold">{j.result}</th>
            <th className="px-3 py-2 text-start font-semibold">{j.events}</th>
            <th className="px-3 py-2 text-start font-semibold">{j.changes}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {runs.map((r) => (
            <tr key={r.id}>
              <td className="px-3 py-2 whitespace-nowrap">
                {staffDateTime(r.startedAt, locale)}
                <span className="block text-caption text-ink-muted">{s.trigger[r.trigger]}</span>
              </td>
              {showListing && <td className="px-3 py-2">{r.listingTitle}</td>}
              <td className="px-3 py-2">{st.bookings.source[r.source]}</td>
              <td className={`px-3 py-2 ${r.outcome === "ERROR" ? "text-error" : ""}`}>
                {r.outcome ? s.outcome[r.outcome] : j.running}
                {r.httpStatus ? ` · HTTP ${r.httpStatus}` : ""}
                {r.errorMessage && <span className="block text-caption">{r.errorMessage}</span>}
              </td>
              <td className="px-3 py-2">{r.eventsSeen}</td>
              <td className="px-3 py-2 text-caption">
                {fill(j.counts, { created: r.created, updated: r.updated, cancelled: r.cancelled })}
                <span className={r.conflicts ? "font-semibold text-error" : ""}>{fill(j.conflicts, { n: r.conflicts })}</span>
                {fill(j.ignored, { n: r.ignored })}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
