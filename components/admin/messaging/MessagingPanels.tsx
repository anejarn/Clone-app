"use client";

import { Check, Copy, Mail, MessageCircle, MessagesSquare, Send } from "lucide-react";
import { useActionState, useEffect, useId, useRef, useState, useTransition } from "react";
import {
  addNoteAction,
  assignConversationAction,
  createDefaultTemplatesAction,
  deleteTemplateAction,
  markReadAction,
  markSentAction,
  openBookingConversationAction,
  prepareAutoMessageAction,
  saveTemplateAction,
  sendReplyAction,
  setConversationStatusAction,
  setListingAutoMessagesAction,
  skipAutoMessageAction,
  translateAction,
  createTicketFromMessageAction,
  suggestTicketAction,
  type MessagingState,
} from "@/app/admin/messagerie/actions";
import type { TicketSuggestion } from "@/lib/ai/prompts";
import { Feedback } from "@/components/admin/guide/GuideForms";
import type { ChannelCapabilities, ManualRoute } from "@/lib/channels/messaging/types";
import type { AutoMessageTrigger, ConversationStatus, MessageChannel, TemplateChannel } from "@/lib/generated/prisma/enums";
import type { GuestLocale } from "@/lib/i18n/locales";
import type { StaffMessages } from "@/lib/i18n/staff";
import { fill } from "@/lib/i18n/staff/text";
import { TRIGGERS } from "@/lib/messaging/labels";
import { PLACEHOLDERS } from "@/lib/messaging/template";
import { TRANSLATION_LANGUAGES } from "@/lib/translation";

/**
 * Client panels of the Messagerie (Lot 8). Every action checks access again on the server. Their texts come from the
 * page, in the member's language (lib/i18n/staff `messaging.panels`).
 */
type P = StaffMessages["messaging"]["panels"];
type M = StaffMessages["messaging"];

const input =
  "h-11 w-full rounded-sm border border-ink-faint bg-white px-3 text-body-l outline-none focus:border-ink focus:ring-1 focus:ring-ink aria-[invalid=true]:border-error";
const area = "w-full rounded-sm border border-ink-faint bg-white p-3 outline-none focus:border-ink focus:ring-1 focus:ring-ink aria-[invalid=true]:border-error";
const card = "rounded-lg border border-line bg-white p-4 md:p-6";
const primary = "inline-flex h-11 items-center gap-2 rounded-sm bg-brand px-4 font-semibold text-white hover:bg-brand-strong disabled:opacity-60";
const secondary = "inline-flex h-11 items-center gap-2 rounded-sm border border-ink bg-white px-4 font-semibold text-ink hover:bg-surface-2 disabled:opacity-60";

function useRun() {
  const [pending, start] = useTransition();
  const [state, setState] = useState<MessagingState>({});
  return { pending, state, run: (fn: () => Promise<MessagingState>) => start(async () => setState(await fn())) };
}

export interface ManualLinks {
  route: ManualRoute | null;
  whatsapp: string | null;
  mailto: string | null;
}

/**
 * A message waiting to be sent by hand: one click to open WhatsApp (wa.me) or the mailbox (mailto:), or to copy the
 * text for a platform's app; then « Marquer envoyé ». Nothing leaves Sigma by itself: no provider is chosen.
 */
export function ManualSend({ messageId, channel, links, text, t, channelLabel }: { messageId: string; channel: MessageChannel; links: ManualLinks; text: string; t: P["manual"]; channelLabel: string }) {
  const { pending, state, run } = useRun();
  const [copied, setCopied] = useState(false);
  const route: ManualRoute = links.route ?? "copy";
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      setCopied(false);
      window.prompt(t.copyPrompt, text);
    }
  };
  return (
    <div className="mt-2 space-y-2" data-testid="manual-send">
      <Feedback state={state} />
      <div className="flex flex-wrap gap-2">
        {links.whatsapp && (
          <a href={links.whatsapp} target="_blank" rel="noreferrer noopener" className={primary} data-testid="open-whatsapp">
            <MessageCircle className="size-4" aria-hidden="true" />
            {t.openWhatsapp}
          </a>
        )}
        {links.mailto && (
          <a href={links.mailto} className={primary} data-testid="open-mailto">
            <Mail className="size-4" aria-hidden="true" />
            {t.openEmail}
          </a>
        )}
        <button type="button" onClick={copy} className={secondary} data-testid="copy-message">
          {copied ? <Check className="size-4" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />}
          {copied ? t.copied : t.copy}
        </button>
        <button type="button" disabled={pending} onClick={() => run(() => markSentAction(messageId, route))} className={secondary} data-testid="mark-sent">
          <Send className="size-4" aria-hidden="true" />
          {t.markSent}
        </button>
      </div>
      {channel === "WHATSAPP" && !links.whatsapp && <p className="text-caption text-ink-muted">{t.noPhone}</p>}
      {channel === "EMAIL" && !links.mailto && <p className="text-caption text-ink-muted">{t.noEmail}</p>}
      {links.route === "copy" && <p className="text-caption text-ink-muted">{fill(t.paste, { channel: channelLabel })}</p>}
    </div>
  );
}

