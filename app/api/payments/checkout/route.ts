import { revalidateTag } from "next/cache";
import { z } from "zod";
import { TAGS } from "@/lib/data/repo";
import { bookingInputSchema } from "@/lib/server/bookings";
import { AppError } from "@/lib/server/errors";
import { siteOrigin } from "@/lib/server/guest-locale";
import { sendGuideOnBooking } from "@/lib/server/guide/send";
import { assertSameOrigin, handle, idSchema, readJson, requireUser } from "@/lib/server/http";
import { publicOrgId } from "@/lib/server/org";
import { startBookingCheckout, startBookingDue } from "@/lib/server/payments/checkout";
import { RateLimiter } from "@/lib/server/rate-limit";

/**
 * POST /api/payments/checkout (V2-1), the signed-in guest of the public site:
 * - { listingId, checkIn, checkOut, adults, … , locale?, promoCode? }: the booking tunnel's payment step (deposit or
 *   whole stay, per the organization's and the home's rule) — or
 * - { bookingId }: what is still due on one of the guest's direct bookings (« Payer le solde »).
 * → 200 { redirectUrl, paymentId, bookingId }: the browser goes to the provider's page. Amounts are the server's.
 * 409 PAYMENTS_OFF when online payment is off; 404 for someone else's booking; 429 over 20 checkouts in 10 minutes.
 */

const checkoutLimiter = new RateLimiter(20, 10 * 60_000);
const dueSchema = z.object({ bookingId: idSchema });

export const POST = handle(async (request: Request) => {
  assertSameOrigin(request);
  const user = await requireUser(request);
  if (!checkoutLimiter.take(user.id)) throw new AppError(429, "RATE_LIMITED", "Trop de tentatives de paiement : réessayez dans quelques minutes.");
  const orgId = await publicOrgId();
  const ctx = { baseUrl: await siteOrigin() };
  const body = await readJson(request, z.union([dueSchema, bookingInputSchema]));
  if ("bookingId" in body) {
    const r = await startBookingDue(orgId, { id: user.id }, body.bookingId, ctx);
    return Response.json({ ...r, bookingId: body.bookingId });
  }
  const r = await startBookingCheckout(orgId, { id: user.id, email: user.email, name: user.name }, body, ctx);
  if (r.bookingId) {
    // Confirmed before payment (the organization's choice): the dates are taken now, the guide is sent as in V1.
    revalidateTag(TAGS.availability, "max");
    await sendGuideOnBooking(orgId, r.bookingId);
  }
  return Response.json(r);
});
