import { revalidateTag } from "next/cache";
import { TAGS } from "@/lib/data/repo";
import { bookingInputSchema, createBooking, listBookings } from "@/lib/server/bookings";
import { sendGuideOnBooking } from "@/lib/server/guide/send";
import { assertSameOrigin, handle, readJson, requireUser } from "@/lib/server/http";
import { publicOrgId } from "@/lib/server/org";

/** GET /api/bookings → the signed-in guest's bookings, latest stay first. */
export const GET = handle(async (request: Request) => {
  const user = await requireUser(request);
  return Response.json({ bookings: await listBookings(await publicOrgId(), user.id) });
});

/**
 * POST /api/bookings { listingId, checkIn, checkOut, adults, children?, infants?, pets?, locale?, promoCode? } → 201 |
 * 409 if taken | 422 for a refused promo code. The welcome guide is then e-mailed to the guest (V2-3).
 */
export const POST = handle(async (request: Request) => {
  assertSameOrigin(request);
  const user = await requireUser(request);
  const orgId = await publicOrgId();
  const booking = await createBooking(orgId, user.id, await readJson(request, bookingInputSchema));
  revalidateTag(TAGS.availability, "max");
  await sendGuideOnBooking(orgId, booking.id);
  return Response.json(booking, { status: 201 });
});
