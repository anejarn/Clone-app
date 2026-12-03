import type { StaffLocale } from ".";

/**
 * Texts computed in French by pure modules and kept as such (a price suggestion's reasons — lib/revenue/rules.ts —,
 * a compliance check's detail — lib/quality/compliance.ts —, the values of a price reminder —
 * lib/channels/price-reminders.ts), shown to the team in its language. Same method as the business errors
 * (./errors/templates.ts): the French template with its values as {placeholders}, and its translations; a text is
 * matched against the templates and the translation filled with the same values (amounts « 1 200 MAD », percentages
 * and dates stay in the project's formats). {n}, {m} and {days} only match whole numbers. A text may end with known
 * tails (« ; séjour minimum 2 nuits ») translated apart. Never half translated: what matches nothing stays French.
 * Stored rows need no migration. Arabic: « à relire par un arabophone ». tests/unit/staff-computed.test.ts.
 */

type T = Record<StaffLocale, string>;

export const STAFF_COMPUTED_TEMPLATES: readonly T[] = [
  // lib/revenue/rules.ts
  { fr: "Événement « {name} » {delta}", en: "Event “{name}” {delta}", ar: "حدث « {name} » {delta}" },
  { fr: "Remplissage du logement élevé ({occ}) {delta}", en: "High occupancy of the home ({occ}) {delta}", ar: "نسبة ملء المسكن مرتفعة ({occ}) {delta}" },
  { fr: "Remplissage du logement faible ({occ}) {delta}", en: "Low occupancy of the home ({occ}) {delta}", ar: "نسبة ملء المسكن منخفضة ({occ}) {delta}" },
  { fr: "Remplissage de l'agence élevé ({occ}) {delta}", en: "High occupancy of the agency ({occ}) {delta}", ar: "نسبة ملء الوكالة مرتفعة ({occ}) {delta}" },
  { fr: "Remplissage de l'agence faible ({occ}) {delta}", en: "Low occupancy of the agency ({occ}) {delta}", ar: "نسبة ملء الوكالة منخفضة ({occ}) {delta}" },
  { fr: "Dernière minute (ce soir) {delta}", en: "Last minute (tonight) {delta}", ar: "اللحظة الأخيرة (هذه الليلة) {delta}" },
  { fr: "Dernière minute (dans {n} j) {delta}", en: "Last minute (in {n} d) {delta}", ar: "اللحظة الأخيرة (بعد {n} يوم) {delta}" },
  { fr: "Réservation lointaine (dans {n} j) {delta}", en: "Far-off booking (in {n} d) {delta}", ar: "حجز بعيد (بعد {n} يوم) {delta}" },
  { fr: "Nuit isolée entre deux réservations ({n})", en: "Isolated night between two bookings ({n})", ar: "ليلة معزولة بين حجزين ({n})" },
  { fr: "Nuits isolées entre deux réservations ({n})", en: "Isolated nights between two bookings ({n})", ar: "ليالٍ معزولة بين حجزين ({n})" },
  { fr: "Nuit isolée entre deux réservations ({n}) {delta}", en: "Isolated night between two bookings ({n}) {delta}", ar: "ليلة معزولة بين حجزين ({n}) {delta}" },
  { fr: "Nuits isolées entre deux réservations ({n}) {delta}", en: "Isolated nights between two bookings ({n}) {delta}", ar: "ليالٍ معزولة بين حجزين ({n}) {delta}" },
  {
    fr: "Marché du quartier : médiane {median} ({n} comparable, remplissage {occ}), poids {weight} {delta}",
    en: "Neighbourhood market: median {median} ({n} comparable, occupancy {occ}), weight {weight} {delta}",
    ar: "سوق الحي: الوسيط {median} ({n} مسكن مماثل، نسبة الملء {occ})، الوزن {weight} {delta}",
  },
  {
    fr: "Marché du quartier : médiane {median} ({n} comparables, remplissage {occ}), poids {weight} {delta}",
    en: "Neighbourhood market: median {median} ({n} comparables, occupancy {occ}), weight {weight} {delta}",
    ar: "سوق الحي: الوسيط {median} ({n} مساكن مماثلة، نسبة الملء {occ})، الوزن {weight} {delta}",
  },
  { fr: "Ramené au prix plancher ({price})", en: "Raised to the floor price ({price})", ar: "رُفع إلى السعر الأدنى ({price})" },
  { fr: "Ramené au prix plafond ({price})", en: "Lowered to the ceiling price ({price})", ar: "خُفض إلى السعر الأقصى ({price})" },
  // lib/quality/compliance.ts
  { fr: "Autorisation 80-14 : demande en cours (aucun numéro).", en: "Law 80-14 licence: application in progress (no number).", ar: "ترخيص 80-14: الطلب قيد الدراسة (بدون رقم)." },
  { fr: "Autorisation 80-14 n° {number} : date d'expiration non renseignée.", en: "Law 80-14 licence no. {number}: expiry date not entered.", ar: "ترخيص 80-14 رقم {number}: تاريخ الانتهاء غير مدخل." },
  { fr: "Autorisation 80-14 n° {number} expirée le {date}.", en: "Law 80-14 licence no. {number} expired on {date}.", ar: "ترخيص 80-14 رقم {number} انتهى يوم {date}." },
  { fr: "Autorisation 80-14 n° {number} valable jusqu'au {date} : à renouveler.", en: "Law 80-14 licence no. {number} valid until {date}: to be renewed.", ar: "ترخيص 80-14 رقم {number} صالح إلى غاية {date}: يجب تجديده." },
  { fr: "Autorisation 80-14 n° {number} valable jusqu'au {date}.", en: "Law 80-14 licence no. {number} valid until {date}.", ar: "ترخيص 80-14 رقم {number} صالح إلى غاية {date}." },
  { fr: "Déclarations voyageurs : aucun séjour terminé sur les {days} derniers jours.", en: "Guest declarations: no stay ended in the last {days} days.", ar: "التصريح بالمسافرين: لم تنتهِ أي إقامة خلال الأيام الـ {days} الأخيرة." },
  { fr: "Déclarations voyageurs à jour : {n} séjour(s) déclaré(s) sur les {days} derniers jours.", en: "Guest declarations up to date: {n} stay(s) declared over the last {days} days.", ar: "التصريح بالمسافرين محيَّن: {n} إقامة مصرح بها خلال الأيام الـ {days} الأخيرة." },
  { fr: "Déclarations voyageurs : {n} séjour(s) sur {m} non déclaré(s) entièrement.", en: "Guest declarations: {n} stay(s) out of {m} not fully declared.", ar: "التصريح بالمسافرين: {n} إقامة من أصل {m} غير مصرح بها كليًا." },
  { fr: "Taxe de séjour reversée pour tous les séjours des mois passés.", en: "Tourist tax paid over for every stay of the past months.", ar: "رسم الإقامة مؤدى عن كل إقامات الأشهر الماضية." },
  { fr: "Taxe de séjour : {n} séjour(s) des mois passés non clôturé(s) (non reversée).", en: "Tourist tax: {n} stay(s) of the past months not closed (not paid over).", ar: "رسم الإقامة: {n} إقامة من الأشهر الماضية غير مقفلة (غير مؤدى)." },
  { fr: "Assurance expirée : déposez l'attestation en cours.", en: "Insurance expired: upload the current certificate.", ar: "التأمين منتهٍ: أودعوا الشهادة الجارية." },
  { fr: "Assurance : aucune attestation dans le coffre-fort.", en: "Insurance: no certificate in the document vault.", ar: "التأمين: لا توجد أي شهادة في خزنة الوثائق." },
  { fr: "Assurance : attestation sans date de fin de validité.", en: "Insurance: certificate without an end-of-validity date.", ar: "التأمين: شهادة بدون تاريخ نهاية الصلاحية." },
  { fr: "Assurance valable jusqu'au {date} : à renouveler.", en: "Insurance valid until {date}: to be renewed.", ar: "التأمين صالح إلى غاية {date}: يجب تجديده." },
  { fr: "Assurance valable jusqu'au {date}.", en: "Insurance valid until {date}.", ar: "التأمين صالح إلى غاية {date}." },
  // lib/channels/price-reminders.ts
  { fr: "chaque année du {from} au {to} (nuits incluses)", en: "every year from {from} to {to} (nights included)", ar: "كل سنة من {from} إلى {to} (الليالي مشمولة)" },
  { fr: "du {from} au {to} (nuits incluses)", en: "from {from} to {to} (nights included)", ar: "من {from} إلى {to} (الليالي مشمولة)" },
  { fr: "{price} la nuit", en: "{price} a night", ar: "{price} لليلة" },
  { fr: "prix de base inchangé", en: "base price unchanged", ar: "السعر الأساسي دون تغيير" },
  { fr: "{delta} sur le prix de base", en: "{delta} on the base price", ar: "{delta} على السعر الأساسي" },
  { fr: "{n} nuit", en: "{n} night", ar: "{n} ليلة" },
  { fr: "{n} nuits", en: "{n} nights", ar: "{n} ليالٍ" },
  { fr: "celui du bien", en: "the property's", ar: "المحدد للعقار" },
  { fr: "aucun", en: "none", ar: "لا شيء" },
  { fr: "Événement", en: "Event", ar: "حدث" },
  { fr: "Saison", en: "Season", ar: "موسم" },
];

