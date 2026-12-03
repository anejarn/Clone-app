# Site et application voyageurs en sept langues

Français (source), espagnol, anglais, italien, néerlandais, allemand, arabe (de droite à gauche).
Portail propriétaire : français, arabe, anglais, espagnol. Espace équipe : inchangé (`docs/I18N_EQUIPE.md`).

## À faire avant la mise en ligne (liste interne — rien de ceci n'apparaît sur le site)

- [ ] **Faire relire par un traducteur humain** les textes à portée juridique, dans les six langues traduites :
  - la page d'aide, qui porte aussi les conditions de séjour et d'annulation et l'information sur les cookies :
    `lib/i18n/site/help/{es,en,it,nl,de,ar}.ts` ;
  - les conditions affichées dans le tunnel de réservation (`pages.booking` et `pages.listing.cancellationValue`
    de `lib/i18n/site/<langue>.ts`) et le bandeau cookies (`ui.cookies`) ;
  - le texte « Vos données personnelles » de l'enregistrement en ligne (`checkin.privacy` de
    `lib/i18n/messages/<langue>.ts`), dont le français reste lui-même « à valider par l'avocat » (loi 09-08, CNDP).
- [ ] **Arabe : relecture par un arabophone natif** de tous les catalogues `ar.ts` (site, aide, guide, messages par
  défaut, réponses aux avis). Traduction faite sans relecture native ; points à vérifier : le vocabulaire marocain
  (« كراء », « رياض », noms des quartiers), les accords après les nombres dans les phrases à variable
  (« {max} مسافرين »), le niveau de langue (pluriel de politesse).
- [ ] Relecture simple (non juridique) de l'italien, du néerlandais et de l'allemand par un locuteur natif : ton,
  vouvoiement, noms des quartiers.
- [ ] V2-3 : relire dans les six langues les textes ajoutés en décembre 2026 — pages quartiers (`pages.neighbourhood`),
  code promo (`pages.booking.promo*`, `ui.errors.PROMO_*`) et l'e-mail du guide (`guideMail` de
  `lib/i18n/messages/<langue>.ts`) ; les textes propres à chaque quartier sont rédigés par l'équipe (Site direct →
  Pages quartiers), jamais copiés d'un autre site.
