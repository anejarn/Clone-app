import { revalidateTag } from "next/cache";
import { TAGS } from "@/lib/data/repo";
import { cancelBooking } from "@/lib/server/bookings";
import { assertSameOrigin, handle, requireUser, wellFormedId } from "@/lib/server/http";
import { publicOrgId } from "@/lib/server/org";
import { refundOnGuestCancellation } from "@/lib/server/payments/refunds";

/**
 * POST /api/bookings/:id/cancel → the cancelled booking. The record is kept, with status CANCELLED. V2-1: what was paid
 * online is refunded by the stay's policy ({ refund: { refundedCents, keptCents } }).
 */
export const POST = handle(async (request: Request, ctx: RouteContext<"/api/bookings/[id]/cancel">) => {
  assertSameOrigin(request);
  const user = await requireUser(request);
  const id = wellFormedId((await ctx.params).id, "Réservation introuvable.");
  const orgId = await publicOrgId();
  const booking = await cancelBooking(orgId, user.id, id);
  // V2-1: what was paid online is refunded by the stay's cancellation policy.
  const refund = await refundOnGuestCancellation(orgId, id).catch((e) => {
    console.error(`[payments] refund on cancellation ${id}: ${(e as Error).message}`);
    return null;
  });
  revalidateTag(TAGS.availability, "max");
  return Response.json({ ...booking, ...(refund && { refund }) });
});
