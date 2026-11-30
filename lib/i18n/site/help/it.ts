import type { HelpMessages } from "./index";

/** The help page in Italian. À FAIRE RELIRE PAR UN TRADUCTEUR HUMAIN avant mise en ligne (docs/I18N_VOYAGEURS.md). */
export const it: HelpMessages = {
  meta: {
    title: "Aiuto",
    description: "Cercare un alloggio su Sigma, che cosa comprende il prezzo, i soggiorni e la loro cancellazione, i preferiti, l'account, i cookie e l'offerta di Sigma ai proprietari.",
  },
  intro: "Come cercare un alloggio a Marrakech, che cosa comprende il prezzo, i suoi soggiorni, i suoi preferiti, il suo account, che cosa Sigma salva sul suo dispositivo e che cosa Sigma propone ai proprietari.",
  support: "Il nostro team le risponde in francese, inglese, spagnolo e arabo. Il sito, invece, si legge in sette lingue.",
  toc: "Indice",
  sections: {
    rechercher: "Cercare un alloggio",
    sejours: "I suoi soggiorni",
    favoris: "I suoi preferiti",
    compte: "Il suo account",
    cookies: "Cookie e dati salvati sul suo dispositivo",
    proprietaires: "Affidare il suo immobile a Sigma",
  },
  search: {
    intro: "La barra di ricerca ha tre parti: il quartiere, le date e gli ospiti. Nessuna è obbligatoria.",
    where:
      "<b>Quartiere.</b> Sigma propone i quartieri di Marrakech, poi quelli che corrispondono a ciò che digita; ne scelga uno con il mouse, oppure con le frecce e poi Invio. Senza quartiere, la ricerca riguarda tutti gli alloggi.",
    dates: "<b>Date.</b> Scelga la data di arrivo, poi quella di partenza. Con le date vengono mostrati solo gli alloggi liberi per tutto il soggiorno. La sola data di arrivo non viene presa in considerazione.",
    guests:
      "<b>Ospiti.</b> Adulti (dai 18 anni), bambini (da 2 a 17 anni), neonati (meno di 2 anni) e animali, fino a {max} adulti e bambini. Gli alloggi mostrati possono accogliere tutti gli adulti e i bambini indicati; con un animale compaiono solo quelli che li accettano.",
    prices:
      "I prezzi sono in dirham marocchini (MAD), arrotondati al dirham. Senza date, il prezzo mostrato è il prezzo base di una notte, pulizie escluse. Con le date, è il prezzo totale del soggiorno: la somma dei prezzi di ogni notte, che possono variare secondo la stagione o un evento a Marrakech, più le spese di pulizia dell'alloggio",
    pricesWithFee: ", più costi di servizio pari al {percent} di questi due importi.",
    pricesNoFee: ". Sigma non aggiunge costi di servizio.",
    minStay: "Con le date vengono mostrati solo gli alloggi il cui soggiorno minimo è rispettato: può essere più lungo durante le feste di fine anno o un grande evento.",
    currencies: "Accanto al totale di un soggiorno viene indicato, a titolo puramente indicativo, il controvalore in euro, sterline e dollari: il prezzo è fissato e saldato in dirham.",
  },
  stays: {
    list: "Dopo l'accesso, la pagina <a:trips>I miei soggiorni</a> elenca i soggiorni in arrivo, poi quelli passati e annullati, con le date (GG/MM/AAAA), il numero di ospiti e il totale.",
    cancellation:
      "Può annullare un soggiorno futuro da questa pagina fino al giorno prima dell'arrivo. Vale la data del giorno nella destinazione: il giorno dell'arrivo l'annullamento non è più possibile. Un soggiorno annullato resta nell'elenco, contrassegnato come «Annullata», e le sue date tornano disponibili per altri ospiti.",
  },
  wishlists:
    "Il cuore su un alloggio lo aggiunge ai suoi preferiti. Senza account, vengono conservati su questo dispositivo, in questo browser. Quando accede, vengono aggiunti al suo account e rimossi dal dispositivo: li ritrova poi in <a:wishlists>Preferiti</a> ogni volta che ha effettuato l'accesso.",
  account: {
    create:
      "Per creare un account, apra la pagina <a:login>Accesso</a>, scelga «Si registri» e indichi il suo nome, il suo indirizzo e-mail e una password di almeno 8 caratteri. L'accesso è attivo fin dalla creazione dell'account; in seguito potrà accedere con lo stesso indirizzo e la stessa password.",
    session: "L'accesso dura {days} giorni su questo dispositivo e si prolunga quando torna sul sito. Per chiuderlo prima, esca dal menu o dalla pagina Accesso.",
  },
  cookies: {
    intro: "Sigma non utilizza alcun tracciatore di misurazione del pubblico né pubblicitario. Ecco tutto ciò che il sito salva nel suo browser:",
    kindCookie: "Cookie",
    kindLocal: "Archiviazione locale",
    kindOffline: "Database locale (IndexedDB) e cache offline",
    days: "{n} giorni",
    minutes: "{n} minuti",
    untilSignIn: "fino al suo accesso",
    untilCleared: "finché non cancella i dati del sito",
    untilSignOut: "fino all'uscita",
    session: "Mantiene attivo l'accesso. Impostato quando accede, eliminato all'uscita.",
    sessionCache: "Copia cifrata della sua sessione, per non rileggerla a ogni pagina. Impostato mentre l'accesso è attivo, eliminato all'uscita.",
    consent: "Ricorda che ha chiuso il messaggio sui cookie.",
    language: "Ricorda la lingua scelta con il selettore della lingua. Impostato solo quando sceglie una lingua.",
    wishlist: "I suoi preferiti salvati senza account, su questo dispositivo.",
    broadcast: "Avvisa le altre schede aperte quando esce. Non contiene alcun dato personale: un evento, un identificativo di scheda casuale e una data.",
    offline:
      "Solo per il team Sigma, sul dispositivo di un agente che apre «Ma journée»: le sue attività di oggi e di domani, le modifiche non ancora inviate (foto comprese) e una copia della pagina per aprirla senza rete. Tutto viene cancellato all'uscita.",
    secure: "Su una connessione sicura (HTTPS), i due cookie di accesso hanno il prefisso «__Secure-».",
  },
  owners: {
    intro: "Sigma gestisce affitti brevi a Marrakech per conto dei proprietari. Il suo compenso è una commissione di gestione pari al <b>{commission} dei ricavi da locazione</b> del suo immobile, tutto compreso.",
    managementTitle: "Cosa comprende la gestione",
    services: {
      platforms: "La pubblicazione del suo immobile su più piattaforme di affitto.",
      pricing: "La definizione dei prezzi.",
      welcome: "L'accoglienza degli ospiti.",
      cleaning: "Le pulizie e la biancheria.",
      maintenance: "La cura e la manutenzione.",
      photos: "Le foto dell'immobile.",
      report: "Un rapporto mensile.",
    },
    decoration: "L'arredamento dell'immobile prima della messa in affitto è possibile come servizio aggiuntivo, su preventivo.",
    licenseTitle: "Autorizzazione 80-14",
    license: "Sigma prepara per lei la pratica di autorizzazione prevista dalla legge 80-14 sulle strutture ricettive turistiche.",
    next: "L'area proprietari e un modulo per scriverci arriveranno in una prossima versione del sito. Non sono ancora disponibili.",
  },
};
