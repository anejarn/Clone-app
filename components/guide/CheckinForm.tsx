"use client";

import { Camera, CheckCircle2, Pencil, Plus, Trash2, UserRound } from "lucide-react";
import { startTransition, useActionState, useId, useState, useTransition, type FormEvent, type ReactNode } from "react";
import {
  deleteDocumentAction,
  deleteFicheAction,
  saveFicheAction,
  submitCheckinAction,
  uploadDocumentAction,
  type CheckinFormState,
  type CheckinResult,
} from "@/app/guide/[token]/enregistrement/actions";
import { compressPhoto } from "@/components/admin/tasks/compress";
import { DOCUMENT_TYPES, SEXES, TRAVELER_LIMITS, type TravelerIdentity } from "@/lib/declarations/traveler-form";
import type { GuestMessages } from "@/lib/i18n/messages";
import type { GuestCheckin, GuestFiche } from "@/lib/server/checkin/guest";

/**
 * The guest's online check-in form (Lot 9a), phone first: one Lot 5 fiche per traveller, the photo of each adult's
 * document (the camera opens on a phone; shrunk before upload), then the estimated arrival time and the signature of
 * the house rules. Each step is one server action (app/guide/[token]/enregistrement/actions.ts) that checks the link,
 * the window and the fields again; the page re-renders from the server. Texts come from the guest's catalog.
 */

type M = GuestMessages["checkin"];

const fill = (t: string, v: Record<string, string | number>) => t.replace(/\{(\w+)\}/g, (s, k: string) => (k in v ? String(v[k]) : s));
const input = "h-11 w-full rounded-sm border border-ink-faint bg-white px-3 text-body-l outline-none focus:border-ink focus:ring-1 focus:ring-ink aria-[invalid=true]:border-error";
const card = "rounded-lg border border-line bg-white p-4 md:p-6";
const ACCEPT = "image/jpeg,image/png,image/webp";

function Notice({ state }: { state: { error?: string; message?: string } }) {
  if (state.error) {
    return (
      <p role="alert" className="rounded-sm border border-error bg-[#fdecea] p-3 text-error">
        {state.error}
      </p>
    );
  }
  if (state.message) {
    return (
      <p role="status" className="rounded-sm bg-brand-tint p-3 font-medium text-brand-deep">
        {state.message}
      </p>
    );
  }
  return null;
}

function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string; children: (p: { id: string; "aria-invalid"?: boolean; "aria-describedby"?: string }) => ReactNode }) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-caption font-semibold">
        {label}
      </label>
      {children({ id, "aria-invalid": error ? true : undefined, "aria-describedby": hint || error ? `${id}-d` : undefined })}
      {(hint || error) && (
        <p id={`${id}-d`} className={`mt-1 text-caption ${error ? "text-error" : "text-ink-muted"}`}>
          {error ?? hint}
        </p>
      )}
    </div>
  );
}

const button = "inline-flex h-11 items-center justify-center gap-2 rounded-sm px-4 font-semibold disabled:opacity-60";