- [ ] Taux indicatifs EUR / GBP / USD : valeurs par défaut à revoir par les associés (`lib/i18n/currency.ts`).
- [ ] Traduire les fiches : titre et description de chaque bien dans les langues voulues (Biens → un bien →
  « Textes (IA) » → « Traductions »), règlement intérieur et textes du guide (onglet « Guide d'accueil »).
- [ ] Modèles de messages déjà créés par une organisation : ils n'ont que fr/es/en ; ajouter les quatre autres langues
  dans Messagerie → Modèles (les modèles par défaut neufs les ont). Sans texte, le message part en anglais, sinon en
  français.

## Adresses : une par langue pour les pages publiques

- `/fr/…`, `/es/…`, `/en/…`, `/it/…`, `/nl/…`, `/de/…`, `/ar/…` pour l'accueil, `homes`, `experiences`, `services`,
  `aide`, `logements/<id>`, `s/<quartier>/homes` et (V2-3) `quartiers/<quartier>` ; `sitemap.xml` liste chaque page
  publique dans les sept langues avec ses alternatives `hreflang` et `x-default`.
- **Les dossiers de routes ne bougent pas.** `proxy.ts` réécrit `/{langue}/…` vers la route existante et indique la
  langue à la page par un en-tête de requête (`x-sigma-locale`), lu par `lib/server/guest-locale.ts`. Un en-tête
  envoyé par le visiteur est ignoré.
- Une adresse publique **sans préfixe** (anciens liens, `x-default`) est redirigée (307) vers la langue du visiteur :
  son choix (cookie ; à défaut, la langue enregistrée sur son compte s'il est connecté), sinon son navigateur
  (`Accept-Language`), sinon le français.
- Chaque page publique annonce ses versions : `<link rel="alternate" hreflang="…">` pour les sept langues,
  `x-default` sur l'adresse sans préfixe, une adresse canonique par langue (`lib/server/guest-metadata.ts`), et
  l'en-tête `Content-Language`.
- **Pages privées** (Mes séjours, Favoris, Connexion, demande de réservation) : jamais indexées, adresse simple
  (`/trips`), langue = choix du visiteur, sinon navigateur. Elles acceptent aussi un préfixe (`/es/trips`) : une page
  l'ajoute à ses liens quand sa langue n'est pas celle du visiteur (navigateur français sur `/es/…`), pour que la
  langue ne change pas en cours de réservation sans déposer de cookie.
- Espace équipe, portail propriétaire, guide par réservation (`/guide/<jeton>?lang=`), API, PWA : inchangés, jamais
  préfixés. `/{langue}/<autre chose>` répond 404, dans la langue de l'adresse.

### `<html lang>` : limite connue

La page racine est une coquille statique (`<html lang="fr">`) qui ne peut pas lire la requête. Le contenu de chaque
page voyageur porte lui-même `lang` et `dir` (`components/i18n/GuestShell.tsx`), un petit script en ligne dans
`<head>` corrige `<html lang dir>` avant le premier affichage (d'après le préfixe, sinon le cookie de langue), et
`DocumentLang` le maintient lors des navigations. Le HTML brut porte donc `lang="fr"` sur `<html>` et la bonne langue
sur le conteneur ; les moteurs de recherche s'appuient sur `hreflang` et `Content-Language`, qui sont exacts.

## Sélecteur de langue et mémorisation

- Sélecteur dans l'en-tête et le pied de chaque page voyageur (`components/i18n/LanguageSwitcher.tsx`), les langues
  dans leur propre nom ; le guide et l'enregistrement en ligne gardent leur sélecteur à sept langues.
- Le cookie `sigma_lang` (un an) n'est déposé **que lorsque le visiteur choisit une langue** (clic sur le sélecteur,
  ou `/langue?l=…&retour=…` depuis une page privée). Naviguer ne dépose rien ; il est listé dans Aide → Cookies.
- Compte : il n'existe pas de champ « langue » pour un compte voyageur (`users.interfaceLocale` est la langue de
  l'espace équipe) ; rien n'a été ajouté. La langue d'une **réservation directe** est enregistrée
  (`bookings.guestLocale`) : guide et messages du séjour partent dans cette langue.

## Textes

- Aucun texte voyageur en dur : `lib/i18n/site/<langue>.ts` (site : `ui` pour le navigateur, `pages` pour le serveur),
  `lib/i18n/site/help/<langue>.ts` (aide), `lib/i18n/messages/<langue>.ts` (guide, enregistrement, avis),
  `lib/messaging/defaults.ts` + `defaults-i18n.ts` (messages automatiques et réponses), `lib/reviews/replies.ts`.
- Le français est la source. Une clé absente ou vide se lit en **anglais, puis en français** (`mergeFallback`,
  `lib/i18n/site/index.ts`) ; les catalogues sont typés (clé manquante = erreur de compilation) et
  `tests/unit/site-i18n.test.ts` vérifie mêmes clés, mêmes variables `{…}`, mêmes balises, formes de pluriel.
- Pluriels : objets `{ one, other }` (arabe : `zero, one, two, few, many, other`), choisis par `Intl.PluralRules`.
- Balisage léger dans l'aide : `<b>…</b>`, `<a:trips>…</a>` (`components/i18n/Rich.tsx`), jamais de HTML.
- Restent en français : les messages d'erreur détaillés du serveur (`AppError`) — les autres langues affichent un
  texte par code d'erreur (`ui.errors`) ; les avis des voyageurs (leurs propres mots) ; les noms propres.

## Formats et monnaies

- `lib/i18n/format.ts` : dates (`24/11/2026`, `24-11-2026` en néerlandais, `24.11.2026` en allemand), nombres, notes,
  prix (`1 392 MAD`, `MAD 1,392`, `1.392 MAD`). Chiffres latins partout ; en arabe, dates et montants sont isolés de
  gauche à droite. Le français reste `lib/format.ts` au caractère près.
- Les prix sont **calculés, facturés et enregistrés en centimes de dirham, sans changement**. À côté du total d'un
  séjour, une équivalence EUR · GBP · USD est affichée, libellée « indicatif » (`lib/i18n/currency.ts`) : taux par
  défaut = constante de configuration `DEFAULT_INDICATIVE_RATES_MICROS` ; le taux EUR de l'organisation (Finances →
  Paramètres) remplace celui par défaut dès qu'il est renseigné.

## Arabe, de droite à gauche

`dir="rtl"` sur le conteneur et sur `<html>` ; propriétés logiques (`ms-`, `ps-`, `start-`, `text-start`, `border-e`)
dans tous les composants voyageurs ; carrousels et galerie défilent dans le bon sens ; calendrier de recherche
(`react-day-picker`, `dir`) et calendrier des disponibilités (lundi à droite) ; flèches inversées.

## Textes saisis par l'équipe

- Titre et description d'un bien : colonnes `listings.titleTranslations` / `descriptionTranslations` (JSON
  `{ es, en, it, nl, de, ar }`, migration `20261204090000_listing_text_translations`), saisis dans Biens → un bien →
  « Textes (IA) » → « Traductions » ou acceptés depuis un brouillon de l'IA (qui écrit maintenant aussi en italien,
  néerlandais et allemand). Le français reste la fiche.
- Règlement intérieur, itinéraire, consignes d'accès, recommandations, catalogue de conciergerie : mêmes champs
  qu'avant, maintenant dans les sept langues (`lib/i18n/localized.ts`).
- Langue manquante : anglais, puis français ; la fiche le signale sous la description.

## Assistance humaine

Mention sur chaque page (pied de page) et en tête de l'aide : l'équipe répond en français, anglais, espagnol et arabe
(`HUMAN_SUPPORT_LOCALES`, `lib/i18n/locales.ts`).

## Performance

Les pages publiques sont rendues à la demande (la langue vient de la requête) ; les rangées de l'accueil restent en
cache, par catégorie et par langue (`lib/data/repo.ts`).

## Ajouter une langue

`GUEST_LOCALES` et `LOCALE_INFO` (`lib/i18n/locales.ts`), un fichier par catalogue cité plus haut, la liste du
`matcher` de `proxy.ts`, la locale du calendrier (`components/search/DateRangeCalendar.tsx`).
