import type { HelpMessages } from "./index";

/** The help page in Dutch. À FAIRE RELIRE PAR UN TRADUCTEUR HUMAIN avant mise en ligne (docs/I18N_VOYAGEURS.md). */
export const nl: HelpMessages = {
  meta: {
    title: "Hulp",
    description: "Een verblijf zoeken op Sigma, wat de prijs omvat, uw verblijven en de annulering ervan, favorieten, uw account, cookies en wat Sigma eigenaren biedt.",
  },
  intro: "Hoe u een verblijf in Marrakech zoekt, wat de prijs omvat, uw verblijven, uw favorieten, uw account, wat Sigma op uw apparaat opslaat en wat Sigma eigenaren biedt.",
  support: "Ons team helpt u in het Frans, Engels, Spaans en Arabisch. De site zelf is in zeven talen te lezen.",
  toc: "Inhoud",
  sections: {
    rechercher: "Een verblijf zoeken",
    sejours: "Uw verblijven",
    favoris: "Uw favorieten",
    compte: "Uw account",
    cookies: "Cookies en opslag op uw apparaat",
    proprietaires: "Uw woning aan Sigma toevertrouwen",
  },
  search: {
    intro: "De zoekbalk heeft drie delen: de wijk, de data en de gasten. Geen ervan is verplicht.",
    where:
      "<b>Wijk.</b> Sigma stelt de wijken van Marrakech voor en daarna de wijken die passen bij wat u typt; kies er een met de muis, of met de pijltjestoetsen en Enter. Zonder wijk doorzoekt u alle verblijven.",
    dates: "<b>Data.</b> Kies de aankomstdatum en daarna de vertrekdatum. Met data ziet u alleen verblijven die het hele verblijf vrij zijn. Alleen een aankomstdatum wordt niet meegenomen.",
    guests:
      "<b>Gasten.</b> Volwassenen (18 jaar en ouder), kinderen (2 tot en met 17 jaar), baby's (jonger dan 2 jaar) en huisdieren, tot {max} volwassenen en kinderen. De getoonde verblijven bieden plaats aan alle opgegeven volwassenen en kinderen; met een huisdier verschijnen alleen verblijven waar huisdieren welkom zijn.",
    prices:
      "De prijzen zijn in Marokkaanse dirham (MAD), afgerond op hele dirhams. Zonder data ziet u de basisprijs van één nacht, exclusief schoonmaak. Met data ziet u de totaalprijs van het verblijf: de som van de prijs van elke nacht, die kan verschillen per seizoen of bij een evenement in Marrakech, plus de schoonmaakkosten van het verblijf",
    pricesWithFee: ", plus servicekosten van {percent} van deze twee bedragen.",
    pricesNoFee: ". Sigma rekent geen servicekosten.",
    minStay: "Met data ziet u alleen verblijven waarvan de minimale verblijfsduur wordt gehaald: die kan langer zijn rond de jaarwisseling of tijdens een groot evenement.",
    currencies: "Naast het totaal van een verblijf staat ter indicatie de tegenwaarde in euro, Britse pond en dollar: de prijs wordt in dirham vastgesteld en voldaan.",
  },
  stays: {
    list: "Als u bent ingelogd, toont de pagina <a:trips>Mijn verblijven</a> uw komende verblijven en daarna uw afgelopen en geannuleerde verblijven, met de data (DD-MM-JJJJ), het aantal gasten en het totaal.",
    cancellation:
      "U kunt een komend verblijf op deze pagina annuleren tot de dag vóór uw aankomst. De datum op de bestemming is bepalend: op de dag van aankomst is annuleren niet meer mogelijk. Een geannuleerd verblijf blijft in de lijst staan met de vermelding ‘Geannuleerd’, en de data komen weer vrij voor andere gasten.",
  },
  wishlists:
    "Met het hartje op een verblijf voegt u het toe aan uw favorieten. Zonder account worden ze op dit apparaat bewaard, in deze browser. Wanneer u inlogt, worden ze aan uw account toegevoegd en van het apparaat verwijderd: u vindt ze daarna onder <a:wishlists>Favorieten</a> telkens wanneer u bent ingelogd.",
  account: {
    create:
      "Om een account aan te maken opent u de pagina <a:login>Inloggen</a>, kiest u ‘Meld u aan’ en vult u uw voornaam, uw e-mailadres en een wachtwoord van minstens 8 tekens in. U bent meteen ingelogd; daarna logt u in met hetzelfde adres en hetzelfde wachtwoord.",
    session: "U blijft {days} dagen ingelogd op dit apparaat; die periode wordt verlengd wanneer u terugkomt op de site. Wilt u eerder afsluiten, log dan uit via het menu of de pagina Inloggen.",
  },
  cookies: {
    intro: "Sigma gebruikt geen trackers voor bezoekersstatistieken of reclame. Dit is alles wat de site in uw browser opslaat:",
    kindCookie: "Cookie",
    kindLocal: "Lokale opslag",
    kindOffline: "Lokale database (IndexedDB) en offline cache",
    days: "{n} dagen",
    minutes: "{n} minuten",
    untilSignIn: "totdat u inlogt",
    untilCleared: "totdat u de gegevens van de site wist",
    untilSignOut: "tot het uitloggen",
    session: "Houdt u ingelogd. Geplaatst wanneer u inlogt, verwijderd bij het uitloggen.",
    sessionCache: "Versleutelde kopie van uw sessie, zodat die niet op elke pagina opnieuw wordt gelezen. Geplaatst terwijl u bent ingelogd, verwijderd bij het uitloggen.",
    consent: "Onthoudt dat u het cookiebericht hebt gesloten.",
    language: "Onthoudt de taal die u met de taalkiezer hebt gekozen. Alleen geplaatst wanneer u een taal kiest.",
    wishlist: "Uw favorieten die zonder account zijn bewaard, op dit apparaat.",
    broadcast: "Waarschuwt uw andere geopende tabbladen wanneer u uitlogt. Bevat geen persoonsgegevens: een gebeurtenis, een willekeurige tabblad-ID en een datum.",
    offline:
      "Alleen voor het Sigma-team, op het apparaat van een medewerker die ‘Ma journée’ opent: de taken van vandaag en morgen, wijzigingen die nog niet zijn verzonden (inclusief foto's) en een kopie van de pagina om die zonder netwerk te openen. Alles wordt gewist bij het uitloggen.",
    secure: "Op een beveiligde verbinding (HTTPS) hebben de twee inlogcookies het voorvoegsel ‘__Secure-’.",
  },
  owners: {
    intro: "Sigma beheert kortetermijnverhuur in Marrakech namens eigenaren. De vergoeding is een beheercommissie van <b>{commission} van de huurinkomsten</b> van uw woning, alles inbegrepen.",
    managementTitle: "Wat het beheer omvat",
    services: {
      platforms: "Uw woning op meerdere verhuurplatforms plaatsen.",
      pricing: "De prijzen bepalen.",
      welcome: "De gasten ontvangen.",
      cleaning: "Schoonmaak en linnengoed.",
      maintenance: "Onderhoud en reparaties.",
      photos: "Foto's van de woning.",
      report: "Een maandelijks rapport.",
    },
    decoration: "De inrichting van de woning vóór de verhuur is extra mogelijk, op offerte.",
    licenseTitle: "Vergunning 80-14",
    license: "Sigma bereidt voor u het vergunningsdossier voor dat wet 80-14 over toeristische accommodatie voorschrijft.",
    next: "De eigenaarsomgeving en een formulier om ons te schrijven komen in een volgende versie van de site. Ze zijn nog niet beschikbaar.",
  },
};
