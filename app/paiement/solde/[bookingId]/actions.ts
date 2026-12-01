"use server";

import { redirect } from "next/navigation";
import { AppError } from "@/lib/server/errors";
import { siteOrigin } from "@/lib/server/guest-locale";
import { publicOrgId } from "@/lib/server/org";
import { startBookingDue } from "@/lib/server/payments/checkout";
import { balanceLinkValid } from "@/lib/server/payments/keys";
import { ID_RE } from "@/lib/server/schemas";

/** V2-1: « Payer » on the e-mailed balance link: the signature is the key; the amount is the server's. */
export async function payBalanceByLinkAction(bookingId: string, sig: string): Promise<{ error: string }> {
  if (typeof bookingId !== "string" || !ID_RE.test(bookingId) || !balanceLinkValid(bookingId, sig)) return { error: "NOT_FOUND" };
  let url: string;
  try {
    url = (await startBookingDue(await publicOrgId(), { id: null }, bookingId, { baseUrl: await siteOrigin() })).redirectUrl;
  } catch (e) {
    if (e instanceof AppError) return { error: e.code };
    throw e;
  }
  redirect(url);
}
