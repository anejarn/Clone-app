import { connection } from "next/server";
import { checkHealth } from "@/lib/server/health";

/**
 * GET /api/health (also HEAD): the service's health for an uptime monitor (docs/DEPLOIEMENT.md, « Surveillance »).
 * 200 when ok or degraded (iCal feeds or booking e-mails late), 503 when down (database, migrations or worker).
 * Body: { status, checkedAt, checks } — aggregates only, no personal data, no error details. Never cached.
 */

const headers = { "Cache-Control": "no-store, max-age=0", "X-Robots-Tag": "noindex, nofollow" };

export async function GET() {
  await connection();
  const report = await checkHealth();
  return Response.json(report, { status: report.status === "down" ? 503 : 200, headers });
}

export async function HEAD() {
  await connection();
  const report = await checkHealth();
  return new Response(null, { status: report.status === "down" ? 503 : 200, headers });
}
