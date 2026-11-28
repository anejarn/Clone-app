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
import { CHANNEL_LABEL, TEMPLATE_CHANNEL_LABEL, TRIGGER_LABEL, TRIGGERS } from "@/lib/messaging/labels";
import { PLACEHOLDERS, PLACEHOLDER_LABEL } from "@/lib/messaging/template";
import { LANGUAGE_LABEL, TRANSLATION_LANGUAGES } from "@/lib/translation";

/** Client panels of the Messagerie (Lot 8). Every action checks access again on the server. */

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
export function ManualSend({ messageId, channel, links, text }: { messageId: string; channel: MessageChannel; links: ManualLinks; text: string }) {
  const { pending, state, run } = useRun();
  const [copied, setCopied] = useState(false);
  const route: ManualRoute = links.route ?? "copy";
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      setCopied(false);
      window.prompt("Copiez le message :", text);
    }
  };
  return (
    <div className="mt-2 space-y-2" data-testid="manual-send">
      <Feedback state={state} />
      <div className="flex flex-wrap gap-2">
        {links.whatsapp && (
          <a href={links.whatsapp} target="_blank" rel="noreferrer noopener" className={primary} data-testid="open-whatsapp">
            <MessageCircle className="size-4" aria-hidden="true" />
            Ouvrir WhatsApp
          </a>
        )}
        {links.mailto && (
          <a href={links.mailto} className={primary} data-testid="open-mailto">
            <Mail className="size-4" aria-hidden="true" />
            Ouvrir l&apos;e-mail
          </a>
        )}
        <button type="button" onClick={copy} className={secondary} data-testid="copy-message">
          {copied ? <Check className="size-4" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />}
          {copied ? "Copié" : "Copier"}
        </button>
        <button type="button" disabled={pending} onClick={() => run(() => markSentAction(messageId, route))} className={secondary} data-testid="mark-sent">
          <Send className="size-4" aria-hidden="true" />
          Marquer envoyé
        </button>
      </div>
      {channel === "WHATSAPP" && !links.whatsapp && <p className="text-caption text-ink-muted">Pas de numéro de téléphone utilisable : copiez le message.</p>}
      {channel === "EMAIL" && !links.mailto && <p className="text-caption text-ink-muted">Pas d&apos;adresse e-mail : copiez le message.</p>}
      {links.route === "copy" && <p className="text-caption text-ink-muted">À coller dans la messagerie {CHANNEL_LABEL[channel]} (sans API officielle, Sigma ne peut pas l&apos;envoyer).</p>}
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

export function Composer(props: { conversationId: string; capabilities: ChannelCapabilities[]; channels: MessageChannel[]; defaultChannel: MessageChannel; templates: ComposerTemplate[] }) {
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
        Répondre
      </h2>
      <Feedback state={state} />
      <div className="grid gap-3 md:grid-cols-2">
        <div>
          <label htmlFor={ids.channel} className="mb-1 block text-micro font-medium">
            Canal
          </label>
          <select id={ids.channel} name="channel" value={channel} onChange={(ev) => setChannel(ev.target.value as MessageChannel)} className={input} aria-invalid={e.channel ? true : undefined}>
            {props.channels.map((c) => (
              <option key={c} value={c}>
                {CHANNEL_LABEL[c]}
              </option>
            ))}
          </select>
        </div>
        {props.templates.length > 0 && (
          <div>
            <label htmlFor={ids.template} className="mb-1 block text-micro font-medium">
              Modèle
            </label>
            <select
              id={ids.template}
              defaultValue=""
              className={input}
              onChange={(ev) => {
                const t = props.templates.find((x) => x.id === ev.target.value);
                if (!t) return;
                setText(t.text);
                setSubject(t.subject);
                setMissing(t.missing);
              }}
            >
              <option value="">Choisir un modèle…</option>
              {props.templates.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>
      {caps && (
        <p className={`rounded-sm p-3 text-caption ${caps.canSend ? "bg-brand-tint text-brand-deep" : "bg-surface-2 text-ink"}`} data-testid="delivery-route">
          <strong>Livraison : </strong>
          {caps.status}
        </p>
      )}
      {missing.length > 0 && <p className="text-caption text-error">Champs sans valeur pour ce séjour : {missing.join(", ")}. Complétez le texte avant d&apos;envoyer.</p>}
      {channel === "EMAIL" && (
        <div>
          <label htmlFor={ids.subject} className="mb-1 block text-micro font-medium">
            Objet
          </label>
          <input id={ids.subject} name="subject" value={subject} onChange={(ev) => setSubject(ev.target.value)} maxLength={200} className={input} />
        </div>
      )}
      <div>
        <label htmlFor={ids.text} className="mb-1 block text-micro font-medium">
          Message
        </label>
        <textarea id={ids.text} name="text" rows={6} value={text} onChange={(ev) => setText(ev.target.value)} maxLength={8000} className={area} aria-invalid={e.text ? true : undefined} />
        {e.text && <p className="mt-1 text-caption text-error">{e.text}</p>}
      </div>
      <button type="submit" disabled={pending} className={primary}>
        <Send className="size-4" aria-hidden="true" />
        Envoyer
      </button>
    </form>
  );
}

export function NoteForm({ conversationId }: { conversationId: string }) {
  const [state, action, pending] = useActionState<MessagingState, FormData>(addNoteAction.bind(null, conversationId), {});
  const id = useId();
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.message) ref.current?.reset();
  }, [state]);
  return (
    <form ref={ref} action={action} className={`${card} space-y-3`} data-testid="note-form">
      <label htmlFor={id} className="block text-title-s font-semibold">
        Note interne
      </label>
      <p className="text-caption text-ink-muted">Visible par l&apos;équipe seulement, jamais envoyée au voyageur.</p>
      <Feedback state={state} />
      <textarea id={id} name="note" rows={3} maxLength={4000} className={area} />
      <button type="submit" disabled={pending} className={secondary}>
        Ajouter la note
      </button>
    </form>
  );
}

