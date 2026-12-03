import { fill, staffDateTime, type StaffLocale, type StaffMessages } from "@/lib/i18n/staff";
import { distanceText, isOnSite } from "@/lib/operations/geo";
import type { PatrolScanView } from "@/lib/server/syndic/patrols";
import { tableClass, td, th } from "./SyndicTabs";

/** The journal of passages: when, where, who (with their phone), the position's verdict and the guard's remark. */
export function PatrolJournal({ rows, t, locale, showGuard = true, showCopro = false }: { rows: PatrolScanView[]; t: StaffMessages["syndic"]["rounds"]; locale: StaffLocale; showGuard?: boolean; showCopro?: boolean }) {
  if (!rows.length) return <p className="text-ink-muted">{t.noScans}</p>;
  return (
    <div className="overflow-x-auto">
      <table className={tableClass} data-testid="patrol-journal">
        <thead>
          <tr>
            <th className={th}>{t.colWhen}</th>
            <th className={th}>{t.colPoint}</th>
            {showGuard && <th className={th}>{t.colGuard}</th>}
            <th className={th}>{t.colPosition}</th>
            <th className={th}>{t.colNote}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const d = r.position?.distanceM ?? null;
            const away = r.position !== null && d !== null && !isOnSite(d, r.position.accuracyM);
            return (
              <tr key={r.id} className="border-t border-line" data-testid="patrol-row">
                <td className={td}>
                  <bdi>{staffDateTime(new Date(r.at), locale)}</bdi>
                </td>
                <td className={td}>
                  {r.pointName}
                  {showCopro && <span className="text-ink-muted"> · {r.coproName}</span>}
                </td>
                {showGuard && (
                  <td className={td}>
                    {r.guard.name}
                    {r.guard.phone && (
                      <>
                        {" · "}
                        <a href={`tel:${r.guard.phone.replace(/\s/g, "")}`} className="underline underline-offset-2">
                          <bdi>{r.guard.phone}</bdi>
                        </a>
                      </>
                    )}
                  </td>
                )}
                <td className={`${td} ${away ? "font-semibold text-error" : ""}`} data-presence={r.position ? (away ? "away" : "on-site") : "none"}>
                  {r.position ? (
                    <>
                      {d === null ? t.located : fill(away ? t.away : t.onSite, { distance: distanceText(d) })}
                      {" · "}
                      <a href={`https://www.openstreetmap.org/?mlat=${r.position.lat}&mlon=${r.position.lng}#map=18/${r.position.lat}/${r.position.lng}`} target="_blank" rel="noreferrer" className="underline underline-offset-2">
                        {t.map}
                      </a>
                    </>
                  ) : (
                    <span className="text-ink-muted">{t.noPosition}</span>
                  )}
                </td>
                <td className={td}>{r.note}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
