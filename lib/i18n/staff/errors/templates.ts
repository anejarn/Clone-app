import type { StaffLocale } from "..";

/**
 * lib/server's business errors built with values (`${…}`), for the team: the French template (the message as thrown,
 * its values as {placeholders}) and its translations. staffErrorText matches a message against the French templates
 * and fills the translation with the same values (numbers, dates, names: as thrown). Arabic: « à relire par un
 * arabophone ». tests/unit/staff-i18n.test.ts checks the placeholders.
 */
export const STAFF_ERROR_TEMPLATES: readonly Record<StaffLocale, string>[] = [
  {
    fr: "Le prix de la nuit du {date} a changé depuis : annulez d'abord la modification la plus récente.",
    en: "The price of the night of {date} has changed since: first undo the most recent change.",
    ar: "تغيّر سعر ليلة {date} منذ ذلك الحين: ألغِ أولًا التعديل الأحدث.",
  },
  { fr: "{n} pièces au maximum.", en: "{n} rooms at most.", ar: "{n} غرفة على الأكثر." },
  {
    fr: "Aucun bien avec des pièces décrites n'a été nettoyé ces {n} derniers jours.",
    en: "No property with described rooms has been cleaned in the last {n} days.",
    ar: "لم يُنظَّف أي عقار له غرف موصوفة خلال الأيام الـ {n} الأخيرة.",
  },
  { fr: "Photo et verdict manquants : {rooms}.", en: "Photo and verdict missing: {rooms}.", ar: "الصورة والحكم ناقصان: {rooms}." },
  { fr: "Consignes : {n} caractères au maximum.", en: "Instructions: {n} characters at most.", ar: "التعليمات: {n} حرف على الأكثر." },
  { fr: "Titre : 3 à {n} caractères.", en: "Title: 3 to {n} characters.", ar: "العنوان: من 3 إلى {n} حرف." },
  { fr: "Description : 1 à {n} caractères.", en: "Description: 1 to {n} characters.", ar: "الوصف: من 1 إلى {n} حرف." },
  { fr: "Un séjour dure {n} nuits au maximum.", en: "A stay lasts {n} nights at most.", ar: "تدوم الإقامة {n} ليلة على الأكثر." },
  { fr: "Ce logement se réserve au moins {n} jour à l'avance.", en: "This home must be booked at least {n} day ahead.", ar: "يُحجز هذا المسكن قبل {n} يوم على الأقل." },
  { fr: "Ce logement se réserve au moins {n} jours à l'avance.", en: "This home must be booked at least {n} days ahead.", ar: "يُحجز هذا المسكن قبل {n} يوم على الأقل." },
  {
    fr: "Ce logement accueille {n} voyageurs au maximum (adultes et enfants).",
    en: "This home takes {n} guests at most (adults and children).",
    ar: "يستقبل هذا المسكن {n} مسافرين على الأكثر (بالغين وأطفالًا).",
  },
  { fr: "Ce logement accueille {n} voyageurs au maximum.", en: "This home takes {n} guests at most.", ar: "يستقبل هذا المسكن {n} مسافرين على الأكثر." },
  {
    fr: "Ces dates chevauchent {clash}. Choisissez d'autres dates ou modifiez d'abord cette réservation.",
    en: "These dates overlap {clash}. Choose other dates or first change that booking.",
    ar: "تتداخل هذه التواريخ مع {clash}. اختر تواريخ أخرى أو عدّل ذلك الحجز أولًا.",
  },
  {
    fr: "La référence {source} {ref} est déjà enregistrée : ouvrez cette réservation plutôt que de la saisir à nouveau.",
    en: "The {source} reference {ref} is already recorded: open that booking rather than entering it again.",
    ar: "المرجع {source} {ref} مسجل بالفعل: افتح ذلك الحجز بدل إدخاله من جديد.",
  },
  { fr: "{n} photos au maximum par bien.", en: "{n} photos at most per property.", ar: "{n} صورة على الأكثر لكل عقار." },
  { fr: "Justificatif trop lourd : {n} Mo au maximum.", en: "Receipt too large: {n} MB at most.", ar: "الوثيقة المثبتة ثقيلة جدًا: {n} م.ب على الأكثر." },
  {
    fr: "{month} n'est pas clôturé : le relevé définitif se génère à la clôture (l'aperçu est provisoire).",
    en: "{month} is not closed: the final statement is generated at the closing (the preview is provisional).",
    ar: "{month} غير مُقفل: يُنشأ الكشف النهائي عند الإقفال (المعاينة مؤقتة).",
  },
  { fr: "{month} n'est pas clôturé : clôturez-le pour générer les relevés.", en: "{month} is not closed: close it to generate the statements.", ar: "{month} غير مُقفل: أقفله لإنشاء الكشوفات." },
  { fr: "Générez d'abord le relevé de {month}.", en: "First generate the statement for {month}.", ar: "أنشئ أولًا كشف {month}." },
  { fr: "{month} est déjà clôturé.", en: "{month} is already closed.", ar: "{month} مُقفل بالفعل." },
  { fr: "{month} n'est pas clôturé.", en: "{month} is not closed.", ar: "{month} غير مُقفل." },
  { fr: "{month} est clôturé : choisissez un mois ouvert.", en: "{month} is closed: choose an open month.", ar: "{month} مُقفل: اختر شهرًا مفتوحًا." },
  {
    fr: "{n} fiche reçue en ligne à vérifier : validez d'abord l'enregistrement en ligne.",
    en: "{n} form received online to check: first validate the online check-in.",
    ar: "بطاقة واردة عبر الإنترنت للتحقق ({n}): صادق أولًا على التسجيل عبر الإنترنت.",
  },
  {
    fr: "{n} fiches reçues en ligne à vérifier : validez d'abord l'enregistrement en ligne.",
    en: "{n} forms received online to check: first validate the online check-in.",
    ar: "بطاقات واردة عبر الإنترنت للتحقق: {n}. صادق أولًا على التسجيل عبر الإنترنت.",
  },
  { fr: "Entre {min} et {max} jours.", en: "Between {min} and {max} days.", ar: "بين {min} و{max} يومًا." },
  { fr: "{n} voyageurs au maximum par séjour.", en: "{n} guests at most per stay.", ar: "{n} مسافر على الأكثر لكل إقامة." },
  { fr: "Fichier trop lourd : {n} Mo au maximum.", en: "File too large: {n} MB at most.", ar: "الملف ثقيل جدًا: {n} م.ب على الأكثر." },
  { fr: "{n} photos au maximum par voyageur (recto, verso…).", en: "{n} photos at most per guest (front, back…).", ar: "{n} صورة على الأكثر لكل مسافر (الوجه، الظهر…)." },
  {
    fr: "Choisissez une période de {n} jours au plus, la fin après le début.",
    en: "Choose a period of {n} days at most, the end after the start.",
    ar: "اختر فترة {n} يومًا على الأكثر، تكون نهايتها بعد بدايتها.",
  },
  { fr: "{n} partenaires au maximum.", en: "{n} partners at most.", ar: "{n} شريك على الأكثر." },
  { fr: "{n} services au maximum.", en: "{n} services at most.", ar: "{n} خدمة على الأكثر." },
  { fr: "Cette demande est {status} : elle n'est plus à transmettre.", en: "This request is {status}: it no longer needs sending.", ar: "هذا الطلب {status}: لم يعد بحاجة إلى إحالة." },
  { fr: "Vous pouvez enregistrer {n} logements au maximum.", en: "You can save {n} homes at most.", ar: "يمكنك حفظ {n} مسكن على الأكثر." },
  { fr: "{n} photos au maximum par tâche.", en: "{n} photos at most per task.", ar: "{n} صورة على الأكثر لكل مهمة." },
  { fr: "Cette panne est {status}.", en: "This breakdown is {status}.", ar: "هذا العطل {status}." },
  { fr: "{n} photos au maximum par panne.", en: "{n} photos at most per breakdown.", ar: "{n} صورة على الأكثر لكل عطل." },
  { fr: "{n} codes au maximum par bien.", en: "{n} codes at most per property.", ar: "{n} رمز على الأكثر لكل عقار." },
  { fr: "{n} photos d'accès au maximum.", en: "{n} access photos at most.", ar: "{n} صورة دخول على الأكثر." },
  { fr: "{n} recommandations au maximum.", en: "{n} recommendations at most.", ar: "{n} توصية على الأكثر." },
  // Syndic (V2-5) and residents' services (V2-6).
  {
    fr: "Les tantièmes de la clé « {name} » ne font pas {total} : corrigez-les avant de continuer.",
    en: "The shares (tantièmes) of the key « {name} » do not add up to {total}: correct them before going on.",
    ar: "حصص المفتاح « {name} » لا تساوي {total}: صحّحها قبل المتابعة.",
  },
  {
    fr: "Le lot {number} n'a pas de propriétaire, ou leurs quotes-parts ne font pas 100 % : corrigez-le avant d'émettre un appel.",
    en: "Lot {number} has no owner, or their shares do not add up to 100%: correct it before issuing a call.",
    ar: "القسمة {number} ليس لها مالك، أو أنصبة ملاكها لا تساوي 100 %: صحّحها قبل إصدار طلب أداء.",
  },
  { fr: "Fichier trop lourd : {n} Mo au maximum.", en: "File too large: {n} MB at most.", ar: "الملف ثقيل جدًا: {n} ميغابايت على الأكثر." },
  { fr: "{n} photos au maximum par ticket.", en: "{n} photos at most per ticket.", ar: "{n} صورة على الأكثر لكل تذكرة." },
  {
    fr: "Délai de convocation trop court : l'assemblée doit avoir lieu au moins {days} jours après l'envoi (paramètre de la copropriété).",
    en: "Notice period too short: the meeting must take place at least {days} days after the notice is sent (a parameter of the co-ownership).",
    ar: "أجل الاستدعاء قصير جدًا: يجب أن ينعقد الجمع بعد {days} يومًا على الأقل من الإرسال (إعداد خاص بالملكية المشتركة).",
  },
  {
    fr: "Ce mandataire détient déjà le nombre maximal de pouvoirs ({max}, paramètre de la copropriété).",
    en: "This holder already has the maximum number of proxies ({max}, a parameter of the co-ownership).",
    ar: "هذا الوكيل لديه بالفعل العدد الأقصى من التوكيلات ({max}، إعداد خاص بالملكية المشتركة).",
  },
  { fr: "{n} photos au maximum.", en: "{n} photos at most.", ar: "{n} صورة على الأكثر." },
  { fr: "Réservez au moins {hours} h à l'avance.", en: "Book at least {hours} h ahead.", ar: "احجز قبل {hours} ساعة على الأقل." },
];

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const COMPILED = STAFF_ERROR_TEMPLATES.map((t) => {
  const names = [...t.fr.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
  const re = new RegExp(`^${t.fr.split(/\{\w+\}/).map(escape).join("(.+?)")}$`, "s");
  return { t, names, re };
});

/** The translation of a message built with values, or null when no template matches. */
export function templatedErrorText(message: string, locale: StaffLocale): string | null {
  if (locale === "fr") return null;
  for (const { t, names, re } of COMPILED) {
    const m = re.exec(message);
    if (m) return t[locale].replace(/\{(\w+)\}/g, (all, k: string) => (names.includes(k) ? m[names.indexOf(k) + 1] : all));
  }
  return null;
}
