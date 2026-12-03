import type { StaffLocale } from ".";

/**
 * The field-by-field validation messages of lib/admin/*-form.ts (written in French, shared with the tests and the
 * worker) in the member's language: the server action maps its fieldErrors through localizeFieldErrors. Fixed
 * messages are looked up as they are; « {label} : … » messages translate the label and the rest; values (numbers,
 * limits) are kept. Unknown messages stay French. Arabic: « à relire par un arabophone ».
 */

type T = { ar: string; en: string };

/** Field labels (the part before « : »). */
const LABELS: Record<string, T> = {
  // lib/server's own forms (syndic V2-5, residents' services V2-6): « Libellé : 1 à 160 caractères. »
  Libellé: { ar: "التسمية", en: "Label" },
  Référence: { ar: "المرجع", en: "Reference" },
  Fournisseur: { ar: "المورّد", en: "Supplier" },
  "Numéro de facture": { ar: "رقم الفاتورة", en: "Invoice number" },
  Lieu: { ar: "المكان", en: "Place" },
  "Titre de la résolution": { ar: "عنوان القرار", en: "Resolution title" },
  "Texte de la résolution": { ar: "نص القرار", en: "Resolution text" },
  "Titre du document": { ar: "عنوان الوثيقة", en: "Document title" },
  "Nom de la copropriété": { ar: "اسم الملكية المشتركة", en: "Name of the co-ownership" },
  "Nom du bâtiment": { ar: "اسم المبنى", en: "Building name" },
  "Numéro du lot": { ar: "رقم القسمة", en: "Lot number" },
  "Nom de la clé": { ar: "اسم المفتاح", en: "Key name" },
  "Nom du copropriétaire": { ar: "اسم المالك المشترك", en: "Co-owner's name" },
  "Nom du mandataire": { ar: "اسم الوكيل", en: "Proxy holder's name" },
  Prestataire: { ar: "مقدّم الخدمة", en: "Provider" },
  Observations: { ar: "الملاحظات", en: "Remarks" },
  "Note interne": { ar: "ملاحظة داخلية", en: "Internal note" },
  Objet: { ar: "الموضوع", en: "Subject" },
  Adresse: { ar: "العنوان", en: "Address" },
  Adultes: { ar: "البالغون", en: "Adults" },
  Animaux: { ar: "الحيوانات", en: "Pets" },
  Arrivée: { ar: "الوصول", en: "Arrival" },
  Bébés: { ar: "الرضّع", en: "Infants" },
  Bien: { ar: "العقار", en: "Property" },
  Chambres: { ar: "الغرف", en: "Bedrooms" },
  Commentaire: { ar: "التعليق", en: "Comment" },
  Commission: { ar: "العمولة", en: "Commission" },
  Consignes: { ar: "التعليمات", en: "Instructions" },
  "Dernière nuit": { ar: "الليلة الأخيرة", en: "Last night" },
  Description: { ar: "الوصف", en: "Description" },
  "Dont frais de ménage": { ar: "منها رسوم التنظيف", en: "Of which cleaning fee" },
  Départ: { ar: "المغادرة", en: "Departure" },
  "E-mail": { ar: "البريد الإلكتروني", en: "E-mail" },
  Enfants: { ar: "الأطفال", en: "Children" },
  "Frais de ménage": { ar: "رسوم التنظيف", en: "Cleaning fee" },
  Latitude: { ar: "خط العرض", en: "Latitude" },
  Lits: { ar: "الأسرّة", en: "Beds" },
  Longitude: { ar: "خط الطول", en: "Longitude" },
  "Montant total": { ar: "المبلغ الإجمالي", en: "Total amount" },
  Motif: { ar: "السبب", en: "Reason" },
  Nom: { ar: "الاسم", en: "Name" },
  "Nom du point": { ar: "اسم النقطة", en: "Name of the point" },
  "Nom du voyageur": { ar: "اسم المسافر", en: "Guest's name" },
  Note: { ar: "الملاحظة", en: "Note" },
  "Numéro d'autorisation": { ar: "رقم الترخيص", en: "Authorisation number" },
  "Première nuit": { ar: "الليلة الأولى", en: "First night" },
  Priorité: { ar: "الأولوية", en: "Priority" },
  "Prix par nuit": { ar: "السعر لليلة", en: "Price per night" },
  Propriétaire: { ar: "المالك", en: "Owner" },
  Quartier: { ar: "الحي", en: "Neighbourhood" },
  "Règlement intérieur": { ar: "النظام الداخلي", en: "House rules" },
  "Référence de la plateforme": { ar: "مرجع المنصة", en: "Platform reference" },
  "Salles de bain": { ar: "الحمّامات", en: "Bathrooms" },
  "Séjour minimum": { ar: "الحد الأدنى للإقامة", en: "Minimum stay" },
  Titre: { ar: "العنوان", en: "Title" },
  Téléphone: { ar: "الهاتف", en: "Phone" },
  Ville: { ar: "المدينة", en: "City" },
  Voyageurs: { ar: "المسافرون", en: "Guests" },
  Agent: { ar: "العون", en: "Agent" },
  Ajustement: { ar: "التعديل", en: "Adjustment" },
  "Biens concernés": { ar: "العقارات المعنية", en: "Properties concerned" },
  Canal: { ar: "القناة", en: "Channel" },
  Catégorie: { ar: "الفئة", en: "Category" },
  Coût: { ar: "التكلفة", en: "Cost" },
  Date: { ar: "التاريخ", en: "Date" },
  "Date d'expiration": { ar: "تاريخ الانتهاء", en: "Expiry date" },
  Début: { ar: "البداية", en: "Start" },
  "En attente": { ar: "في الانتظار", en: "Waiting" },
  Fin: { ar: "النهاية", en: "End" },
  Plateforme: { ar: "المنصة", en: "Platform" },
  Pourcentage: { ar: "النسبة", en: "Percentage" },
  Statut: { ar: "الحالة", en: "Status" },
  Type: { ar: "النوع", en: "Type" },
  "Type de gestion": { ar: "نوع التسيير", en: "Management type" },
  "Type de logement": { ar: "نوع المسكن", en: "Home type" },
  Équipements: { ar: "التجهيزات", en: "Amenities" },
};

