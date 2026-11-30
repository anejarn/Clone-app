import type { HelpMessages } from "./index";

/** The help page in German. À FAIRE RELIRE PAR UN TRADUCTEUR HUMAIN avant mise en ligne (docs/I18N_VOYAGEURS.md). */
export const de: HelpMessages = {
  meta: {
    title: "Hilfe",
    description: "Eine Unterkunft bei Sigma suchen, was der Preis umfasst, Ihre Aufenthalte und deren Stornierung, Favoriten, Ihr Konto, Cookies und das Angebot von Sigma für Eigentümer.",
  },
  intro: "Wie Sie eine Unterkunft in Marrakesch suchen, was der Preis umfasst, Ihre Aufenthalte, Ihre Favoriten, Ihr Konto, was Sigma auf Ihrem Gerät speichert und was Sigma Eigentümern anbietet.",
  support: "Unser Team antwortet Ihnen auf Französisch, Englisch, Spanisch und Arabisch. Die Website selbst lässt sich in sieben Sprachen lesen.",
  toc: "Inhalt",
  sections: {
    rechercher: "Eine Unterkunft suchen",
    sejours: "Ihre Aufenthalte",
    favoris: "Ihre Favoriten",
    compte: "Ihr Konto",
    cookies: "Cookies und Speicherung auf Ihrem Gerät",
    proprietaires: "Ihre Immobilie Sigma anvertrauen",
  },
  search: {
    intro: "Die Suchleiste hat drei Teile: das Viertel, die Daten und die Gäste. Keiner davon ist Pflicht.",
    where:
      "<b>Viertel.</b> Sigma schlägt die Viertel von Marrakesch vor, dann diejenigen, die zu Ihrer Eingabe passen; wählen Sie eines mit der Maus oder mit den Pfeiltasten und der Eingabetaste. Ohne Viertel umfasst die Suche alle Unterkünfte.",
    dates: "<b>Daten.</b> Wählen Sie das Anreisedatum und dann das Abreisedatum. Mit Daten werden nur Unterkünfte angezeigt, die während des gesamten Aufenthalts frei sind. Ein Anreisedatum allein wird nicht berücksichtigt.",
    guests:
      "<b>Gäste.</b> Erwachsene (ab 18 Jahren), Kinder (2 bis 17 Jahre), Babys (unter 2 Jahren) und Haustiere, bis zu {max} Erwachsene und Kinder. Die angezeigten Unterkünfte bieten Platz für alle angegebenen Erwachsenen und Kinder; mit einem Haustier erscheinen nur Unterkünfte, die Haustiere erlauben.",
    prices:
      "Die Preise sind in marokkanischen Dirham (MAD) angegeben, auf den Dirham gerundet. Ohne Daten wird der Grundpreis für eine Nacht angezeigt, ohne Reinigung. Mit Daten ist es der Gesamtpreis des Aufenthalts: die Summe der Preise aller Nächte, die je nach Saison oder bei einem Ereignis in Marrakesch variieren können, zuzüglich der Reinigungsgebühr der Unterkunft",
    pricesWithFee: ", zuzüglich einer Servicegebühr von {percent} dieser beiden Beträge.",
    pricesNoFee: ". Sigma erhebt keine Servicegebühr.",
    minStay: "Mit Daten werden nur Unterkünfte angezeigt, deren Mindestaufenthalt eingehalten ist: Er kann über den Jahreswechsel oder während eines großen Ereignisses länger sein.",
    currencies: "Neben dem Gesamtbetrag eines Aufenthalts steht als unverbindlicher Richtwert der Gegenwert in Euro, Pfund Sterling und Dollar: Der Preis wird in Dirham festgelegt und bezahlt.",
  },
  stays: {
    list: "Sobald Sie angemeldet sind, zeigt die Seite <a:trips>Meine Aufenthalte</a> Ihre bevorstehenden Aufenthalte, dann die vergangenen und stornierten, mit den Daten (TT.MM.JJJJ), der Anzahl der Gäste und dem Gesamtbetrag.",
    cancellation:
      "Einen bevorstehenden Aufenthalt können Sie auf dieser Seite bis zum Vortag Ihrer Anreise stornieren. Maßgeblich ist das Tagesdatum am Reiseziel: Am Anreisetag ist eine Stornierung nicht mehr möglich. Ein stornierter Aufenthalt bleibt mit dem Vermerk „Storniert“ in der Liste, und seine Daten stehen anderen Gästen wieder zur Verfügung.",
  },
  wishlists:
    "Mit dem Herz an einer Unterkunft fügen Sie sie Ihren Favoriten hinzu. Ohne Konto werden sie auf diesem Gerät, in diesem Browser gespeichert. Wenn Sie sich anmelden, werden sie Ihrem Konto hinzugefügt und vom Gerät entfernt: Sie finden sie danach unter <a:wishlists>Favoriten</a>, wann immer Sie angemeldet sind.",
  account: {
    create:
      "Um ein Konto zu erstellen, öffnen Sie die Seite <a:login>Anmeldung</a>, wählen Sie „Registrieren Sie sich“ und geben Sie Ihren Vornamen, Ihre E-Mail-Adresse und ein Passwort mit mindestens 8 Zeichen an. Sie sind sofort nach der Erstellung des Kontos angemeldet; danach melden Sie sich mit derselben Adresse und demselben Passwort an.",
    session: "Ihre Anmeldung gilt {days} Tage auf diesem Gerät und verlängert sich, wenn Sie die Website wieder besuchen. Um sie vorher zu beenden, melden Sie sich über das Menü oder die Seite Anmeldung ab.",
  },
  cookies: {
    intro: "Sigma verwendet keinerlei Tracker zur Reichweitenmessung oder für Werbung. Hier ist alles, was die Website in Ihrem Browser speichert:",
    kindCookie: "Cookie",
    kindLocal: "Lokaler Speicher",
    kindOffline: "Lokale Datenbank (IndexedDB) und Offline-Cache",
    days: "{n} Tage",
    minutes: "{n} Minuten",
    untilSignIn: "bis zu Ihrer Anmeldung",
    untilCleared: "bis Sie die Daten der Website löschen",
    untilSignOut: "bis zur Abmeldung",
    session: "Hält Sie angemeldet. Wird bei der Anmeldung gesetzt und bei der Abmeldung gelöscht.",
    sessionCache: "Verschlüsselte Kopie Ihrer Sitzung, damit sie nicht auf jeder Seite neu gelesen wird. Wird gesetzt, solange Sie angemeldet sind, und bei der Abmeldung gelöscht.",
    consent: "Merkt sich, dass Sie den Cookie-Hinweis geschlossen haben.",
    language: "Merkt sich die Sprache, die Sie mit der Sprachauswahl gewählt haben. Wird nur gesetzt, wenn Sie eine Sprache wählen.",
    wishlist: "Ihre ohne Konto gespeicherten Favoriten, auf diesem Gerät.",
    broadcast: "Informiert Ihre anderen geöffneten Tabs, wenn Sie sich abmelden. Enthält keine personenbezogenen Daten: ein Ereignis, eine zufällige Tab-Kennung und ein Datum.",
    offline:
      "Nur für das Sigma-Team, auf dem Gerät eines Mitarbeiters, der „Ma journée“ öffnet: seine Aufgaben von heute und morgen, noch nicht gesendete Änderungen (einschließlich Fotos) und eine Kopie der Seite, um sie ohne Netz zu öffnen. Bei der Abmeldung wird alles gelöscht.",
    secure: "Bei einer sicheren Verbindung (HTTPS) tragen die beiden Anmelde-Cookies das Präfix „__Secure-“.",
  },
  owners: {
    intro: "Sigma verwaltet Kurzzeitvermietungen in Marrakesch im Auftrag von Eigentümern. Die Vergütung ist eine Verwaltungsprovision von <b>{commission} der Mieteinnahmen</b> Ihrer Immobilie, alles inklusive.",
    managementTitle: "Was die Verwaltung umfasst",
    services: {
      platforms: "Die Veröffentlichung Ihrer Immobilie auf mehreren Vermietungsplattformen.",
      pricing: "Die Preisgestaltung.",
      welcome: "Den Empfang der Gäste.",
      cleaning: "Reinigung und Wäsche.",
      maintenance: "Pflege und Instandhaltung.",
      photos: "Die Fotos der Immobilie.",
      report: "Einen monatlichen Bericht.",
    },
    decoration: "Die Einrichtung der Immobilie vor der Vermietung ist zusätzlich möglich, auf Angebot.",
    licenseTitle: "Genehmigung 80-14",
    license: "Sigma bereitet für Sie den Genehmigungsantrag vor, den das Gesetz 80-14 über touristische Unterkünfte vorsieht.",
    next: "Der Eigentümerbereich und ein Formular, um uns zu schreiben, folgen in einer der nächsten Versionen der Website. Sie sind noch nicht verfügbar.",
  },
};
