import { CircleAlert, CircleCheck, CircleMinus, TriangleAlert } from "lucide-react";
import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { Header } from "@/components/layout/Header";
import { formatDateTime } from "@/lib/format";
import { checkHealth, type CheckStatus, type HealthReport } from "@/lib/server/health";

/**
 * /etat: the public status page (« Avant la mise en ligne »). Plain states of the services, nothing internal: no ages,
 * no counts, no error messages (GET /api/health gives the monitor its details, still without personal data).
 */

export const metadata: Metadata = { title: "État du service", robots: { index: false, follow: false } };

export const instant = false;

type Service = { name: string; detail: string; status: CheckStatus };

function services(r: HealthReport): Service[] {
  const { database, migrations, worker, ical, inboundEmail } = r.checks;
  const worst = (...s: CheckStatus[]): CheckStatus => (s.includes("down") ? "down" : s.includes("degraded") ? "degraded" : "ok");
  const list: Service[] = [
    { name: "Site et réservations", detail: "Consultation des logements, demandes de réservation, espace équipe et propriétaires.", status: worst(database.status, migrations.status) },
    { name: "Synchronisation des calendriers", detail: "Échange des disponibilités avec les plateformes de réservation.", status: database.status === "down" ? "down" : worst(worker.status === "down" ? "down" : "ok", ical.status) },
    { name: "Tâches automatiques", detail: "Messages aux voyageurs, rappels et alertes.", status: database.status === "down" ? "down" : worker.status },
  ];
  if (inboundEmail.status !== "not_configured") list.push({ name: "Lecture des e-mails de réservation", detail: "Réception des confirmations envoyées par les plateformes.", status: inboundEmail.status });
  return list;
}

const LABEL: Record<CheckStatus, string> = { ok: "Opérationnel", degraded: "Perturbé", down: "Interrompu", not_configured: "Non activé" };
const ICON = { ok: CircleCheck, degraded: TriangleAlert, down: CircleAlert, not_configured: CircleMinus };
const TONE: Record<CheckStatus, string> = { ok: "text-success", degraded: "text-ink", down: "text-error", not_configured: "text-ink-muted" };
const SUMMARY: Record<HealthReport["status"], string> = {
  ok: "Tous les services fonctionnent normalement.",
  degraded: "Certains services sont ralentis. L'équipe est prévenue.",
  down: "Un service est interrompu. L'équipe est prévenue et intervient.",
};

export default function Page() {
  return (
    <>
      <Header variant="compact" />
      <main className="gutter mx-auto max-w-[640px] py-10 md:py-12">
        <h1 className="font-display text-title font-semibold">État du service</h1>
        <Suspense fallback={<p className="mt-6 text-ink-muted">Vérification en cours…</p>}>
          <Status />
        </Suspense>
      </main>
    </>
  );
}

async function Status() {
  await connection();
  const report = await checkHealth();
  return (
    <>
      <p className="mt-3 text-ink-muted" role="status">
        {SUMMARY[report.status]}
      </p>
      <ul className="mt-6 divide-y divide-line rounded-lg border border-line bg-white">
        {services(report).map((s) => {
          const Icon = ICON[s.status];
          return (
            <li key={s.name} className="flex items-start justify-between gap-4 p-4">
              <div>
                <h2 className="font-semibold">{s.name}</h2>
                <p className="text-sm text-ink-muted">{s.detail}</p>
              </div>
              <span className={`flex shrink-0 items-center gap-1.5 text-sm font-semibold ${TONE[s.status]}`}>
                <Icon className="size-5" aria-hidden="true" />
                {LABEL[s.status]}
              </span>
            </li>
          );
        })}
      </ul>
      <p className="mt-4 text-sm text-ink-muted">Dernière vérification le {formatDateTime(new Date(report.checkedAt))} (heure de Marrakech).</p>
    </>
  );
}