/** What follows « {label} : », with its values as {placeholders}. */
const RESTS: Record<string, T> = {
  // With a final period: the messages of lib/server's text() helpers.
  "{min} à {max} caractères.": { ar: "من {min} إلى {max} حرف.", en: "{min} to {max} characters." },
  "{max} caractères au maximum.": { ar: "{max} حرف على الأكثر.", en: "{max} characters at most." },
  "champ obligatoire": { ar: "حقل إلزامي", en: "required field" },
  "choisissez dans la liste": { ar: "اختر من القائمة", en: "choose from the list" },
  "date invalide": { ar: "تاريخ غير صالح", en: "invalid date" },
  "caractères non autorisés": { ar: "حروف غير مسموح بها", en: "characters not allowed" },
  "nombre entier attendu": { ar: "يُنتظر عدد صحيح", en: "whole number expected" },
  "montant trop élevé": { ar: "مبلغ مرتفع جدًا", en: "amount too high" },
  "montant en dirhams attendu (ex. 1200 ou 1200,50)": { ar: "يُنتظر مبلغ بالدرهم (مثلًا 1200 أو 1200,50)", en: "amount in dirhams expected (e.g. 1200 or 1200.50)" },
  "nombre décimal attendu (ex. 31,6295)": { ar: "يُنتظر عدد عشري (مثلًا 31,6295)", en: "decimal number expected (e.g. 31.6295)" },
  "{max} caractères au maximum": { ar: "{max} حرف على الأكثر", en: "{max} characters at most" },
  "au moins {min} caractères": { ar: "{min} حروف على الأقل", en: "at least {min} characters" },
  "{min} MAD minimum": { ar: "{min} درهم على الأقل", en: "MAD {min} minimum" },
  "entre {min} et {max}": { ar: "بين {min} و{max}", en: "between {min} and {max}" },
  "valeur invalide": { ar: "قيمة غير صالحة", en: "invalid value" },
  "écrivez quelque chose.": { ar: "اكتب شيئًا.", en: "write something." },
  "pourcentage entre 0 et 100 (ex. 20 ou 17,5)": { ar: "نسبة بين 0 و100 (مثلًا 20 أو 17,5)", en: "percentage between 0 and 100 (e.g. 20 or 17.5)" },
  "1 000 000 MAD au maximum": { ar: "1 000 000 درهم على الأكثر", en: "MAD 1,000,000 at most" },
  "indiquez le montant à refacturer au propriétaire": { ar: "أدخل المبلغ المُعاد فوترته على المالك", en: "give the amount to rebill to the owner" },
  "un montant en dirhams, par exemple 350 ou 1 250,50": { ar: "مبلغ بالدرهم، مثلًا 350 أو 1 250,50", en: "an amount in dirhams, for example 350 or 1,250.50" },
  "choisissez un jour": { ar: "اختر يومًا", en: "choose a day" },
  "obligatoire avec un numéro d'autorisation": { ar: "إلزامي مع رقم الترخيص", en: "required with an authorisation number" },
  "obligatoire avec une date d'expiration": { ar: "إلزامي مع تاريخ الانتهاء", en: "required with an expiry date" },
  "deux ans au maximum après la première nuit": { ar: "سنتان على الأكثر بعد الليلة الأولى", en: "two years at most after the first night" },
  "le même jour que la première nuit ou après": { ar: "اليوم نفسه للّيلة الأولى أو بعده", en: "the same day as the first night or later" },
  "une règle annuelle dure moins d'un an": { ar: "القاعدة السنوية تدوم أقل من سنة", en: "a yearly rule lasts less than a year" },
  "pas plus que le montant total": { ar: "ليس أكثر من المبلغ الإجمالي", en: "no more than the total amount" },
  "heure au format HH:MM": { ar: "الساعة بصيغة HH:MM", en: "time in HH:MM format" },
  "après l'arrivée": { ar: "بعد الوصول", en: "after arrival" },
  "après l'heure de début": { ar: "بعد ساعة البداية", en: "after the start time" },
  "adresse invalide": { ar: "عنوان غير صالح", en: "invalid address" },
  "d'une pièce ou d'un prestataire ?": { ar: "قطعة غيار أم مقدم خدمة؟", en: "a part or a provider?" },
  "obligatoire avec les frais de ménage": { ar: "إلزامي مع رسوم التنظيف", en: "required with the cleaning fee" },
  "supérieur à 0 MAD": { ar: "أكبر من 0 درهم", en: "more than MAD 0" },
  "entre -90 et +500": { ar: "بين ‎-90 و‎+500", en: "between -90 and +500" },
  "indiquez un ajustement, ou un séjour minimum pour une règle sans changement de prix": {
    ar: "أدخل تعديلًا، أو حدًا أدنى للإقامة لقاعدة دون تغيير في السعر",
    en: "give an adjustment, or a minimum stay for a rule without a price change",
  },
  "nombre attendu, avec son signe (ex. +20 ou -10)": { ar: "يُنتظر عدد بإشارته (مثلًا ‎+20 أو ‎-10)", en: "number expected, with its sign (e.g. +20 or -10)" },
  "1 MAD au minimum": { ar: "1 درهم على الأقل", en: "MAD 1 minimum" },
  "montant en dirhams attendu (ex. 1500 ou 1500,50)": { ar: "يُنتظر مبلغ بالدرهم (مثلًا 1500 أو 1500,50)", en: "amount in dirhams expected (e.g. 1500 or 1500.50)" },
  "lettres, chiffres et . _ - / # seulement": { ar: "حروف وأرقام و . _ - / # فقط", en: "letters, digits and . _ - / # only" },
  "nombre entier ou demi (ex. 1,5)": { ar: "عدد صحيح أو نصف (مثلًا 1,5)", en: "whole or half number (e.g. 1.5)" },
  "choisissez saison ou événement": { ar: "اختر موسمًا أو حدثًا", en: "choose season or event" },
  "décrivez la panne en quelques mots": { ar: "صف العطل في بضع كلمات", en: "describe the breakdown in a few words" },
  "obligatoire pour une tâche « Autre »": { ar: "إلزامي لمهمة « أخرى »", en: "required for an « Other » task" },
  "indiquez un téléphone ou un e-mail pour joindre le voyageur": { ar: "أدخل هاتفًا أو بريدًا إلكترونيًا للتواصل مع المسافر", en: "give a phone or an e-mail to reach the guest" },
  "numéro invalide (ex. +212 6 12 34 56 78)": { ar: "رقم غير صالح (مثلًا ‎+212 6 12 34 56 78)", en: "invalid number (e.g. +212 6 12 34 56 78)" },
  "100 au maximum": { ar: "100 على الأكثر", en: "100 at most" },
  "cochez au moins un bien": { ar: "حدّد عقارًا واحدًا على الأقل", en: "tick at least one property" },
  "un prix fixe s'applique à un seul bien (utilisez un pourcentage pour plusieurs biens)": {
    ar: "السعر الثابت يُطبَّق على عقار واحد (استعمل نسبة لعدة عقارات)",
    en: "a fixed price applies to one property (use a percentage for several properties)",
  },
};

