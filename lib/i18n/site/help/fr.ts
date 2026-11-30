/**
 * The help page (/aide) in French: the SOURCE. It also holds what the site says about stays and their cancellation
 * (the booking conditions shown to guests) and about cookies and storage (legal information).
 * Markup: <b>…</b> bold, <a:trips>…</a>, <a:wishlists>…</a>, <a:login>…</a> links; placeholders in braces.
 *   is a no-break space (French typography before « : ; ? ! » and inside « … »).
 */
export const fr = {
  meta: {
    title: "Aide",
    description:
      "Rechercher un logement sur Sigma, ce que comprend le prix, vos séjours et leur annulation, les favoris, votre compte, les cookies, et l'offre de Sigma aux propriétaires.",
  },
  intro:
    "Comment rechercher un logement à Marrakech, ce que comprend le prix, vos séjours, vos favoris, votre compte, ce que Sigma enregistre sur votre appareil, et ce que Sigma propose aux propriétaires.",
  support: "Notre équipe vous répond en français, en anglais, en espagnol et en arabe. Le site, lui, se lit en sept langues.",
  toc: "Sommaire",
  sections: {
    rechercher: "Rechercher un logement",
    sejours: "Vos séjours",
    favoris: "Vos favoris",
    compte: "Votre compte",
    cookies: "Cookies et stockage sur votre appareil",
    proprietaires: "Confier votre bien à Sigma",
  },
  search: {
    intro: "La barre de recherche a trois parties : le quartier, les dates et les voyageurs. Aucune n'est obligatoire.",
    where:
      "<b>Quartier.</b> Sigma propose les quartiers de Marrakech, puis ceux qui correspondent à ce que vous tapez ; choisissez-en un à la souris, ou avec les flèches puis Entrée. Sans quartier, la recherche porte sur tous les logements.",
    dates:
      "<b>Dates.</b> Choisissez la date d'arrivée, puis celle de départ. Avec des dates, seuls les logements libres pendant tout le séjour sont affichés. Une date d'arrivée seule n'est pas prise en compte.",
    guests:
      "<b>Voyageurs.</b> Adultes (18 ans et plus), enfants (de 2 à 17 ans), bébés (moins de 2 ans) et animaux, jusqu'à {max} adultes et enfants. Les logements affichés peuvent accueillir tous les adultes et enfants indiqués ; avec un animal, seuls ceux qui acceptent les animaux apparaissent.",
    prices:
      "Les prix sont en dirhams marocains (MAD), arrondis au dirham. Sans dates, le prix affiché est le prix de base d'une nuit, hors ménage. Avec des dates, c'est le prix total du séjour : la somme des prix de chaque nuit, qui peuvent varier selon la saison ou un événement à Marrakech, plus les frais de ménage du logement",
    pricesWithFee: ", plus des frais de service de {percent} de ces deux montants.",
    pricesNoFee: ". Sigma n'ajoute pas de frais de service.",
    minStay:
      "Avec des dates, seuls les logements dont la durée minimale de séjour est respectée sont affichés : elle peut être plus longue pendant les fêtes de fin d'année ou un grand événement.",
    currencies:
      "À côté du total d'un séjour, une équivalence en euros, en livres sterling et en dollars est donnée à titre indicatif : le prix est fixé et réglé en dirhams.",
  },
  stays: {
    list: "Une fois connecté, la page <a:trips>Mes séjours</a> liste vos séjours à venir, puis vos séjours passés et annulés, avec leurs dates (JJ/MM/AAAA), le nombre de voyageurs et le total.",
    cancellation:
      "Vous pouvez annuler un séjour à venir depuis cette page jusqu'à la veille de votre arrivée. C'est la date du jour à la destination qui compte : le jour de l'arrivée, l'annulation n'est plus possible. Un séjour annulé reste dans la liste, marqué « Annulée », et ses dates redeviennent disponibles pour d'autres voyageurs.",
  },
  wishlists:
    "Le cœur sur un logement l'ajoute à vos favoris. Sans compte, ils sont gardés sur cet appareil, dans ce navigateur. Quand vous vous connectez, ils sont ajoutés à votre compte et retirés de l'appareil : vous les retrouvez ensuite dans <a:wishlists>Favoris</a> chaque fois que vous êtes connecté.",
  account: {
    create:
      "Pour créer un compte, ouvrez la page <a:login>Connexion</a>, choisissez « Inscrivez-vous » et indiquez votre prénom, votre adresse e-mail et un mot de passe d'au moins 8 caractères. Vous êtes connecté dès la création du compte, puis vous vous reconnectez avec la même adresse et le même mot de passe.",
    session:
      "Votre connexion dure {days} jours sur cet appareil et se prolonge quand vous revenez sur le site. Pour la fermer avant, déconnectez-vous depuis le menu ou la page Connexion.",
  },
  cookies: {
    intro: "Sigma n'utilise aucun traceur de mesure d'audience ni de publicité. Voici tout ce que le site enregistre dans votre navigateur :",
    kindCookie: "Cookie",
    kindLocal: "Stockage local",
    kindOffline: "Base locale (IndexedDB) et cache hors connexion",
    days: "{n} jours",
    minutes: "{n} minutes",
    untilSignIn: "jusqu'à votre connexion",
    untilCleared: "jusqu'à ce que vous effaciez les données du site",
    untilSignOut: "jusqu'à la déconnexion",
    session: "Vous garde connecté. Posé quand vous vous connectez, supprimé à la déconnexion.",
    sessionCache: "Copie chiffrée de votre session, pour ne pas la relire à chaque page. Posé quand vous êtes connecté, supprimé à la déconnexion.",
    consent: "Retient que vous avez fermé le message sur les cookies.",
    language: "Retient la langue que vous avez choisie avec le sélecteur de langue. Posé seulement quand vous choisissez une langue.",
    wishlist: "Vos favoris enregistrés sans compte, sur cet appareil.",
    broadcast:
      "Prévient vos autres onglets ouverts quand vous vous déconnectez. Ne contient aucune donnée personnelle : un événement, un identifiant d'onglet tiré au hasard et une date.",
    offline:
      "Équipe Sigma uniquement, sur l'appareil d'un agent qui ouvre « Ma journée » : ses tâches du jour et du lendemain, ses changements pas encore envoyés (photos comprises) et une copie de la page pour l'ouvrir sans réseau. Tout est effacé à la déconnexion.",
    secure: "Sur une connexion sécurisée (HTTPS), les deux cookies de connexion portent le préfixe « __Secure- ».",
  },
  owners: {
    intro:
      "Sigma gère des locations de courte durée à Marrakech pour le compte de propriétaires. Sa rémunération est une commission de gestion de <b>{commission} des revenus locatifs</b> de votre bien, tout compris.",
    managementTitle: "Ce que comprend la gestion",
    services: {
      platforms: "La mise en ligne de votre bien sur plusieurs plateformes de location.",
      pricing: "La fixation des prix.",
      welcome: "L'accueil des voyageurs.",
      cleaning: "Le ménage et le linge.",
      maintenance: "L'entretien et la maintenance.",
      photos: "Les photos du bien.",
      report: "Un rapport mensuel.",
    },
    decoration: "La décoration du bien avant sa mise en location est possible en plus, sur devis.",
    licenseTitle: "Autorisation 80-14",
    license: "Sigma prépare pour vous le dossier d'autorisation prévu par la loi 80-14 sur l'hébergement touristique.",
    next: "L'espace propriétaire et un formulaire pour nous écrire arrivent dans une prochaine version du site. Ils ne sont pas encore disponibles.",
  },
};