function FicheForm({
  token,
  locale,
  fiche,
  adults,
  countries,
  m,
  onDone,
}: {
  token: string;
  locale: string;
  fiche: GuestFiche | null;
  adults: { id: string; name: string }[];
  countries: { code: string; name: string }[];
  m: M;
  onDone: (message: string) => void;
}) {
  const [state, dispatch, pending] = useActionState<CheckinFormState, FormData>(async (prev, form) => {
    const r = await saveFicheAction(token, fiche?.id ?? null, prev, form);
    if (r.ok && !r.error) onDone(r.message ?? "");
    return r;
  }, {});
  const initial = fiche?.values ?? {};
  const v = (k: string) => state.values?.[k] ?? initial[k] ?? "";
  const err = state.fieldErrors ?? {};
  const f = m.fields;
  const opt = (label: string) => `${label} ${f.optional}`;

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    startTransition(async () => {
      const file = form.get("document");
      if (file instanceof File && file.size > 0) form.set("document", await compressPhoto(file));
      else form.delete("document");
      dispatch(form);
    });
  }

  const text = (name: keyof TravelerIdentity, label: string, max: number, opts: { upper?: boolean; autoComplete?: string } = {}) => (
    <Field label={label} error={err[name]}>
      {(p) => <input {...p} name={name} defaultValue={v(name)} maxLength={max} autoComplete={opts.autoComplete ?? "off"} className={`${input}${opts.upper ? " uppercase" : ""}`} />}
    </Field>
  );
  const date = (name: keyof TravelerIdentity, label: string) => (
    <Field label={label} error={err[name]}>
      {(p) => <input {...p} name={name} type="date" defaultValue={v(name)} className={input} />}
    </Field>
  );
  const country = (name: keyof TravelerIdentity, label: string) => (
    <Field label={label} error={err[name]}>
      {(p) => (
        <select {...p} name={name} defaultValue={v(name)} className={input}>
          <option value="">—</option>
          {countries.map((c) => (
            <option key={c.code} value={c.code}>
              {c.name}
            </option>
          ))}
        </select>
      )}
    </Field>
  );

  return (
    <form onSubmit={submit} noValidate className={`${card} space-y-4`} data-testid="checkin-fiche-form" aria-label={fiche ? fill(m.travelers.editTitle, { name: fiche.name }) : m.travelers.newTitle}>
      <h3 className="text-title-s font-semibold">{fiche ? fill(m.travelers.editTitle, { name: fiche.name }) : m.travelers.newTitle}</h3>
      <input type="hidden" name="lang" value={locale} />
      <Notice state={state} />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {text("lastName", f.lastName, TRAVELER_LIMITS.name, { upper: true, autoComplete: "family-name" })}
        {text("firstName", f.firstName, TRAVELER_LIMITS.name, { autoComplete: "given-name" })}
        <Field label={f.sex} error={err.sex}>
          {(p) => (
            <select {...p} name="sex" defaultValue={v("sex")} className={input}>
              <option value="">—</option>
              {SEXES.map((s) => (
                <option key={s} value={s}>
                  {m.sex[s]}
                </option>
              ))}
            </select>
          )}
        </Field>
        {date("birthDate", f.birthDate)}
        {text("birthPlace", opt(f.birthPlace), TRAVELER_LIMITS.place)}
        {country("nationality", f.nationality)}
        <Field label={f.documentType} hint={f.minorHint} error={err.documentType}>
          {(p) => (
            <select {...p} name="documentType" defaultValue={v("documentType")} className={input}>
              <option value="">—</option>
              {DOCUMENT_TYPES.map((t) => (
                <option key={t} value={t}>
                  {m.documentTypes[t]}
                </option>
              ))}
            </select>
          )}
        </Field>
        {text("documentNumber", f.documentNumber, TRAVELER_LIMITS.documentNumber, { upper: true })}
        {date("documentIssueDate", opt(f.documentIssueDate))}
        {country("documentIssueCountry", opt(f.documentIssueCountry))}
        {date("documentExpiryDate", opt(f.documentExpiryDate))}
        {country("residenceCountry", opt(f.residenceCountry))}
        <div className="sm:col-span-2">{text("address", opt(f.address), TRAVELER_LIMITS.address, { autoComplete: "street-address" })}</div>
        {text("profession", opt(f.profession), TRAVELER_LIMITS.profession)}
        {text("comingFrom", opt(f.comingFrom), TRAVELER_LIMITS.place)}
        {text("goingTo", opt(f.goingTo), TRAVELER_LIMITS.place)}
        <Field label={f.guardianId} hint={f.guardianHint} error={err.guardianId}>
          {(p) => (
            <select {...p} name="guardianId" defaultValue={v("guardianId")} className={input}>
              <option value="">—</option>
              {adults
                .filter((a) => a.id !== fiche?.id)
                .map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
            </select>
          )}
        </Field>
        {!fiche && (
          <div className="sm:col-span-2">
            <Field label={f.document} hint={m.travelers.photoHint} error={err.document}>
              {(p) => (
                <input
                  {...p}
                  name="document"
                  type="file"
                  accept={ACCEPT}
                  capture="environment"
                  className="block w-full text-body file:me-3 file:h-11 file:rounded-sm file:border file:border-ink file:bg-white file:px-4 file:font-semibold"
                />
              )}
            </Field>
          </div>
        )}
      </div>
      <div className="flex flex-wrap gap-3">
        <button type="submit" className={`${button} bg-brand text-white hover:bg-brand-strong`} disabled={pending}>
          {pending ? m.travelers.saving : m.travelers.save}
        </button>
        <button type="button" className={`${button} border border-ink bg-white`} disabled={pending} onClick={() => onDone("")}>
          {m.travelers.cancel}
        </button>
      </div>
    </form>
  );
}

