"use client";

import type { StaffMessages } from "@/lib/i18n/staff";
import { fill } from "@/lib/i18n/staff/text";
import { Check, Copy, MessageCircle } from "lucide-react";
import { useId, useState } from "react";
import type { IssuedLink } from "@/app/admin/utilisateurs/actions";

/**
 * The invitation link, shown once (only its hash is stored): copy it, or open WhatsApp with the message ready.
 * Nothing is sent by Sigma while no e-mail/WhatsApp provider is configured (lib/notifications).
 */
export function IssuedLinkCard({ issued, t }: { issued: IssuedLink; t: StaffMessages["users"]["forms"] }) {
  const [copied, setCopied] = useState(false);
  const id = useId();
  return (
    <div className="space-y-3 rounded-lg border border-brand bg-brand-tint p-4 md:p-5" data-testid="invitation-link">
      <p className="font-semibold text-brand-deep">{fill(t.ready, { email: issued.email })}</p>
      <p className="text-ink">
        {issued.delivered ? t.delivered : t.notDelivered}
        {fill(t.validUntil, { date: issued.expires })}
      </p>
      <label htmlFor={id} className="block text-micro font-medium">
        {t.link}
      </label>
      <input
        id={id}
        readOnly
        value={issued.link}
        onFocus={(e) => e.currentTarget.select()}
        className="h-11 w-full rounded-sm border border-ink-faint bg-white px-3 font-mono text-caption outline-none focus:border-ink"
      />
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(issued.link);
              setCopied(true);
            } catch {
              setCopied(false);
            }
          }}
          className="inline-flex h-10 items-center gap-2 rounded-sm bg-ink px-4 font-semibold text-white hover:bg-black"
        >
          {copied ? <Check className="size-4" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />}
          {copied ? t.linkCopied : t.copyLink}
        </button>
        <a
          href={issued.whatsapp}
          target="_blank"
          rel="noreferrer noopener"
          className="inline-flex h-10 items-center gap-2 rounded-sm border border-ink bg-white px-4 font-semibold text-ink hover:bg-surface-2"
        >
          <MessageCircle className="size-4" aria-hidden="true" />
          {t.shareWhatsapp}
        </a>
      </div>
    </div>
  );
}