/** What may follow a text (several, in any order): each is cut off, translated apart and put back. */
export const STAFF_COMPUTED_TAILS: readonly T[] = [
  { fr: " (dates à vérifier)", en: " (dates to check)", ar: " (تواريخ يجب التحقق منها)" },
  { fr: " ; {n} autre non cumulé", en: "; {n} other not added", ar: "؛ {n} آخر غير مضاف" },
  { fr: " ; {n} autres non cumulés", en: "; {n} others not added", ar: "؛ {n} أخرى غير مضافة" },
  { fr: " ; séjour minimum {n} nuit", en: "; minimum stay {n} night", ar: "؛ الحد الأدنى للإقامة {n} ليلة" },
  { fr: " ; séjour minimum {n} nuits", en: "; minimum stay {n} nights", ar: "؛ الحد الأدنى للإقامة {n} ليالٍ" },
  { fr: " · séjour minimum {n} nuit", en: " · minimum stay {n} night", ar: " · الحد الأدنى للإقامة {n} ليلة" },
  { fr: " · séjour minimum {n} nuits", en: " · minimum stay {n} nights", ar: " · الحد الأدنى للإقامة {n} ليالٍ" },
];

const NUMERIC = new Set(["n", "m", "days"]);
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
function compile(list: readonly T[], prefix: string, suffix: string) {
  return list.map((t) => {
    const names = [...t.fr.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
    const parts = t.fr.split(/\{\w+\}/).map(escape);
    const body = parts.reduce((re, part, i) => (i === 0 ? part : `${re}${NUMERIC.has(names[i - 1]) ? "(\\d+)" : "(.+?)"}${part}`), "");
    return { t, names, re: new RegExp(`${prefix}${body}${suffix}`, "s") };
  });
}
const FULL = compile(STAFF_COMPUTED_TEMPLATES, "^", "$");
const TAILS = compile(STAFF_COMPUTED_TAILS, "^(.+)", "$");
/** An amount, a percentage, a date: the same in every language. */
const VALUE = /^[+−-]?\d[\d   ,./]*(?: ?(?:MAD|%))?$/;

const filled = (template: string, names: string[], values: string[]) => template.replace(/\{(\w+)\}/g, (all, k: string) => (names.includes(k) ? values[names.indexOf(k)] : all));

function translate(text: string, locale: Exclude<StaffLocale, "fr">): string | null {
  for (const { t, names, re } of TAILS) {
    const m = re.exec(text);
    if (!m) continue;
    const head = translate(m[1], locale);
    if (head !== null) return head + filled(t[locale], names, m.slice(2));
  }
  for (const { t, names, re } of FULL) {
    const m = re.exec(text);
    if (m) return filled(t[locale], names, m.slice(1));
  }
  return VALUE.test(text) ? text : null;
}

/** A computed French text in the member's language; unchanged in French or when it matches no template. */
export function staffComputedText(text: string, locale: StaffLocale): string {
  if (locale === "fr") return text;
  return translate(text, locale) ?? text;
}