export interface ComposerTemplate {
  id: string;
  name: string;
  text: string;
  subject: string;
  missing: string[];
}

export function Composer(props: { conversationId: string; capabilities: ChannelCapabilities[]; channels: MessageChannel[]; defaultChannel: MessageChannel; templates: ComposerTemplate[]; t: P["composer"]; channelLabels: M["channel"] }) {
  const t = props.t;
  const [state, action, pending] = useActionState<MessagingState, FormData>(sendReplyAction.bind(null, props.conversationId), {});
  const [channel, setChannel] = useState<MessageChannel>((state.values?.channel as MessageChannel) ?? props.defaultChannel);
  const [text, setText] = useState(state.values?.text ?? "");
  const [subject, setSubject] = useState(state.values?.subject ?? "");
  const [missing, setMissing] = useState<string[]>([]);
  const ids = { channel: useId(), template: useId(), text: useId(), subject: useId() };
  const caps = props.capabilities.find((c) => c.channel === channel);
  const formRef = useRef<HTMLFormElement>(null);
  // A message just written: the composer empties (adjusting state while rendering, not in an effect).
  const [lastSent, setLastSent] = useState(state.sentId);
  if (state.sentId !== lastSent) {
    setLastSent(state.sentId);
    if (state.sentId) {
      setText("");
      setSubject("");
      setMissing([]);
    }
  }
  const e = state.fieldErrors ?? {};
  return (
    <form ref={formRef} action={action} noValidate className={`${card} space-y-3`} aria-labelledby="composer-title" data-testid="composer">
      <h2 id="composer-title" className="text-title-s font-semibold">
        {t.title}
      </h2>
      <Feedback state={state} />
      <div className="grid gap-3 md:grid-cols-2">
        <div>
          <label htmlFor={ids.channel} className="mb-1 block text-micro font-medium">
            {t.channel}
          </label>
          <select id={ids.channel} name="channel" value={channel} onChange={(ev) => setChannel(ev.target.value as MessageChannel)} className={input} aria-invalid={e.channel ? true : undefined}>
            {props.channels.map((c) => (
              <option key={c} value={c}>
                {props.channelLabels[c]}
              </option>
            ))}
          </select>
        </div>
        {props.templates.length > 0 && (
          <div>
            <label htmlFor={ids.template} className="mb-1 block text-micro font-medium">
              {t.template}
            </label>
            <select
              id={ids.template}
              defaultValue=""
              className={input}
              onChange={(ev) => {
                const tp = props.templates.find((x) => x.id === ev.target.value);
                if (!tp) return;
                setText(tp.text);
                setSubject(tp.subject);
                setMissing(tp.missing);
              }}
            >
              <option value="">{t.chooseTemplate}</option>
              {props.templates.map((tp) => (
                <option key={tp.id} value={tp.id}>
                  {tp.name}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>
      {caps && (
        <p className={`rounded-sm p-3 text-caption ${caps.canSend ? "bg-brand-tint text-brand-deep" : "bg-surface-2 text-ink"}`} data-testid="delivery-route">
          <strong>{t.delivery}</strong>
          {caps.status}
        </p>
      )}
      {missing.length > 0 && <p className="text-caption text-error">{fill(t.missing, { fields: missing.join(", ") })}</p>}
      {channel === "EMAIL" && (
        <div>
          <label htmlFor={ids.subject} className="mb-1 block text-micro font-medium">
            {t.subject}
          </label>
          <input id={ids.subject} name="subject" value={subject} onChange={(ev) => setSubject(ev.target.value)} maxLength={200} className={input} />
        </div>
      )}
      <div>
        <label htmlFor={ids.text} className="mb-1 block text-micro font-medium">
          {t.message}
        </label>
        <textarea id={ids.text} name="text" rows={6} value={text} onChange={(ev) => setText(ev.target.value)} maxLength={8000} className={area} aria-invalid={e.text ? true : undefined} />
        {e.text && <p className="mt-1 text-caption text-error">{e.text}</p>}
      </div>
      <button type="submit" disabled={pending} className={primary}>
        <Send className="size-4" aria-hidden="true" />
        {t.send}
      </button>
    </form>
  );
}

export function NoteForm({ conversationId, t }: { conversationId: string; t: P["note"] }) {
  const [state, action, pending] = useActionState<MessagingState, FormData>(addNoteAction.bind(null, conversationId), {});
  const id = useId();
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.message) ref.current?.reset();
  }, [state]);
  return (
    <form ref={ref} action={action} className={`${card} space-y-3`} data-testid="note-form">
      <label htmlFor={id} className="block text-title-s font-semibold">
        {t.title}
      </label>
      <p className="text-caption text-ink-muted">{t.text}</p>
      <Feedback state={state} />
      <textarea id={id} name="note" rows={3} maxLength={4000} className={area} />
      <button type="submit" disabled={pending} className={secondary}>
        {t.add}
      </button>
    </form>
  );
}

const STATUS_ACTIONS: ConversationStatus[] = ["OPEN", "PENDING", "CLOSED"];

export function ConversationStatusButtons({ conversationId, status, t }: { conversationId: string; status: ConversationStatus; t: P["statusActions"] }) {
  const { pending, state, run } = useRun();
  return (
    <div className="space-y-2">
      <Feedback state={state} />
      <div className="flex flex-wrap gap-2">
        {STATUS_ACTIONS.filter((s) => s !== status).map((s) => (
          <button key={s} type="button" disabled={pending} onClick={() => run(() => setConversationStatusAction(conversationId, s))} className={secondary}>
            {t[s]}
          </button>
        ))}
      </div>
    </div>
  );
}

export function AssignForm({ conversationId, assigneeId, admins, t }: { conversationId: string; assigneeId: string | null; admins: { id: string; name: string }[]; t: P["assign"] }) {
  const [state, action, pending] = useActionState<MessagingState, FormData>(assignConversationAction.bind(null, conversationId), {});
  const id = useId();
  return (
    <form action={action} className="space-y-2">
      <Feedback state={state} />
      <label htmlFor={id} className="block text-micro font-medium">
        {t.label}
      </label>
      <div className="flex gap-2">
        <select id={id} name="assigneeId" defaultValue={assigneeId ?? ""} className={input}>
          <option value="">{t.nobody}</option>
          {admins.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
        <button type="submit" disabled={pending} className={secondary}>
          {t.submit}
        </button>
      </div>
    </form>
  );
}

/** Clears the unread count once the conversation is open on screen. */
export function MarkRead({ conversationId, unread }: { conversationId: string; unread: number }) {
  const done = useRef(false);
  useEffect(() => {
    if (unread > 0 && !done.current) {
      done.current = true;
      void markReadAction(conversationId);
    }
  }, [conversationId, unread]);
  return null;
}

export function TranslationForm({ messageId, translation, translationLanguage, ai = false, t, languages }: { messageId: string; translation: string | null; translationLanguage: string | null; ai?: boolean; t: P["translation"]; languages: M["languages"] }) {
  const [state, action, pending] = useActionState<MessagingState, FormData>(translateAction.bind(null, messageId), {});
  const ids = { lang: useId(), text: useId() };
  return (
    <details className="mt-2 text-caption">
      <summary className="cursor-pointer font-semibold underline underline-offset-2">{translation ? t.edit : t.title}</summary>
      <form action={action} className="mt-2 space-y-2">
        <Feedback state={state} />
        <p className="text-ink-muted">{ai ? t.ai : t.noAi}</p>
        <label htmlFor={ids.lang} className="block font-medium">
          {t.language}
        </label>
        <select id={ids.lang} name="language" defaultValue={translationLanguage ?? "fr"} className={input}>
          {TRANSLATION_LANGUAGES.map((l) => (
            <option key={l} value={l}>
              {languages[l]}
            </option>
          ))}
        </select>
        <label htmlFor={ids.text} className="block font-medium">
          {t.text}
        </label>
        <textarea id={ids.text} name="translation" rows={3} defaultValue={translation ?? ""} maxLength={8000} className={area} />
        <div className="flex flex-wrap gap-2">
          <button type="submit" name="intent" value="manual" disabled={pending} className={secondary}>
            {t.save}
          </button>
          <button type="submit" name="intent" value="auto" disabled={pending} className={secondary} data-testid="translate-auto">
            {ai ? t.translateAi : t.translateAuto}
          </button>
        </div>
      </form>
    </details>
  );
}

/** Lot 13e: « Proposer une panne (IA) » on a guest's message, then a form the associé checks before creating it. */
export function TicketFromMessage(props: {
  messageId: string;
  listings: { id: string; title: string }[];
  t: P["ticket"];
  labels: { category: string; priority: string };
  categories: Record<string, string>;
  priorities: Record<string, string>;
}) {
  const { messageId, listings, t } = props;
  const [suggestion, setSuggestion] = useState<TicketSuggestion | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [asking, startAsk] = useTransition();
  const [state, action, pending] = useActionState<MessagingState, FormData>(createTicketFromMessageAction.bind(null, messageId), {});
  const ids = { listing: useId(), title: useId(), description: useId(), category: useId(), priority: useId() };
  if (state.message) {
    return (
      <p role="status" className="mt-2 text-caption font-semibold text-brand-deep" data-testid="ticket-created">
        {state.message}{" "}
        {state.sentId && (
          <a href={`/admin/pannes/${state.sentId}`} className="underline underline-offset-2">
            {t.seeTicket}
          </a>
        )}
      </p>
    );
  }
  return (
    <div className="mt-2 text-caption">
      {!suggestion && (
        <button
          type="button"
          disabled={asking}
          className={secondary}
          data-testid="suggest-ticket"
          onClick={() =>
            startAsk(async () => {
              setError(null);
              const r = await suggestTicketAction(messageId);
              if (r.suggestion) setSuggestion(r.suggestion);
              else setError(r.error ?? t.impossible);
            })
          }
        >
          {asking ? t.analysing : t.suggest}
        </button>
      )}
      {error && (
        <p role="alert" className="mt-1 text-error">
          {error}
        </p>
      )}
      {suggestion && !suggestion.problem && (
        <p className="mt-1 text-ink-muted" data-testid="no-ticket-suggested">
          {t.none}
        </p>
      )}
      {suggestion?.problem && (
        <form action={action} className="mt-2 space-y-2 rounded-md border border-line bg-white p-3" data-testid="ticket-suggestion">
          <Feedback state={state} />
          <p className="font-semibold">{t.check}</p>
          <label htmlFor={ids.listing} className="block font-medium">
            {t.listing}
          </label>
          <select id={ids.listing} name="listingId" defaultValue={suggestion.listingId ?? ""} className={input}>
            <option value="">{t.choose}</option>
            {listings.map((l) => (
              <option key={l.id} value={l.id}>
                {l.title}
              </option>
            ))}
          </select>
          <label htmlFor={ids.title} className="block font-medium">
            {t.title}
          </label>
          <input id={ids.title} name="title" defaultValue={suggestion.title} maxLength={120} className={input} />
          <label htmlFor={ids.description} className="block font-medium">
            {t.description}
          </label>
          <textarea id={ids.description} name="description" defaultValue={suggestion.description} rows={3} maxLength={4000} className={area} />
          <div className="grid gap-2 sm:grid-cols-2">
            <div>
              <label htmlFor={ids.category} className="block font-medium">
                {props.labels.category}
              </label>
              <select id={ids.category} name="category" defaultValue={suggestion.category} className={input}>
                {Object.entries(props.categories).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor={ids.priority} className="block font-medium">
                {props.labels.priority}
              </label>
              <select id={ids.priority} name="priority" defaultValue={suggestion.priority} className={input}>
                {Object.entries(props.priorities).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={pending} className={secondary} data-testid="create-ticket">
              {t.create}
            </button>
            <button type="button" className={secondary} onClick={() => setSuggestion(null)}>
              {t.cancel}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

export function UpcomingActions({ autoMessageId, t }: { autoMessageId: string; t: P["upcoming"] }) {
  const { pending, state, run } = useRun();
  return (
    <div className="space-y-2">
      <Feedback state={state} />
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={pending} onClick={() => run(() => prepareAutoMessageAction(autoMessageId))} className={secondary} data-testid="prepare-now">
          {t.prepare}
        </button>
        <button
          type="button"
          disabled={pending}
          onClick={() => {
            if (window.confirm(t.confirmSkip)) run(() => skipAutoMessageAction(autoMessageId));
          }}
          className={secondary}
        >
          {t.skip}
        </button>
      </div>
    </div>
  );
}

export function OpenConversationButton({ bookingId, label }: { bookingId: string; label: string }) {
  const { pending, state, run } = useRun();
  return (
    <div className="space-y-2">
      <Feedback state={state} />
      <button type="button" disabled={pending} onClick={() => run(() => openBookingConversationAction(bookingId))} className={secondary}>
        <MessagesSquare className="size-4" aria-hidden="true" />
        {label}
      </button>
    </div>
  );
}

export function DefaultTemplatesButton({ label }: { label: string }) {
  const { pending, state, run } = useRun();
  return (
    <div className="space-y-2">
      <Feedback state={state} />
      <button type="button" disabled={pending} onClick={() => run(() => createDefaultTemplatesAction())} className={primary}>
        {label}
      </button>
    </div>
  );
}

export function DeleteTemplateButton({ templateId, t }: { templateId: string; t: P["deleteTemplate"] }) {
  const { pending, state, run } = useRun();
  return (
    <div className="space-y-2">
      <Feedback state={state} />
      <button
        type="button"
        disabled={pending}
        onClick={() => {
          if (window.confirm(t.confirm)) run(() => deleteTemplateAction(templateId));
        }}
        className={secondary}
      >
        {t.submit}
      </button>
    </div>
  );
}

export interface TemplateFormValues {
  id: string | null;
  trigger: AutoMessageTrigger | null;
  name: string;
  enabled: boolean;
  sendAt: string;
  channel: TemplateChannel;
  bodies: Partial<Record<GuestLocale, string>>;
  subjects: Partial<Record<GuestLocale, string>>;
}

const LANGS = [
  { code: "fr", label: "langFr" },
  { code: "es", label: "langEs" },
  { code: "en", label: "langEn" },
  { code: "it", label: "langIt" },
  { code: "nl", label: "langNl" },
  { code: "de", label: "langDe" },
  { code: "ar", label: "langAr" },
] as const;

export function TemplateForm({ t, texts: x, channels, placeholders }: { t: TemplateFormValues; texts: P["form"]; channels: M["templateChannel"]; placeholders: M["placeholders"] }) {
  const [state, action, pending] = useActionState<MessagingState, FormData>(saveTemplateAction.bind(null, t.id), {});
  const v = state.values;
  const e = state.fieldErrors ?? {};
  const field = (name: string, fallback: string) => v?.[name] ?? fallback;
  const base = useId();
  return (
    <form action={action} noValidate className={`${card} space-y-4`} data-testid="template-form">
      <Feedback state={state} />
      {t.trigger && <input type="hidden" name="trigger" value={t.trigger} />}
      <div className="grid gap-3 md:grid-cols-2">
        <div>
          <label htmlFor={`${base}-name`} className="mb-1 block text-micro font-medium">
            {x.name}
          </label>
          <input id={`${base}-name`} name="name" defaultValue={field("name", t.name)} maxLength={80} className={input} aria-invalid={e.name ? true : undefined} />
          {e.name && <p className="mt-1 text-caption text-error">{e.name}</p>}
        </div>
        {t.trigger && (
          <div className="flex items-end gap-3">
            <label className="flex h-11 items-center gap-2 font-medium">
              <input type="checkbox" name="enabled" defaultChecked={v ? v.enabled === "on" : t.enabled} className="size-5 accent-brand" />
              {x.active}
            </label>
          </div>
        )}
        {t.trigger && t.trigger !== "BOOKING_CONFIRMED" && (
          <div>
            <label htmlFor={`${base}-sendAt`} className="mb-1 block text-micro font-medium">
              {x.sendAt}
            </label>
            <input id={`${base}-sendAt`} name="sendAt" type="time" defaultValue={field("sendAt", t.sendAt)} className={input} aria-invalid={e.sendAt ? true : undefined} />
            {e.sendAt && <p className="mt-1 text-caption text-error">{e.sendAt}</p>}
          </div>
        )}
        {t.trigger && (
          <div>
            <label htmlFor={`${base}-channel`} className="mb-1 block text-micro font-medium">
              {x.channel}
            </label>
            <select id={`${base}-channel`} name="channel" defaultValue={field("channel", t.channel)} className={input}>
              {(Object.keys(channels) as TemplateChannel[]).map((c) => (
                <option key={c} value={c}>
                  {channels[c]}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>
      {!t.trigger && <input type="hidden" name="enabled" value="on" />}
      {LANGS.map((l) => (
        <fieldset key={l.code} className="space-y-2 rounded-sm border border-line-soft p-3">
          <legend className="px-1 font-semibold">{x[l.label]}</legend>
          <label htmlFor={`${base}-subject-${l.code}`} className="block text-micro font-medium">
            {x.subject}
          </label>
          <input id={`${base}-subject-${l.code}`} dir="auto" name={`subject_${l.code}`} defaultValue={field(`subject_${l.code}`, t.subjects[l.code] ?? "")} maxLength={200} className={input} aria-invalid={e[`subject_${l.code}`] ? true : undefined} />
          {e[`subject_${l.code}`] && <p className="text-caption text-error">{e[`subject_${l.code}`]}</p>}
          <label htmlFor={`${base}-body-${l.code}`} className="block text-micro font-medium">
            {x.body}
          </label>
          <textarea id={`${base}-body-${l.code}`} dir="auto" name={`body_${l.code}`} rows={8} defaultValue={field(`body_${l.code}`, t.bodies[l.code] ?? "")} maxLength={4000} className={area} aria-invalid={e[`body_${l.code}`] ? true : undefined} />
          {e[`body_${l.code}`] && <p className="text-caption text-error">{e[`body_${l.code}`]}</p>}
        </fieldset>
      ))}
      <details className="text-caption">
        <summary className="cursor-pointer font-semibold underline underline-offset-2">{x.fields}</summary>
        <ul className="mt-2 grid gap-1 md:grid-cols-2">
          {PLACEHOLDERS.map((p) => (
            <li key={p}>
              <code className="rounded bg-surface-2 px-1" dir="ltr">{`{${p}}`}</code> — {placeholders[p]}
            </li>
          ))}
        </ul>
        <p className="mt-2 text-ink-muted">{x.help}</p>
      </details>
      <button type="submit" disabled={pending} className={primary}>
        {x.save}
      </button>
    </form>
  );
}

export function ListingAutoForm({ listing, t, triggers }: { listing: { id: string; title: string; autoMessagesEnabled: boolean; autoMessagesOff: AutoMessageTrigger[] }; t: P["listingAuto"]; triggers: Record<AutoMessageTrigger, string> }) {
  const [state, action, pending] = useActionState<MessagingState, FormData>(setListingAutoMessagesAction.bind(null, listing.id), {});
  return (
    <form action={action} className="space-y-2 p-3 md:px-4" data-testid="listing-auto-form">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="flex items-center gap-2 font-semibold">
          <input type="checkbox" name="enabled" defaultChecked={listing.autoMessagesEnabled} className="size-5 accent-brand" />
          {listing.title}
        </label>
        <button type="submit" disabled={pending} className="inline-flex h-9 items-center rounded-sm border border-ink bg-white px-3 text-caption font-semibold hover:bg-surface-2 disabled:opacity-60">
          {t.save}
        </button>
      </div>
      <Feedback state={state} />
      <fieldset className="flex flex-wrap gap-x-4 gap-y-1 text-caption">
        <legend className="sr-only">{fill(t.legend, { listing: listing.title })}</legend>
        {TRIGGERS.map((tr) => (
          <label key={tr} className="flex items-center gap-1">
            <input type="checkbox" name={`on_${tr}`} defaultChecked={!listing.autoMessagesOff.includes(tr)} className="accent-brand" />
            {triggers[tr]}
          </label>
        ))}
      </fieldset>
    </form>
  );
}
