import type { AutoMessageTrigger, TemplateChannel } from "../generated/prisma/enums";
import { MORE_DEFAULTS } from "./defaults-i18n";
import type { LocalizedTexts } from "./template";

/**
 * Sigma's default message templates (Lot 8) in the seven guest languages (French, Spanish and English here; Italian,
 * Dutch, German and Arabic in defaults-i18n.ts): the automatic messages of a stay and a few replies for the composer. Sigma's own wording — warm, short, vouvoiement —, no code ever (only the guide link).
 * An organization gets them from Messagerie → Modèles (« Créer les modèles par défaut ») and changes them freely; the
 * seed adds them to the demo organization.
 */

export interface DefaultTemplate {
  trigger: AutoMessageTrigger | null;
  name: string;
  channel?: TemplateChannel;
  bodies: Required<LocalizedTexts>;
  subjects: Required<LocalizedTexts>;
}

type Base = Omit<DefaultTemplate, "bodies" | "subjects"> & { bodies: Record<"fr" | "es" | "en", string>; subjects: Record<"fr" | "es" | "en", string> };

const BASE_TEMPLATES: readonly Base[] = [
  {
    trigger: "BOOKING_CONFIRMED",
    name: "Réservation confirmée",
    subjects: { fr: "Votre séjour à {logement} est confirmé", es: "Su estancia en {logement} está confirmada", en: "Your stay at {logement} is confirmed" },
    bodies: {
      fr: "Bonjour {prenom?},\n\nMerci d'avoir choisi Sigma\u202f! Votre séjour à {logement} du {date_arrivee} au {date_depart} est bien confirmé.\n\nQuelques jours avant votre arrivée, vous recevrez votre guide d'accueil avec toutes les informations pratiques. Une question d'ici là\u202f? Répondez simplement à ce message.\n\nÀ très bientôt à Marrakech,\nL'équipe Sigma",
      es: "Hola {prenom?}:\n\n¡Gracias por elegir Sigma! Su estancia en {logement} del {date_arrivee} al {date_depart} está confirmada.\n\nUnos días antes de su llegada recibirá su guía de bienvenida con toda la información práctica. ¿Alguna pregunta? Responda a este mensaje.\n\nHasta pronto en Marrakech,\nEl equipo Sigma",
      en: "Hello {prenom?},\n\nThank you for choosing Sigma! Your stay at {logement} from {date_arrivee} to {date_depart} is confirmed.\n\nA few days before you arrive, you will receive your welcome guide with all the practical details. Any question in the meantime? Just reply to this message.\n\nSee you soon in Marrakech,\nThe Sigma team",
    },
  },
  {
    trigger: "BEFORE_ARRIVAL_3D",
    name: "J-3 : préparer l'arrivée",
    subjects: { fr: "Votre arrivée à {logement} approche", es: "Su llegada a {logement} se acerca", en: "Your arrival at {logement} is coming up" },
    bodies: {
      fr: "Bonjour {prenom?},\n\nPlus que trois jours avant votre arrivée à {logement}\u202f! Votre guide d'accueil est prêt\u00a0: {lien_guide}\n\nVous y trouverez l'adresse, l'itinéraire et nos bonnes adresses. Besoin d'un transfert depuis l'aéroport, d'un chef ou d'un hammam\u202f? Tout se réserve depuis le guide.\n\nGagnez du temps à l'arrivée\u00a0: faites votre enregistrement en ligne (voyageurs, photo des pièces d'identité, règlement intérieur, heure d'arrivée)\u00a0: {lien_enregistrement}\n\nL'équipe Sigma",
      es: "Hola {prenom?}:\n\n¡Solo quedan tres días para su llegada a {logement}! Su guía de bienvenida está lista: {lien_guide}\n\nEn ella encontrará la dirección, el itinerario y nuestras recomendaciones. ¿Necesita un traslado desde el aeropuerto, un chef o un hammam? Todo se reserva desde la guía.\n\nAhorre tiempo a la llegada: haga su registro en línea (viajeros, foto de los documentos de identidad, reglamento interno, hora de llegada): {lien_enregistrement}\n\nEl equipo Sigma",
      en: "Hello {prenom?},\n\nOnly three days until you arrive at {logement}! Your welcome guide is ready: {lien_guide}\n\nYou will find the address, directions and our favourite places. Need an airport transfer, a private chef or a hammam? Everything can be booked from the guide.\n\nSave time on arrival: do your online check-in (travellers, photo of your ID, house rules, arrival time): {lien_enregistrement}\n\nThe Sigma team",
    },
  },
  {
    trigger: "BEFORE_ARRIVAL_1D",
    name: "J-1 : veille de l'arrivée",
    subjects: { fr: "À demain à {logement}", es: "Hasta mañana en {logement}", en: "See you tomorrow at {logement}" },
    bodies: {
      fr: "Bonjour {prenom?},\n\nNous vous attendons demain à {logement}, à partir de {heure_arrivee}. Les codes d'accès apparaîtront dans votre guide le jour de l'arrivée\u00a0: {lien_guide}\n\nUn imprévu sur la route\u202f? Écrivez-nous ou appelez la conciergerie au {conciergerie?}.\n\nBon voyage\u202f!\nL'équipe Sigma",
      es: "Hola {prenom?}:\n\nLe esperamos mañana en {logement}, a partir de las {heure_arrivee}. Los códigos de acceso aparecerán en su guía el día de la llegada: {lien_guide}\n\n¿Algún imprevisto en el camino? Escríbanos o llame a la conserjería al {conciergerie?}.\n\n¡Buen viaje!\nEl equipo Sigma",
      en: "Hello {prenom?},\n\nWe look forward to welcoming you tomorrow at {logement}, from {heure_arrivee}. The access codes will appear in your guide on the day of arrival: {lien_guide}\n\nAny delay on the way? Message us or call the concierge on {conciergerie?}.\n\nSafe travels!\nThe Sigma team",
    },
  },
  {
    trigger: "ARRIVAL_DAY",
    name: "Jour de l'arrivée",
    subjects: { fr: "Bienvenue à {logement}", es: "Bienvenido a {logement}", en: "Welcome to {logement}" },
    bodies: {
      fr: "Bonjour {prenom?},\n\nC'est le grand jour\u202f! {logement} vous attend à partir de {heure_arrivee}. Vos codes d'accès et le Wi-Fi ({wifi?}) sont dans votre guide à partir de cette heure-là\u00a0: {lien_guide}\n\nNous restons joignables toute la journée.\nL'équipe Sigma",
      es: "Hola {prenom?}:\n\n¡Hoy es el gran día! {logement} le espera a partir de las {heure_arrivee}. Sus códigos de acceso y el wifi ({wifi?}) estarán en su guía desde esa hora: {lien_guide}\n\nEstamos disponibles todo el día.\nEl equipo Sigma",
      en: "Hello {prenom?},\n\nToday is the day! {logement} is ready for you from {heure_arrivee}. Your access codes and the Wi-Fi ({wifi?}) are in your guide from that time: {lien_guide}\n\nWe are available all day.\nThe Sigma team",
    },
  },
  {
    trigger: "MID_STAY",
    name: "Milieu de séjour",
    subjects: { fr: "Tout se passe bien\u202f?", es: "¿Todo bien?", en: "Is everything all right?" },
    bodies: {
      fr: "Bonjour {prenom?},\n\nNous espérons que vous profitez de {logement} et de Marrakech. Tout se passe bien\u202f? S'il manque quoi que ce soit, dites-le-nous\u00a0: nous intervenons rapidement.\n\nEnvie d'une excursion dans l'Atlas ou d'un dîner préparé sur place\u202f? Votre guide\u00a0: {lien_guide}\nL'équipe Sigma",
      es: "Hola {prenom?}:\n\nEsperamos que esté disfrutando de {logement} y de Marrakech. ¿Va todo bien? Si le falta algo, díganoslo: intervenimos rápidamente.\n\n¿Le apetece una excursión al Atlas o una cena preparada en casa? Su guía: {lien_guide}\nEl equipo Sigma",
      en: "Hello {prenom?},\n\nWe hope you are enjoying {logement} and Marrakech. Is everything all right? If anything is missing, let us know: we act quickly.\n\nFancy a trip to the Atlas or a dinner cooked at home? Your guide: {lien_guide}\nThe Sigma team",
    },
  },
  {
    trigger: "DEPARTURE_DAY",
    name: "Jour du départ",
    subjects: { fr: "Votre départ aujourd'hui", es: "Su salida hoy", en: "Your departure today" },
    bodies: {
      fr: "Bonjour {prenom?},\n\nPetit rappel\u00a0: le départ de {logement} est prévu avant {heure_depart} aujourd'hui. Il suffit de laisser les clés comme indiqué dans votre guide et de fermer la porte derrière vous.\n\nBesoin d'un transfert vers l'aéroport\u202f? Répondez à ce message.\nMerci et bon retour\u202f!\nL'équipe Sigma",
      es: "Hola {prenom?}:\n\nLe recordamos que la salida de {logement} está prevista antes de las {heure_depart} hoy. Solo tiene que dejar las llaves como se indica en su guía y cerrar la puerta al salir.\n\n¿Necesita un traslado al aeropuerto? Responda a este mensaje.\n¡Gracias y buen viaje de vuelta!\nEl equipo Sigma",
      en: "Hello {prenom?},\n\nA quick reminder: check-out from {logement} is before {heure_depart} today. Just leave the keys as described in your guide and close the door behind you.\n\nNeed a transfer to the airport? Reply to this message.\nThank you and safe travels home!\nThe Sigma team",
    },
  },
  {
    trigger: "AFTER_DEPARTURE_1D",
    name: "Lendemain du départ : avis",
    subjects: { fr: "Merci pour votre séjour", es: "Gracias por su estancia", en: "Thank you for your stay" },
    bodies: {
      fr: "Bonjour {prenom?},\n\nMerci d'avoir séjourné à {logement}\u202f! Nous espérons que Marrakech vous a plu.\n\nVotre avis compte beaucoup pour notre petite équipe\u00a0: donnez-le-nous en deux minutes depuis votre guide\u00a0: {lien_avis}\n\nVous avez réservé sur une plateforme\u202f? Quelques mots là-bas nous aident aussi énormément. Et si quelque chose n'était pas parfait, dites-le-nous directement pour que nous puissions nous améliorer.\n\nAu plaisir de vous accueillir à nouveau,\nL'équipe Sigma",
      es: "Hola {prenom?}:\n\n¡Gracias por alojarse en {logement}! Esperamos que haya disfrutado de Marrakech.\n\nSu opinión es muy importante para nuestro pequeño equipo: compártala en dos minutos desde su guía: {lien_avis}\n\n¿Reservó en una plataforma? Unas palabras allí también nos ayudan muchísimo. Y si algo no fue perfecto, díganoslo directamente para poder mejorar.\n\nEsperamos recibirle de nuevo,\nEl equipo Sigma",
      en: "Hello {prenom?},\n\nThank you for staying at {logement}! We hope you enjoyed Marrakech.\n\nYour review means a lot to our small team: share it in two minutes from your guide: {lien_avis}\n\nDid you book on a platform? A few words there help us enormously too. And if anything was not perfect, please tell us directly so we can improve.\n\nWe would love to welcome you again,\nThe Sigma team",
    },
  },
  {
    trigger: null,
    name: "Arrivée anticipée",
    subjects: { fr: "Votre arrivée", es: "Su llegada", en: "Your arrival" },
    bodies: {
      fr: "Bonjour {prenom?},\n\nNous regardons avec l'équipe de ménage si {logement} peut être prêt plus tôt et nous revenons vers vous dans la journée. En attendant, vous pouvez déposer vos bagages à la conciergerie.\nL'équipe Sigma",
      es: "Hola {prenom?}:\n\nEstamos viendo con el equipo de limpieza si {logement} puede estar listo antes y le respondemos hoy mismo. Mientras tanto, puede dejar su equipaje en la conserjería.\nEl equipo Sigma",
      en: "Hello {prenom?},\n\nWe are checking with the cleaning team whether {logement} can be ready earlier and will get back to you today. Meanwhile, you can leave your luggage at the concierge.\nThe Sigma team",
    },
  },
  {
    trigger: null,
    name: "Transfert aéroport",
    subjects: { fr: "Transfert depuis l'aéroport", es: "Traslado desde el aeropuerto", en: "Airport transfer" },
    bodies: {
      fr: "Bonjour {prenom?},\n\nAvec plaisir\u202f! Pouvez-vous nous indiquer votre numéro de vol, l'heure d'atterrissage et le nombre de voyageurs\u202f? Le chauffeur vous attendra à la sortie avec un panneau à votre nom.\nL'équipe Sigma",
      es: "Hola {prenom?}:\n\n¡Con mucho gusto! ¿Nos indica su número de vuelo, la hora de llegada y el número de viajeros? El conductor le esperará a la salida con un cartel con su nombre.\nEl equipo Sigma",
      en: "Hello {prenom?},\n\nWith pleasure! Could you send us your flight number, landing time and the number of travellers? The driver will wait for you at the exit with a sign showing your name.\nThe Sigma team",
    },
  },
  {
    trigger: null,
    name: "Merci",
    subjects: { fr: "Merci", es: "Gracias", en: "Thank you" },
    bodies: {
      fr: "Merci {prenom?}, c'est noté\u202f! Nous restons à votre disposition.\nL'équipe Sigma",
      es: "¡Gracias {prenom?}, anotado! Quedamos a su disposición.\nEl equipo Sigma",
      en: "Thank you {prenom?}, noted! We remain at your disposal.\nThe Sigma team",
    },
  },
];

export const DEFAULT_TEMPLATES: readonly DefaultTemplate[] = BASE_TEMPLATES.map((t) => {
  const more = MORE_DEFAULTS[t.name];
  if (!more) throw new Error(`default template « ${t.name} » has no Italian, Dutch, German and Arabic texts (defaults-i18n.ts)`);
  return { ...t, bodies: { ...t.bodies, ...more.bodies }, subjects: { ...t.subjects, ...more.subjects } };
});
