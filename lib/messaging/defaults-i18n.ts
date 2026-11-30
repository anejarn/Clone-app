import type { GuestLocale } from "../i18n/locales";

/**
 * Sigma's default message templates in Italian, Dutch, German and Arabic (the French, Spanish and English texts are
 * in defaults.ts), keyed by the template's French name. Same placeholders as the French text, Sigma's own wording.
 * Arabic: « à relire par un arabophone » before going live (docs/I18N_VOYAGEURS.md).
 */

type More = Exclude<GuestLocale, "fr" | "es" | "en">;
export type MoreTexts = Record<More, string>;

export const MORE_DEFAULTS: Record<string, { subjects: MoreTexts; bodies: MoreTexts }> = {
  "Réservation confirmée": {
    subjects: {
      it: "Il suo soggiorno a {logement} è confermato",
      nl: "Uw verblijf in {logement} is bevestigd",
      de: "Ihr Aufenthalt in {logement} ist bestätigt",
      ar: "تم تأكيد إقامتكم في {logement}",
    },
    bodies: {
      it: "Buongiorno {prenom?},\n\nGrazie per aver scelto Sigma! Il suo soggiorno a {logement} dal {date_arrivee} al {date_depart} è confermato.\n\nQualche giorno prima dell'arrivo riceverà la guida di benvenuto con tutte le informazioni pratiche. Una domanda nel frattempo? Risponda semplicemente a questo messaggio.\n\nA presto a Marrakech,\nIl team Sigma",
      nl: "Dag {prenom?},\n\nBedankt dat u voor Sigma hebt gekozen! Uw verblijf in {logement} van {date_arrivee} tot {date_depart} is bevestigd.\n\nEnkele dagen vóór uw aankomst ontvangt u uw welkomstgids met alle praktische informatie. Hebt u intussen een vraag? Beantwoord dan gewoon dit bericht.\n\nTot binnenkort in Marrakech,\nHet Sigma-team",
      de: "Guten Tag {prenom?},\n\nvielen Dank, dass Sie sich für Sigma entschieden haben! Ihr Aufenthalt in {logement} vom {date_arrivee} bis {date_depart} ist bestätigt.\n\nEinige Tage vor Ihrer Anreise erhalten Sie Ihren Willkommensguide mit allen praktischen Informationen. Haben Sie bis dahin eine Frage? Antworten Sie einfach auf diese Nachricht.\n\nBis bald in Marrakesch,\nIhr Sigma-Team",
      ar: "مرحبًا {prenom?}،\n\nشكرًا لاختياركم سيغما! تم تأكيد إقامتكم في {logement} من {date_arrivee} إلى {date_depart}.\n\nقبل وصولكم ببضعة أيام ستتوصلون بدليل الاستقبال الذي يضم كل المعلومات العملية. هل لديكم سؤال في انتظار ذلك؟ يكفي الرد على هذه الرسالة.\n\nإلى اللقاء قريبًا في مراكش،\nفريق سيغما",
    },
  },
  "J-3 : préparer l'arrivée": {
    subjects: {
      it: "Il suo arrivo a {logement} si avvicina",
      nl: "Uw aankomst in {logement} komt dichterbij",
      de: "Ihre Anreise in {logement} rückt näher",
      ar: "اقترب موعد وصولكم إلى {logement}",
    },
    bodies: {
      it: "Buongiorno {prenom?},\n\nMancano solo tre giorni al suo arrivo a {logement}! La guida di benvenuto è pronta: {lien_guide}\n\nVi troverà l'indirizzo, l'itinerario e i nostri indirizzi preferiti. Le serve un transfer dall'aeroporto, uno chef o un hammam? Tutto si prenota dalla guida.\n\nRisparmi tempo all'arrivo: faccia il check-in online (viaggiatori, foto dei documenti d'identità, regolamento della casa, orario di arrivo): {lien_enregistrement}\n\nIl team Sigma",
      nl: "Dag {prenom?},\n\nNog maar drie dagen tot uw aankomst in {logement}! Uw welkomstgids staat klaar: {lien_guide}\n\nU vindt er het adres, de route en onze favoriete adressen. Een transfer vanaf de luchthaven, een chef-kok of een hammam nodig? U reserveert alles vanuit de gids.\n\nBespaar tijd bij aankomst: check online in (reizigers, foto van de identiteitsbewijzen, huisregels, aankomsttijd): {lien_enregistrement}\n\nHet Sigma-team",
      de: "Guten Tag {prenom?},\n\nnur noch drei Tage bis zu Ihrer Anreise in {logement}! Ihr Willkommensguide ist bereit: {lien_guide}\n\nDort finden Sie die Adresse, die Wegbeschreibung und unsere Lieblingsadressen. Benötigen Sie einen Flughafentransfer, einen Privatkoch oder einen Hammam-Besuch? Alles lässt sich im Guide buchen.\n\nSparen Sie Zeit bei der Anreise und erledigen Sie den Online-Check-in (Reisende, Foto der Ausweise, Hausordnung, Ankunftszeit): {lien_enregistrement}\n\nIhr Sigma-Team",
      ar: "مرحبًا {prenom?}،\n\nلم يبق سوى ثلاثة أيام على وصولكم إلى {logement}! دليل الاستقبال جاهز: {lien_guide}\n\nتجدون فيه العنوان والمسار وعناويننا المفضلة. هل تحتاجون إلى نقل من المطار أو طاهٍ أو حمّام؟ كل ذلك يُحجز من الدليل.\n\nاربحوا الوقت عند الوصول: أنجزوا تسجيلكم عبر الإنترنت (المسافرون، صورة وثائق الهوية، النظام الداخلي، ساعة الوصول): {lien_enregistrement}\n\nفريق سيغما",
    },
  },
  "J-1 : veille de l'arrivée": {
    subjects: { it: "A domani a {logement}", nl: "Tot morgen in {logement}", de: "Bis morgen in {logement}", ar: "نلتقي غدًا في {logement}" },
    bodies: {
      it: "Buongiorno {prenom?},\n\nLa aspettiamo domani a {logement}, dalle {heure_arrivee}. I codici di accesso appariranno nella guida il giorno dell'arrivo: {lien_guide}\n\nUn imprevisto durante il viaggio? Ci scriva o chiami il concierge al {conciergerie?}.\n\nBuon viaggio!\nIl team Sigma",
      nl: "Dag {prenom?},\n\nWij verwachten u morgen in {logement}, vanaf {heure_arrivee}. De toegangscodes verschijnen op de dag van aankomst in uw gids: {lien_guide}\n\nOponthoud onderweg? Stuur ons een bericht of bel de conciërge op {conciergerie?}.\n\nGoede reis!\nHet Sigma-team",
      de: "Guten Tag {prenom?},\n\nwir erwarten Sie morgen in {logement}, ab {heure_arrivee} Uhr. Die Zugangscodes erscheinen am Anreisetag in Ihrem Guide: {lien_guide}\n\nEtwas Unvorhergesehenes auf dem Weg? Schreiben Sie uns oder rufen Sie den Concierge an: {conciergerie?}.\n\nGute Reise!\nIhr Sigma-Team",
      ar: "مرحبًا {prenom?}،\n\nننتظركم غدًا في {logement}، ابتداءً من {heure_arrivee}. ستظهر رموز الدخول في دليلكم يوم الوصول: {lien_guide}\n\nطارئ في الطريق؟ راسلونا أو اتصلوا بالكونسيرج على {conciergerie?}.\n\nرحلة موفقة!\nفريق سيغما",
    },
  },
  "Jour de l'arrivée": {
    subjects: { it: "Benvenuti a {logement}", nl: "Welkom in {logement}", de: "Willkommen in {logement}", ar: "مرحبًا بكم في {logement}" },
    bodies: {
      it: "Buongiorno {prenom?},\n\nÈ il grande giorno! {logement} la aspetta dalle {heure_arrivee}. I codici di accesso e il Wi-Fi ({wifi?}) sono nella guida a partire da quell'ora: {lien_guide}\n\nRestiamo raggiungibili tutto il giorno.\nIl team Sigma",
      nl: "Dag {prenom?},\n\nVandaag is het zover! {logement} staat vanaf {heure_arrivee} voor u klaar. Uw toegangscodes en de wifi ({wifi?}) staan vanaf dat tijdstip in uw gids: {lien_guide}\n\nWij zijn de hele dag bereikbaar.\nHet Sigma-team",
      de: "Guten Tag {prenom?},\n\nheute ist es so weit! {logement} erwartet Sie ab {heure_arrivee} Uhr. Ihre Zugangscodes und das WLAN ({wifi?}) finden Sie ab dieser Uhrzeit in Ihrem Guide: {lien_guide}\n\nWir sind den ganzen Tag für Sie erreichbar.\nIhr Sigma-Team",
      ar: "مرحبًا {prenom?}،\n\nحلّ اليوم الموعود! {logement} في انتظاركم ابتداءً من {heure_arrivee}. رموز الدخول والواي فاي ({wifi?}) متاحة في دليلكم ابتداءً من تلك الساعة: {lien_guide}\n\nنبقى رهن إشارتكم طوال اليوم.\nفريق سيغما",
    },
  },
  "Milieu de séjour": {
    subjects: { it: "Va tutto bene?", nl: "Gaat alles goed?", de: "Ist alles in Ordnung?", ar: "هل كل شيء على ما يرام؟" },
    bodies: {
      it: "Buongiorno {prenom?},\n\nSperiamo che si stia godendo {logement} e Marrakech. Va tutto bene? Se manca qualcosa, ce lo dica: interveniamo rapidamente.\n\nVoglia di un'escursione sull'Atlante o di una cena preparata sul posto? La sua guida: {lien_guide}\nIl team Sigma",
      nl: "Dag {prenom?},\n\nWij hopen dat u geniet van {logement} en van Marrakech. Gaat alles goed? Ontbreekt er iets, laat het ons weten: wij lossen het snel op.\n\nZin in een uitstap naar de Atlas of een diner dat ter plaatse wordt bereid? Uw gids: {lien_guide}\nHet Sigma-team",
      de: "Guten Tag {prenom?},\n\nwir hoffen, Sie genießen {logement} und Marrakesch. Ist alles in Ordnung? Sollte etwas fehlen, sagen Sie es uns: Wir kümmern uns umgehend darum.\n\nLust auf einen Ausflug in den Atlas oder ein Abendessen, das bei Ihnen zubereitet wird? Ihr Guide: {lien_guide}\nIhr Sigma-Team",
      ar: "مرحبًا {prenom?}،\n\nنتمنى أن تكونوا مستمتعين بـ{logement} وبمراكش. هل كل شيء على ما يرام؟ إن كان ينقصكم شيء فأخبرونا: نتدخل بسرعة.\n\nهل ترغبون في رحلة إلى الأطلس أو عشاء يُحضَّر في الإقامة؟ دليلكم: {lien_guide}\nفريق سيغما",
    },
  },
  "Jour du départ": {
    subjects: { it: "La sua partenza oggi", nl: "Uw vertrek vandaag", de: "Ihre Abreise heute", ar: "مغادرتكم اليوم" },
    bodies: {
      it: "Buongiorno {prenom?},\n\nUn piccolo promemoria: la partenza da {logement} è prevista entro le {heure_depart} di oggi. Basta lasciare le chiavi come indicato nella guida e chiudere la porta dietro di sé.\n\nLe serve un transfer per l'aeroporto? Risponda a questo messaggio.\nGrazie e buon rientro!\nIl team Sigma",
      nl: "Dag {prenom?},\n\nEen kleine herinnering: het vertrek uit {logement} is vandaag vóór {heure_depart}. U hoeft alleen de sleutels achter te laten zoals in uw gids staat en de deur achter u dicht te trekken.\n\nEen transfer naar de luchthaven nodig? Beantwoord dit bericht.\nDank u en goede terugreis!\nHet Sigma-team",
      de: "Guten Tag {prenom?},\n\neine kleine Erinnerung: Die Abreise aus {logement} ist heute bis {heure_depart} Uhr vorgesehen. Hinterlassen Sie die Schlüssel einfach wie in Ihrem Guide beschrieben und ziehen Sie die Tür hinter sich zu.\n\nBenötigen Sie einen Transfer zum Flughafen? Antworten Sie auf diese Nachricht.\nVielen Dank und gute Heimreise!\nIhr Sigma-Team",
      ar: "مرحبًا {prenom?}،\n\nتذكير بسيط: المغادرة من {logement} مقررة اليوم قبل {heure_depart}. يكفي ترك المفاتيح كما هو مبيّن في دليلكم وإغلاق الباب خلفكم.\n\nهل تحتاجون إلى نقل نحو المطار؟ ردّوا على هذه الرسالة.\nشكرًا وعودة ميمونة!\nفريق سيغما",
    },
  },
  "Lendemain du départ : avis": {
    subjects: { it: "Grazie per il suo soggiorno", nl: "Bedankt voor uw verblijf", de: "Vielen Dank für Ihren Aufenthalt", ar: "شكرًا على إقامتكم" },
    bodies: {
      it: "Buongiorno {prenom?},\n\nGrazie per aver soggiornato a {logement}! Speriamo che Marrakech le sia piaciuta.\n\nLa sua opinione conta molto per il nostro piccolo team: ce la lasci in due minuti dalla guida: {lien_avis}\n\nHa prenotato su una piattaforma? Qualche parola anche lì ci aiuta moltissimo. E se qualcosa non è stato perfetto, ce lo dica direttamente, così possiamo migliorare.\n\nSaremo lieti di accoglierla di nuovo,\nIl team Sigma",
      nl: "Dag {prenom?},\n\nBedankt voor uw verblijf in {logement}! Wij hopen dat Marrakech u is bevallen.\n\nUw mening betekent veel voor ons kleine team: geef haar in twee minuten door vanuit uw gids: {lien_avis}\n\nHebt u via een platform geboekt? Een paar woorden daar helpen ons ook enorm. En was er iets niet perfect, laat het ons dan rechtstreeks weten, zodat wij het kunnen verbeteren.\n\nGraag tot een volgende keer,\nHet Sigma-team",
      de: "Guten Tag {prenom?},\n\nvielen Dank für Ihren Aufenthalt in {logement}! Wir hoffen, Marrakesch hat Ihnen gefallen.\n\nIhre Meinung bedeutet unserem kleinen Team sehr viel: Teilen Sie sie uns in zwei Minuten über Ihren Guide mit: {lien_avis}\n\nHaben Sie über eine Plattform gebucht? Ein paar Worte dort helfen uns ebenfalls sehr. Und falls etwas nicht perfekt war, sagen Sie es uns bitte direkt, damit wir besser werden können.\n\nWir freuen uns, Sie wieder begrüßen zu dürfen,\nIhr Sigma-Team",
      ar: "مرحبًا {prenom?}،\n\nشكرًا على إقامتكم في {logement}! نتمنى أن تكون مراكش قد نالت إعجابكم.\n\nرأيكم يهم كثيرًا فريقنا الصغير: شاركونا إياه في دقيقتين من دليلكم: {lien_avis}\n\nهل حجزتم عبر منصة؟ بضع كلمات هناك تساعدنا كثيرًا أيضًا. وإن كان شيء ما دون المستوى، فأخبرونا مباشرة حتى نتحسّن.\n\nيسعدنا استقبالكم من جديد،\nفريق سيغما",
    },
  },
  "Arrivée anticipée": {
    subjects: { it: "Il suo arrivo", nl: "Uw aankomst", de: "Ihre Anreise", ar: "وصولكم" },
    bodies: {
      it: "Buongiorno {prenom?},\n\nStiamo verificando con la squadra delle pulizie se {logement} può essere pronto prima e la ricontattiamo in giornata. Nel frattempo può lasciare i bagagli al concierge.\nIl team Sigma",
      nl: "Dag {prenom?},\n\nWij bekijken met het schoonmaakteam of {logement} eerder klaar kan zijn en laten het u vandaag nog weten. In de tussentijd kunt u uw bagage bij de conciërge achterlaten.\nHet Sigma-team",
      de: "Guten Tag {prenom?},\n\nwir klären mit dem Reinigungsteam, ob {logement} früher bereit sein kann, und melden uns im Laufe des Tages bei Ihnen. In der Zwischenzeit können Sie Ihr Gepäck beim Concierge abstellen.\nIhr Sigma-Team",
      ar: "مرحبًا {prenom?}،\n\nنتحقق مع فريق التنظيف من إمكانية تجهيز {logement} في وقت أبكر، ونعود إليكم خلال اليوم. في انتظار ذلك، يمكنكم ترك أمتعتكم لدى الكونسيرج.\nفريق سيغما",
    },
  },
  "Transfert aéroport": {
    subjects: { it: "Transfer dall'aeroporto", nl: "Transfer vanaf de luchthaven", de: "Flughafentransfer", ar: "النقل من المطار" },
    bodies: {
      it: "Buongiorno {prenom?},\n\nCon piacere! Può indicarci il numero del volo, l'orario di atterraggio e il numero di viaggiatori? L'autista la aspetterà all'uscita con un cartello con il suo nome.\nIl team Sigma",
      nl: "Dag {prenom?},\n\nMet plezier! Kunt u ons uw vluchtnummer, de landingstijd en het aantal reizigers doorgeven? De chauffeur wacht u bij de uitgang op met een bordje met uw naam.\nHet Sigma-team",
      de: "Guten Tag {prenom?},\n\nsehr gern! Können Sie uns Ihre Flugnummer, die Landezeit und die Anzahl der Reisenden mitteilen? Der Fahrer erwartet Sie am Ausgang mit einem Schild mit Ihrem Namen.\nIhr Sigma-Team",
      ar: "مرحبًا {prenom?}،\n\nبكل سرور! هل يمكنكم مدّنا برقم الرحلة الجوية وساعة الهبوط وعدد المسافرين؟ سينتظركم السائق عند المخرج حاملًا لافتة باسمكم.\nفريق سيغما",
    },
  },
  Merci: {
    subjects: { it: "Grazie", nl: "Dank u", de: "Vielen Dank", ar: "شكرًا" },
    bodies: {
      it: "Grazie {prenom?}, ne prendiamo nota! Restiamo a sua disposizione.\nIl team Sigma",
      nl: "Dank u {prenom?}, genoteerd! Wij blijven tot uw beschikking.\nHet Sigma-team",
      de: "Vielen Dank {prenom?}, ist notiert! Wir stehen Ihnen weiterhin gern zur Verfügung.\nIhr Sigma-Team",
      ar: "شكرًا {prenom?}، تم تسجيل ذلك! نبقى رهن إشارتكم.\nفريق سيغما",
    },
  },
};
