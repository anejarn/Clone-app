"use client";

import { ShieldCheck } from "lucide-react";
import { useState, useTransition } from "react";
import { recordScanAction, type ScanState } from "@/app/admin/rondes/actions";
import { Button } from "@/components/ui/Button";

interface Texts {
  record: string;
  recording: string;
  note: string;
  gpsNotice: string;
}

/** The phone's position at the moment of the passage; none when refused, unavailable or too slow. */
function readPosition(): Promise<{ lat: number; lng: number; accuracyM: number } | null> {
  if (typeof navigator === "undefined" || !navigator.geolocation) return Promise.resolve(null);
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, accuracyM: p.coords.accuracy }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 15_000 },
    );
  });
}

/** The guard's button at a checkpoint (the page a scanned QR code opens): records the passage with the position. */
export function PatrolScanForm({ token, t }: { token: string; t: Texts }) {
  const [state, setState] = useState<ScanState>({});
  const [note, setNote] = useState("");
  const [pending, start] = useTransition();
  return (
    <div className="space-y-3" data-testid="patrol-scan">
      <label className="block text-caption text-ink-muted" htmlFor="patrol-note">
        {t.note}
      </label>
      <textarea id="patrol-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} rows={2} className="w-full rounded-lg border border-line bg-white p-3 text-body" />
      <Button
        type="button"
        variant="primary"
        className="h-14 w-full text-body"
        disabled={pending}
        onClick={() =>
          start(async () => {
            setState({});
            const r = await recordScanAction(token, await readPosition(), note);
            setState(r);
            if (r.message) setNote("");
          })
        }
      >
        <ShieldCheck className="size-5" aria-hidden="true" />
        {pending ? t.recording : t.record}
      </Button>
      {state.message && (
        <p role="status" className="rounded-lg bg-green-50 p-3 font-semibold text-green-800" data-testid="patrol-recorded">
          {state.message}
        </p>
      )}
      {state.error && (
        <p role="alert" className="font-semibold text-error">
          {state.error}
        </p>
      )}
      <p className="text-caption text-ink-muted">{t.gpsNotice}</p>
    </div>
  );
}