/** Messages without « label : ». */
const FIXED: Record<string, T> = {
  "Tâche introuvable": { ar: "المهمة غير موجودة", en: "Task not found" },
  "Indiquez la raison de l'annulation (500 caractères au plus).": { ar: "أدخل سبب الإلغاء (500 حرف على الأكثر).", en: "Give the reason for the cancellation (500 characters at most)." },
  "Décrivez le problème (5 à 4000 caractères).": { ar: "صف المشكلة (من 5 إلى 4000 حرف).", en: "Describe the problem (5 to 4000 characters)." },
};

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const REST_PATTERNS = Object.entries(RESTS).map(([fr, t]) => {
  const names = [...fr.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
  return { t, names, re: new RegExp(`^${fr.split(/\{\w+\}/).map(escape).join("(.+?)")}$`) };
});

/** One validation message in the member's language (French: unchanged). */
export function fieldErrorText(message: string, locale: StaffLocale): string {
  if (locale === "fr") return message;
  if (FIXED[message]) return FIXED[message][locale];
  const i = message.indexOf(" : ");
  if (i < 0) return message;
  const label = message.slice(0, i);
  const rest = message.slice(i + 3);
  const l = LABELS[label]?.[locale] ?? label;
  for (const { t, names, re } of REST_PATTERNS) {
    const m = re.exec(rest);
    if (m) return `${l}: ${t[locale].replace(/\{(\w+)\}/g, (all, k: string) => (names.includes(k) ? m[names.indexOf(k) + 1] : all))}`;
  }
  return message;
}

/**
 * A validation message thrown by lib/server (AppError), translated only when it is fully known — a fixed message, or a
 * known label with a known rule: never half French (null otherwise, the caller keeps the message as thrown).
 */
export function knownFieldErrorText(message: string, locale: StaffLocale): string | null {
  if (locale === "fr") return null;
  if (FIXED[message]) return FIXED[message][locale];
  const i = message.indexOf(" : ");
  if (i < 0 || !LABELS[message.slice(0, i)]) return null;
  const out = fieldErrorText(message, locale);
  return out === message ? null : out;
}

/** A form's fieldErrors in the member's language. */
export function localizeFieldErrors<E extends Partial<Record<string, string>>>(errors: E, locale: StaffLocale | undefined): E {
  if (!locale || locale === "fr") return errors;
  return Object.fromEntries(Object.entries(errors).map(([k, v]) => [k, typeof v === "string" ? fieldErrorText(v, locale) : v])) as E;
}

export const FIELD_TEXTS = { LABELS, RESTS, FIXED };