const STATUS_ACTIONS: { to: ConversationStatus; label: string }[] = [
  { to: "OPEN", label: "Rouvrir" },
  { to: "PENDING", label: "Mettre en attente" },
  { to: "CLOSED", label: "Fermer la conversation" },
];

export function ConversationStatusButtons({ conversationId, status }: { conversationId: string; status: ConversationStatus }) {
  const { pending, state, run } = useRun();
  return (
    <div className="space-y-2">
      <Feedback state={state} />
      <div className="flex flex-wrap gap-2">
        {STATUS_ACTIONS.filter((s) => s.to !== status).map((s) => (
          <button key={s.to} type="button" disabled={pending} onClick={() => run(() => setConversationStatusAction(conversationId, s.to))} className={secondary}>
            {s.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function AssignForm({ conversationId, assigneeId, admins }: { conversationId: string; assigneeId: string | null; admins: { id: string; name: string }[] }) {
  const [state, action, pending] = useActionState<MessagingState, FormData>(assignConversationAction.bind(null, conversationId), {});
  const id = useId();
  return (
    <form action={action} className="space-y-2">
      <Feedback state={state} />
      <label htmlFor={id} className="block text-micro font-medium">
        Chargé de la conversation
      </label>
      <div className="flex gap-2">
        <select id={id} name="assigneeId" defaultValue={assigneeId ?? ""} className={input}>
          <option value="">Personne</option>
          {admins.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
        <button type="submit" disabled={pending} className={secondary}>
          Attribuer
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

export function TranslationForm({ messageId, translation, translationLanguage, ai = false }: { messageId: string; translation: string | null; translationLanguage: string | null; ai?: boolean }) {
  const [state, action, pending] = useActionState<MessagingState, FormData>(translateAction.bind(null, messageId), {});
  const ids = { lang: useId(), text: useId() };
  return (
    <details className="mt-2 text-caption">
      <summary className="cursor-pointer font-semibold underline underline-offset-2">{translation ? "Modifier la traduction" : "Traduction"}</summary>
      <form action={action} className="mt-2 space-y-2">
        <Feedback state={state} />
        <p className="text-ink-muted">
          {ai
            ? "Traduisez par IA (texte envoyé sans noms, téléphones, e-mails, adresses ni codes) ou saisissez la traduction à la main ; elle est enregistrée chiffrée avec le message."
            : "Aucun service de traduction n'est branché (IA désactivée) : saisissez la traduction à la main, elle est enregistrée chiffrée avec le message."}
        </p>
        <label htmlFor={ids.lang} className="block font-medium">
          Langue de la traduction
        </label>
        <select id={ids.lang} name="language" defaultValue={translationLanguage ?? "fr"} className={input}>
          {TRANSLATION_LANGUAGES.map((l) => (
            <option key={l} value={l}>
              {LANGUAGE_LABEL[l]}
            </option>
          ))}
        </select>
        <label htmlFor={ids.text} className="block font-medium">
          Traduction
        </label>
        <textarea id={ids.text} name="translation" rows={3} defaultValue={translation ?? ""} maxLength={8000} className={area} />
        <div className="flex flex-wrap gap-2">
          <button type="submit" name="intent" value="manual" disabled={pending} className={secondary}>
            Enregistrer la traduction
          </button>
          <button type="submit" name="intent" value="auto" disabled={pending} className={secondary} data-testid="translate-auto">
            {ai ? "Traduire par IA" : "Traduire automatiquement"}
          </button>
        </div>
      </form>
    </details>
  );
}

const TICKET_CATEGORY: Record<string, string> = { PLUMBING: "Plomberie", ELECTRICITY: "Électricité", AIR_CONDITIONING: "Climatisation", APPLIANCE: "Électroménager", LOCK: "Serrure", OTHER: "Autre" };
const TICKET_PRIORITY: Record<string, string> = { LOW: "Basse", NORMAL: "Normale", HIGH: "Haute", URGENT: "Urgente" };

/** Lot 13e: « Proposer une panne (IA) » on a guest's message, then a form the associé checks before creating it. */
export function TicketFromMessage({ messageId, listings }: { messageId: string; listings: { id: string; title: string }[] }) {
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
            Voir la panne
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
              else setError(r.error ?? "Suggestion impossible.");
            })
          }
        >
          {asking ? "Analyse…" : "Proposer une panne (IA)"}
        </button>
      )}
      {error && (
        <p role="alert" className="mt-1 text-error">
          {error}
        </p>
      )}
      {suggestion && !suggestion.problem && (
        <p className="mt-1 text-ink-muted" data-testid="no-ticket-suggested">
          L&apos;IA ne voit pas de panne dans ce message. Vous pouvez en créer une depuis Pannes.
        </p>
      )}
      {suggestion?.problem && (
        <form action={action} className="mt-2 space-y-2 rounded-md border border-line bg-white p-3" data-testid="ticket-suggestion">
          <Feedback state={state} />
          <p className="font-semibold">Panne proposée par l&apos;IA : vérifiez avant de créer</p>
          <label htmlFor={ids.listing} className="block font-medium">
            Logement
          </label>
          <select id={ids.listing} name="listingId" defaultValue={suggestion.listingId ?? ""} className={input}>
            <option value="">Choisir…</option>
            {listings.map((l) => (
              <option key={l.id} value={l.id}>
                {l.title}
              </option>
            ))}
          </select>
          <label htmlFor={ids.title} className="block font-medium">
            Titre
          </label>
          <input id={ids.title} name="title" defaultValue={suggestion.title} maxLength={120} className={input} />
          <label htmlFor={ids.description} className="block font-medium">
            Description
          </label>
          <textarea id={ids.description} name="description" defaultValue={suggestion.description} rows={3} maxLength={4000} className={area} />
          <div className="grid gap-2 sm:grid-cols-2">
            <div>
              <label htmlFor={ids.category} className="block font-medium">
                Catégorie
              </label>
              <select id={ids.category} name="category" defaultValue={suggestion.category} className={input}>
                {Object.entries(TICKET_CATEGORY).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor={ids.priority} className="block font-medium">
                Priorité
              </label>
              <select id={ids.priority} name="priority" defaultValue={suggestion.priority} className={input}>
                {Object.entries(TICKET_PRIORITY).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={pending} className={secondary} data-testid="create-ticket">
              Créer la panne
            </button>
            <button type="button" className={secondary} onClick={() => setSuggestion(null)}>
              Annuler
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

export function UpcomingActions({ autoMessageId }: { autoMessageId: string }) {
  const { pending, state, run } = useRun();
  return (
    <div className="space-y-2">
      <Feedback state={state} />
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={pending} onClick={() => run(() => prepareAutoMessageAction(autoMessageId))} className={secondary} data-testid="prepare-now">
          Préparer maintenant
        </button>
        <button
          type="button"
          disabled={pending}
          onClick={() => {
            if (window.confirm("Ne pas envoyer ce message à ce voyageur ?")) run(() => skipAutoMessageAction(autoMessageId));
          }}
          className={secondary}
        >
          Ne pas envoyer
        </button>
      </div>
    </div>
  );
}

export function OpenConversationButton({ bookingId }: { bookingId: string }) {
  const { pending, state, run } = useRun();
  return (
    <div className="space-y-2">
      <Feedback state={state} />
      <button type="button" disabled={pending} onClick={() => run(() => openBookingConversationAction(bookingId))} className={secondary}>
        <MessagesSquare className="size-4" aria-hidden="true" />
        Ouvrir la conversation
      </button>
    </div>
  );
}

export function DefaultTemplatesButton() {
  const { pending, state, run } = useRun();
  return (
    <div className="space-y-2">
      <Feedback state={state} />
      <button type="button" disabled={pending} onClick={() => run(() => createDefaultTemplatesAction())} className={primary}>
        Créer les modèles par défaut
      </button>
    </div>
  );
}

export function DeleteTemplateButton({ templateId }: { templateId: string }) {
  const { pending, state, run } = useRun();
  return (
    <div className="space-y-2">
      <Feedback state={state} />
      <button
        type="button"
        disabled={pending}
        onClick={() => {
          if (window.confirm("Supprimer ce modèle ?")) run(() => deleteTemplateAction(templateId));
        }}
        className={secondary}
      >
        Supprimer le modèle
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
  bodies: Partial<Record<"fr" | "es" | "en", string>>;
  subjects: Partial<Record<"fr" | "es" | "en", string>>;
}

const LANGS = [
  { code: "fr", label: "Français (obligatoire)" },
  { code: "es", label: "Espagnol" },
  { code: "en", label: "Anglais" },
] as const;

export function TemplateForm({ t }: { t: TemplateFormValues }) {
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
            Nom du modèle
          </label>
          <input id={`${base}-name`} name="name" defaultValue={field("name", t.name)} maxLength={80} className={input} aria-invalid={e.name ? true : undefined} />
          {e.name && <p className="mt-1 text-caption text-error">{e.name}</p>}
        </div>
        {t.trigger && (
          <div className="flex items-end gap-3">
            <label className="flex h-11 items-center gap-2 font-medium">
              <input type="checkbox" name="enabled" defaultChecked={v ? v.enabled === "on" : t.enabled} className="size-5 accent-brand" />
              Message automatique actif
            </label>
          </div>
        )}
        {t.trigger && t.trigger !== "BOOKING_CONFIRMED" && (
          <div>
            <label htmlFor={`${base}-sendAt`} className="mb-1 block text-micro font-medium">
              Heure d&apos;envoi (heure de Marrakech)
            </label>
            <input id={`${base}-sendAt`} name="sendAt" type="time" defaultValue={field("sendAt", t.sendAt)} className={input} aria-invalid={e.sendAt ? true : undefined} />
            {e.sendAt && <p className="mt-1 text-caption text-error">{e.sendAt}</p>}
          </div>
        )}
        {t.trigger && (
          <div>
            <label htmlFor={`${base}-channel`} className="mb-1 block text-micro font-medium">
              Canal
            </label>
            <select id={`${base}-channel`} name="channel" defaultValue={field("channel", t.channel)} className={input}>
              {(Object.keys(TEMPLATE_CHANNEL_LABEL) as TemplateChannel[]).map((c) => (
                <option key={c} value={c}>
                  {TEMPLATE_CHANNEL_LABEL[c]}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>
      {!t.trigger && <input type="hidden" name="enabled" value="on" />}
      {LANGS.map((l) => (
        <fieldset key={l.code} className="space-y-2 rounded-sm border border-line-soft p-3">
          <legend className="px-1 font-semibold">{l.label}</legend>
          <label htmlFor={`${base}-subject-${l.code}`} className="block text-micro font-medium">
            Objet (e-mail)
          </label>
          <input id={`${base}-subject-${l.code}`} name={`subject_${l.code}`} defaultValue={field(`subject_${l.code}`, t.subjects[l.code] ?? "")} maxLength={200} className={input} aria-invalid={e[`subject_${l.code}`] ? true : undefined} />
          {e[`subject_${l.code}`] && <p className="text-caption text-error">{e[`subject_${l.code}`]}</p>}
          <label htmlFor={`${base}-body-${l.code}`} className="block text-micro font-medium">
            Texte
          </label>
          <textarea id={`${base}-body-${l.code}`} name={`body_${l.code}`} rows={8} defaultValue={field(`body_${l.code}`, t.bodies[l.code] ?? "")} maxLength={4000} className={area} aria-invalid={e[`body_${l.code}`] ? true : undefined} />
          {e[`body_${l.code}`] && <p className="text-caption text-error">{e[`body_${l.code}`]}</p>}
        </fieldset>
      ))}
      <details className="text-caption">
        <summary className="cursor-pointer font-semibold underline underline-offset-2">Champs disponibles</summary>
        <ul className="mt-2 grid gap-1 md:grid-cols-2">
          {PLACEHOLDERS.map((p) => (
            <li key={p}>
              <code className="rounded bg-surface-2 px-1">{`{${p}}`}</code> — {PLACEHOLDER_LABEL[p]}
            </li>
          ))}
        </ul>
        <p className="mt-2 text-ink-muted">{"{prenom?}"} : facultatif (laissé vide sans valeur). {"{{"} et {"}}"} écrivent une accolade. Jamais de code d&apos;accès : ils sont dans le guide, visibles à partir de l&apos;arrivée.</p>
      </details>
      <button type="submit" disabled={pending} className={primary}>
        Enregistrer le modèle
      </button>
    </form>
  );
}

export function ListingAutoForm({ listing }: { listing: { id: string; title: string; autoMessagesEnabled: boolean; autoMessagesOff: AutoMessageTrigger[] } }) {
  const [state, action, pending] = useActionState<MessagingState, FormData>(setListingAutoMessagesAction.bind(null, listing.id), {});
  return (
    <form action={action} className="space-y-2 p-3 md:px-4" data-testid="listing-auto-form">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="flex items-center gap-2 font-semibold">
          <input type="checkbox" name="enabled" defaultChecked={listing.autoMessagesEnabled} className="size-5 accent-brand" />
          {listing.title}
        </label>
        <button type="submit" disabled={pending} className="inline-flex h-9 items-center rounded-sm border border-ink bg-white px-3 text-caption font-semibold hover:bg-surface-2 disabled:opacity-60">
          Enregistrer
        </button>
      </div>
      <Feedback state={state} />
      <fieldset className="flex flex-wrap gap-x-4 gap-y-1 text-caption">
        <legend className="sr-only">Messages automatiques de {listing.title}</legend>
        {TRIGGERS.map((t) => (
          <label key={t} className="flex items-center gap-1">
            <input type="checkbox" name={`on_${t}`} defaultChecked={!listing.autoMessagesOff.includes(t)} className="accent-brand" />
            {TRIGGER_LABEL[t]}
          </label>
        ))}
      </fieldset>
    </form>
  );
}