function SubmitForm({ token, data, m }: { token: string; data: GuestCheckin; m: M }) {
  const [state, action, pending] = useActionState<CheckinFormState, FormData>(submitCheckinAction.bind(null, token), {});
  const err = state.fieldErrors ?? {};
  const v = state.values ?? {};
  return (
    <form action={action} noValidate className={`${card} space-y-5`} data-testid="checkin-submit-form" aria-labelledby="checkin-send-title">
      <input type="hidden" name="lang" value={data.locale} />
      <h2 id="checkin-send-title" className="sr-only">
        {m.submit}
      </h2>
      <section aria-labelledby="arrival-title" className="space-y-2">
        <h3 id="arrival-title" className="text-title-s font-semibold">
          {m.arrival.title}
        </h3>
        <Field label={m.arrival.label} hint={fill(m.arrival.hint, { time: data.stay.arrivalFrom })} error={err.arrivalTime}>
          {(p) => <input {...p} name="arrivalTime" type="time" defaultValue={v.arrivalTime ?? data.arrivalTime ?? ""} className={`${input} max-w-[200px]`} />}
        </Field>
      </section>
      <section aria-labelledby="rules-title" className="space-y-3">
        <h3 id="rules-title" className="text-title-s font-semibold">
          {m.rules.title}
        </h3>
        {data.rules.lines.length === 0 ? (
          <p className="text-ink-muted">{m.rules.none}</p>
        ) : (
          <ul className="space-y-1.5 rounded-md bg-surface-2 p-4" data-testid="checkin-rules">
            {data.rules.lines.map((r, i) => (
              <li key={i} className="flex gap-2.5">
                <span className="mt-2 size-1.5 shrink-0 rounded-full bg-brand" aria-hidden="true" />
                <span>{r}</span>
              </li>
            ))}
          </ul>
        )}
        <div>
          <label className="flex min-h-11 items-start gap-3">
            <input type="checkbox" name="accept" value="on" className="mt-1 size-5 shrink-0 accent-brand" aria-invalid={err.accept ? true : undefined} aria-describedby={err.accept ? "accept-error" : undefined} />
            <span>{m.rules.accept}</span>
          </label>
          {err.accept && (
            <p id="accept-error" className="mt-1 text-caption text-error">
              {err.accept}
            </p>
          )}
        </div>
        <Field label={m.rules.fullName} error={err.fullName}>
          {(p) => <input {...p} name="fullName" defaultValue={v.fullName ?? ""} maxLength={120} autoComplete="name" className={input} />}
        </Field>
      </section>
      <Notice state={state} />
      <button type="submit" className={`${button} w-full bg-brand text-white hover:bg-brand-strong sm:w-auto`} disabled={pending}>
        {pending ? m.sending : m.submit}
      </button>
    </form>
  );
}

