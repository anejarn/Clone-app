import type { AutoMessageStatus, AutoMessageTrigger, ConversationStatus, MessageChannel, MessageDelivery, TemplateChannel } from "../generated/prisma/enums";

/** French labels of the Messagerie (Lot 8), for the back-office. Pure. */

export const CHANNEL_LABEL: Record<MessageChannel, string> = {
  EMAIL: "E-mail",
  WHATSAPP: "WhatsApp",
  AIRBNB: "Airbnb",
  BOOKING: "Booking.com",
  AGODA: "Agoda",
  TRIPCOM: "Trip.com",
  SMS: "SMS",
  NOTE: "Note interne",
};

export const MESSAGE_CHANNELS: readonly MessageChannel[] = ["EMAIL", "WHATSAPP", "AIRBNB", "BOOKING", "AGODA", "TRIPCOM", "SMS", "NOTE"];

/** URL values of the channel filter (?canal=whatsapp). */
export const CHANNEL_PARAM: Record<string, MessageChannel> = { email: "EMAIL", whatsapp: "WHATSAPP", airbnb: "AIRBNB", booking: "BOOKING", agoda: "AGODA", tripcom: "TRIPCOM", sms: "SMS" };

export const CONVERSATION_STATUS_LABEL: Record<ConversationStatus, string> = { OPEN: "À traiter", PENDING: "En attente", CLOSED: "Fermée" };
export const CONVERSATION_STATUS_PARAM: Record<string, ConversationStatus> = { ouvertes: "OPEN", attente: "PENDING", fermees: "CLOSED" };

export const DELIVERY_LABEL: Record<MessageDelivery, string> = {
  QUEUED: "En cours d'envoi",
  SENT: "Envoyé",
  DELIVERED: "Remis",
  FAILED: "Échec",
  MANUAL: "À envoyer à la main",
};

export const TRIGGER_LABEL: Record<AutoMessageTrigger, string> = {
  BOOKING_CONFIRMED: "Réservation confirmée",
  BEFORE_ARRIVAL_3D: "3 jours avant l'arrivée (J-3)",
  BEFORE_ARRIVAL_1D: "La veille de l'arrivée (J-1)",
  ARRIVAL_DAY: "Matin de l'arrivée",
  MID_STAY: "Milieu de séjour (4 nuits et plus)",
  DEPARTURE_DAY: "Jour du départ (rappel)",
  AFTER_DEPARTURE_1D: "Lendemain du départ (avis)",
};

export const TRIGGER_SHORT: Record<AutoMessageTrigger, string> = {
  BOOKING_CONFIRMED: "Confirmation",
  BEFORE_ARRIVAL_3D: "J-3",
  BEFORE_ARRIVAL_1D: "J-1",
  ARRIVAL_DAY: "Arrivée",
  MID_STAY: "Mi-séjour",
  DEPARTURE_DAY: "Départ",
  AFTER_DEPARTURE_1D: "J+1 avis",
};

export const TRIGGERS: readonly AutoMessageTrigger[] = ["BOOKING_CONFIRMED", "BEFORE_ARRIVAL_3D", "BEFORE_ARRIVAL_1D", "ARRIVAL_DAY", "MID_STAY", "DEPARTURE_DAY", "AFTER_DEPARTURE_1D"];

export const AUTO_STATUS_LABEL: Record<AutoMessageStatus, string> = { SCHEDULED: "Planifié", CREATED: "Créé", SKIPPED: "Non envoyé", CANCELLED: "Annulé" };

export const SKIP_REASON_LABEL: Record<string, string> = {
  LATE: "trop tard (réservation faite après ce moment)",
  COVERED: "couvert par un autre message envoyé au même moment",
  BACKFILL: "réservation antérieure à la mise en service",
  DISABLED: "désactivé pour ce bien ou ce modèle",
  NO_TEMPLATE: "aucun modèle",
  BY_HAND: "écarté par un associé",
  SHORT_STAY: "séjour de moins de 4 nuits",
};

export const TEMPLATE_CHANNEL_LABEL: Record<TemplateChannel, string> = {
  AUTO: "Automatique (plateforme de la réservation, sinon WhatsApp, sinon e-mail)",
  WHATSAPP: "WhatsApp",
  EMAIL: "E-mail",
  PLATFORM: "Messagerie de la plateforme",
};
