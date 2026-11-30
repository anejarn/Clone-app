-- ---------- V2-2: portail partenaires — rules naming the new enum values (hand-written) ----------
-- Separate from 20261206090000_partner_portal, which added PARTNER and PORTAL (usable once committed).

-- A partner's account (and only it) names its partner; it belongs to an organization (users_staff_organization_check).
ALTER TABLE "users" ADD CONSTRAINT "users_partner_check" CHECK (("role" = 'PARTNER') = ("partnerId" IS NOT NULL));

-- Same for an invitation: a PARTNER invitation names the partner, no other does.
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_partner_check" CHECK (("role" = 'PARTNER') = ("partnerId" IS NOT NULL));

-- PORTAL is a way a request was sent, never a partner's preferred channel.
ALTER TABLE "partners" ADD CONSTRAINT "partners_preferred_channel_check" CHECK ("preferredChannel" <> 'PORTAL');