export function CheckinForm({ token, data, m, countries }: { token: string; data: GuestCheckin; m: M; countries: { code: string; name: string }[] }) {
  const open = data.phase === "OPEN";
  const [editing, setEditing] = useState<string | null>(open && data.fiches.length === 0 && data.counts.canAdd ? "new" : null);
  const [feedback, setFeedback] = useState<CheckinResult>({});
  const [pending, start] = useTransition();
  const adults = data.fiches.filter((f) => !f.isMinor).map((f) => ({ id: f.id, name: f.name }));

  function run(fn: () => Promise<CheckinResult>) {
    setFeedback({});
    start(async () => setFeedback(await fn()));
  }
  function upload(ficheId: string, el: HTMLInputElement) {
    const file = el.files?.[0];
    if (!file) return;
    run(async () => {
      const form = new FormData();
      form.set("lang", data.locale);
      form.set("document", await compressPhoto(file));
      const r = await uploadDocumentAction(token, ficheId, form);
      el.value = "";
      return r;
    });
  }
  const done = (message: string) => {
    setEditing(null);
    if (message) setFeedback({ message });
  };

  return (
    <div className="space-y-4">
      {data.phase !== "OPEN" && (
        <p role="status" className="flex items-start gap-2 rounded-lg border border-line bg-white p-4 font-medium" data-testid="checkin-locked">
          <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-brand" aria-hidden="true" />
          {data.phase === "VALIDATED" ? m.validated : m.closed}
        </p>
      )}
      {open && data.status === "SUBMITTED" && data.submitted && (
        <p role="status" className="rounded-lg border border-line bg-brand-tint p-4 font-medium text-brand-deep" data-testid="checkin-sent">
          {m.sent} {fill(m.submittedAt, data.submitted)}
        </p>
      )}
      {open && data.status === "IN_PROGRESS" && data.signed && (
        <p role="status" className="rounded-lg border border-error bg-white p-4 font-medium text-error">
          {m.changed}
        </p>
      )}

      <section aria-labelledby="checkin-travelers-title" className="space-y-3" data-testid="checkin-travelers">
        <h2 id="checkin-travelers-title" className="text-title-m font-semibold">
          {fill(m.travelers.title, { recorded: data.counts.recorded, expected: data.counts.expected })}
        </h2>
        <p className="text-caption text-ink-muted">{fill(m.travelers.hint, { adults: data.counts.adultsExpected })}</p>
        {data.teamFiches > 0 && <p className="text-caption">{fill(m.travelers.byTeam, { count: data.teamFiches })}</p>}
        <div aria-live="polite">
          <Notice state={feedback} />
        </div>
        {data.fiches.length === 0 && editing !== "new" && <p className={`${card} text-ink-muted`}>{m.travelers.none}</p>}
        <ul className="space-y-3">
          {data.fiches.map((f) =>
            editing === f.id ? (
              <li key={f.id}>
                <FicheForm token={token} locale={data.locale} fiche={f} adults={adults} countries={countries} m={m} onDone={done} />
              </li>
            ) : (
              <li key={f.id} className={card} data-testid="checkin-fiche" data-minor={f.isMinor}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <p className="flex items-center gap-2 text-body-l font-semibold">
                    <UserRound className="size-5 text-brand" aria-hidden="true" />
                    {f.name}
                  </p>
                  {f.isMinor && <span className="rounded-pill bg-surface-2 px-2.5 py-0.5 text-caption font-medium">{m.travelers.minor}</span>}
                </div>
                <p className={`mt-2 text-caption font-medium ${f.documents.length || f.isMinor ? "text-success" : "text-error"}`} data-testid="checkin-fiche-photos">
                  {f.documents.length ? fill(m.travelers.photos, { count: f.documents.length }) : f.isMinor ? "" : m.travelers.photoMissing}
                </p>
                {f.values && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {f.documents.map((d, i) => (
                      <button
                        key={d.id}
                        type="button"
                        className="inline-flex h-10 items-center gap-1.5 rounded-sm border border-line px-3 text-caption font-medium text-error hover:bg-surface-2"
                        disabled={pending}
                        aria-label={fill(m.travelers.deletePhoto, { n: i + 1 })}
                        onClick={() => confirm(`${fill(m.travelers.deletePhoto, { n: i + 1 })} ?`) && run(() => deleteDocumentAction(token, d.id, data.locale))}
                      >
                        <Trash2 className="size-4" aria-hidden="true" />
                        {fill(m.travelers.photoN, { n: i + 1 })}
                      </button>
                    ))}
                    <label className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-sm border border-ink bg-white px-4 font-semibold hover:bg-surface-2 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ink">
                      <Camera className="size-4" aria-hidden="true" />
                      {m.travelers.photograph}
                      <input type="file" accept={ACCEPT} capture="environment" className="sr-only" aria-label={`${m.travelers.photograph} · ${f.name}`} disabled={pending} onChange={(e) => upload(f.id, e.currentTarget)} />
                    </label>
                    <button type="button" className={`${button} h-10 border border-ink bg-white`} onClick={() => setEditing(f.id)} disabled={pending}>
                      <Pencil className="size-4" aria-hidden="true" />
                      {m.travelers.edit}
                    </button>
                    <button
                      type="button"
                      className={`${button} h-10 border border-ink bg-white text-error`}
                      disabled={pending}
                      onClick={() => confirm(m.travelers.confirmDelete) && run(() => deleteFicheAction(token, f.id, data.locale))}
                    >
                      <Trash2 className="size-4" aria-hidden="true" />
                      {m.travelers.delete}
                    </button>
                  </div>
                )}
              </li>
            ),
          )}
        </ul>
        {open &&
          (editing === "new" ? (
            <FicheForm token={token} locale={data.locale} fiche={null} adults={adults} countries={countries} m={m} onDone={done} />
          ) : data.counts.canAdd ? (
            <button type="button" className={`${button} bg-brand text-white hover:bg-brand-strong`} onClick={() => setEditing("new")} disabled={pending}>
              <Plus className="size-4" aria-hidden="true" />
              {m.travelers.add}
            </button>
          ) : (
            <p className="text-caption text-ink-muted">{m.travelers.full}</p>
          ))}
      </section>

      {open && <SubmitForm token={token} data={data} m={m} />}
    </div>
  );
}
