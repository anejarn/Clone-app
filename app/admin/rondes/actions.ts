"use server";

import { refresh } from "next/cache";
import { ROUNDS_PATH, SYNDIC_PATH } from "@/lib/admin/sections";
import { fill, staffMessages } from "@/lib/i18n/staff";
import { staffErrorText } from "@/lib/i18n/staff/errors";
import { parsePosition } from "@/lib/operations/geo";
import { str, type FormState } from "@/lib/quality/form-state";
import { requireAdminAction } from "@/lib/server/authz";
import { AppError } from "@/lib/server/errors";
import { ID_RE } from "@/lib/server/schemas";
import { createPatrolPoint, recordPatrolScan, resetPatrolPointPosition, setPatrolPointActive } from "@/lib/server/syndic/patrols";

/**
 * Rondes de sécurité. The guard's action (associés and agents): record a passage at the checkpoint of a scanned QR
 * code, with the phone's position when it gives one. The associés' actions (Syndic section): add a checkpoint, put it
 * out of use or back, forget its position. Every id and token is checked against the caller's organization in
 * lib/server/syndic/patrols.ts.
 */

function failure(e: unknown, locale: Parameters<typeof staffMessages>[0]): { error: string } {
  if (e instanceof AppError) return { error: staffErrorText(e.message, locale ?? "fr") };
  throw e;
}

export interface ScanState {
  error?: string;
  message?: string;
}

export async function recordScanAction(token: string, position: unknown, note: unknown): Promise<ScanState> {
  const access = await requireAdminAction(ROUNDS_PATH).catch((e: unknown) => failure(e, "fr"));
  if ("error" in access) return access;
  const locale = access.user.locale ?? "fr";
  const t = staffMessages(locale).syndic.rounds;
  try {
    const r = await recordPatrolScan(access, token, parsePosition(position), typeof note === "string" ? note : "");
    refresh();
    if (!r.recorded) return { message: t.already };
    const time = new Intl.DateTimeFormat("fr-FR", { timeZone: "Africa/Casablanca", hour: "2-digit", minute: "2-digit" }).format(new Date());
    return { message: fill(t.recorded, { time }) };
  } catch (e) {
    return failure(e, locale);
  }
}

type Access = Awaited<ReturnType<typeof requireAdminAction>>;
type Rounds = ReturnType<typeof staffMessages>["syndic"]["rounds"];

/** An associé's change, once access is checked: the flash message in their language, or the error. */
async function change(access: Access, fn: (t: Rounds) => Promise<string>): Promise<FormState> {
  const locale = access.user.locale ?? "fr";
  try {
    const message = await fn(staffMessages(locale).syndic.rounds);
    refresh();
    return { message };
  } catch (e) {
    return failure(e, locale);
  }
}

const denied = (e: unknown) => failure(e, "fr");

export async function addPatrolPointAction(coproId: string, _prev: FormState, form: FormData): Promise<FormState> {
  void _prev;
  const access = await requireAdminAction(SYNDIC_PATH).catch(denied);
  if ("error" in access) return access;
  return change(access, async (t) => {
    await createPatrolPoint(access, ID_RE.test(coproId) ? coproId : "", { name: str(form.get("name")) });
    return t.added;
  });
}

export async function togglePatrolPointAction(pointId: string, active: boolean, ..._form: [FormState, FormData]): Promise<FormState> {
  void _form;
  const access = await requireAdminAction(SYNDIC_PATH).catch(denied);
  if ("error" in access) return access;
  return change(access, async (t) => {
    await setPatrolPointActive(access, ID_RE.test(pointId) ? pointId : "", active === true);
    return active ? t.enabled : t.disabled;
  });
}

export async function resetPatrolPointAction(pointId: string, ..._form: [FormState, FormData]): Promise<FormState> {
  void _form;
  const access = await requireAdminAction(SYNDIC_PATH).catch(denied);
  if ("error" in access) return access;
  return change(access, async (t) => {
    await resetPatrolPointPosition(access, ID_RE.test(pointId) ? pointId : "");
    return t.positionReset;
  });
}
