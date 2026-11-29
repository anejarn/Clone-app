import "server-only";
import { addDays, isoDay } from "@/lib/admin/calendar";
import type { DaySnapshot } from "@/lib/offline/queue";
import type { Authorized } from "../authz";
import { myTaskDetails, tasksToday } from "./tasks";

/**
 * « Ma journée »: the member's tasks of today and tomorrow, as the phone keeps them (lib/offline/queue.ts). Served by
 * GET /api/admin/journee and, for the first paint, rendered into the page itself (no extra round trip on 4G).
 */
export async function myDaySnapshot(access: Authorized): Promise<DaySnapshot> {
  const today = tasksToday();
  const tasks = await myTaskDetails(access, today, addDays(today, 2));
  const day: DaySnapshot = {
    user: { id: access.user.id, name: access.user.name },
    today: isoDay(today),
    days: [isoDay(today), isoDay(addDays(today, 1))],
    tasks,
    generatedAt: new Date().toISOString(),
  };
  // Exactly what the API's JSON gives (no Date objects in a client component's props).
  return JSON.parse(JSON.stringify(day)) as DaySnapshot;
}
