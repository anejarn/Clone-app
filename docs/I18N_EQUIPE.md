# Espace équipe en français, arabe et anglais

**Arabe : à relire par un arabophone** avant la mise en ligne (traduction faite sans relecture native ; vérifier le
vocabulaire métier : « associé », « agent terrain », « autorisation 80-14 », « déclaration », « ménage »).

## Fonctionnement

- L'espace équipe a ses trois langues (`STAFF_LOCALES` : fr, ar, en) ; le portail propriétaire a en plus l'espagnol.
- Même mécanisme que le portail propriétaire (`lib/i18n/owner/`) : catalogues typés `lib/i18n/staff/fr.ts` (la
  **source**), `ar.ts`, `en.ts`. Une clé absente est une erreur de type, et `tests/unit/staff-i18n.test.ts` vérifie que
  les trois catalogues ont exactement les mêmes clés, aucune vide, et les mêmes variables `{…}`.
- La langue est **enregistrée sur le compte** (`users.interfaceLocale`, `fr` par défaut, migration
  `20261203090000_interface_locale`) ; chaque membre la change avec le sélecteur FR · ع · EN du cadre (barre du haut sur
  téléphone, bas du menu sur ordinateur), un simple formulaire (`app/admin/langue/actions.ts`), une fois la double authentification activée.
- `checkAccess` renvoie la langue (`access.user.locale`) : une page passe `locale` à `AdminPage` (attributs `lang` et
  `dir` sur `<main>`) et lit ses textes avec `staffMessages(locale)`. Les composants client reçoivent seulement leurs
  textes en propriétés ; `lib/i18n/staff/text.ts` (`fill`, `plural`, `isolate`, titres de jour) n'importe aucun
  catalogue.
- Arabe de droite à gauche : le menu porte `dir="rtl"` et tout le cadre suit (`.admin-shell` dans `app/globals.css`), le
  menu passe à droite ; propriétés logiques (`ms-`, `ps-`, `text-start`, `border-e`) dans les composants traduits.
- Formats identiques dans les trois langues : dates JJ/MM/AAAA, heures 24 h, montants en MAD, chiffres latins ; en
  arabe, dates et montants sont isolés de gauche à droite (`staffDate`, `staffDateTime`, `staffMad`). L'anglais écrit
  « MAD 1,250.50 », comme le portail propriétaire.
- Les données saisies (noms des logements, consignes, remarques, messages) ne sont jamais traduites.

## Titres d'onglet et erreurs métier

- **Titres d'onglet** de toutes les pages : `export const generateMetadata = staffTitle("Biens")` (`lib/server/staff-metadata.ts`)
  lit la langue de la session et donne un titre complet (« Biens · Espace équipe Sigma », « العقارات · فضاء فريق سيغما »,
  « Properties · Sigma team space ») ; les titres sont dans `titles` des catalogues, la clé est le titre français. Le
  test unitaire vérifie que chaque `staffTitle("…")` de `app/admin` a sa clé.
- **Erreurs métier** (`AppError` de `lib/server`) : `checkAccess` lie la requête à la langue du membre de l'équipe
  (`lib/server/request-locale.ts`, comme l'organisation) et `AppError` écrit alors son message dans cette langue
  (`lib/i18n/staff/errors/{fr,ar,en}.ts`, la clé est le message français). Voyageurs, propriétaires, worker et tests :
  toujours en français. Le test unitaire vérifie que chaque message fixe levé dans `lib/server` est traduit. Les
  messages construits avec des valeurs (`${…}`) sont reconnus par leur modèle (`lib/i18n/staff/errors/templates.ts` :
  le message français avec ses valeurs en `{…}`, et ses traductions) ; les valeurs restent telles qu'elles ont été
  levées. Un message sans modèle reste en français.
- **Validation champ par champ** (`lib/admin/*-form.ts`, écrite en français et partagée avec le worker et les tests) :
  l'action passe ses `fieldErrors` par `localizeFieldErrors` (`lib/i18n/staff/fields.ts` : libellé du champ, puis la
  suite du message, valeurs gardées).
- **Titres de tâche** : le titre par défaut d'un type et les titres écrits par le système (« Réapprovisionner : … »,
  « Maintenance : … ») s'affichent dans la langue du membre (`taskTitleText`, `lib/operations/labels.ts`) ; un titre
  tapé par l'équipe reste tel quel.
- Les actions dont le contrôle d'accès est dans un `try` lisent la langue avec `requestStaffLocale()`.
- Les messages de succès et d'erreur propres aux actions (`app/admin/**/actions.ts`) sont dans la section de la page.

## Déjà traduit

Tout l'espace équipe : cadre et navigation, bandeau des alertes de synchronisation, tableau de bord, Ma journée, Mes
tâches (codes d'accès compris), Opérations, Pannes, Inspections, Stocks, Sécurité du compte (et ses erreurs de
connexion), Réservations (avec le partage des revenus, le bouton de conversation et « Signaler ce voyageur »),
Calendrier, Biens (Plateformes compris : règles anti-double réservation, cartes, guides pas à pas, liste de vérification,
journal), Déclarations, Messagerie (boîte, conversation, à envoyer, modèles), Finances (vue mensuelle, dépenses,
relevés, journal, paramètres), Conciergerie (catalogue, partenaires, services, demandes, ventes au bon moment),
Synchronisation (vue d'ensemble, conflits, e-mails, prix à reporter), Prix, Revenus, Qualité, Avis, Voyageurs
signalés, Utilisateurs, Paramètres (et IA), l'historique (`AuditList`, `audit` des catalogues).
Le test e2e `langue-equipe` parcourt en arabe le tableau de bord, Mes tâches, Opérations, Pannes, Inspections,
Réservations, Calendrier, Biens, Déclarations, Messagerie, Synchronisation, Prix, Conciergerie, Avis, Utilisateurs,
Paramètres (bureau) et Ma journée, Signaler une panne (téléphone), avec axe.

## Reste à traduire

Les textes calculés en français par les modules purs sont traduits à l'affichage, par modèles
(`lib/i18n/staff/computed.ts`, même méthode que les erreurs : le modèle français et ses valeurs, jamais de texte à
moitié traduit ; `tests/unit/staff-computed.test.ts` vérifie que tout ce que les modules produisent est couvert) :
- les raisons des suggestions de prix (`lib/revenue/rules.ts`) ;
- le détail de chaque contrôle de conformité (`lib/quality/compliance.ts` ; le certificat PDF reste en français) ;
- les valeurs des rappels de prix (« du 12/02 au 15/02 (nuits incluses) », « +10 % sur le prix de base »).
Le message d'invitation part dans la langue du membre qui invite (`lib/admin/users.ts invitationText`).

Restent en français, volontairement : les libellés des écritures du journal financier (`lib/finance/post.ts`) — c'est
la pièce comptable, transmise à l'expert-comptable ; et le motif recopié dans le journal des prix.
La page de connexion, commune avec les voyageurs et les propriétaires, suit la langue du site voyageur (sept langues,
`docs/I18N_VOYAGEURS.md`) : la langue du membre n'est pas connue avant la connexion. Pour ajouter une page : `const t = staffMessages(access.user.locale)`, ses clés
dans `fr.ts` puis `ar.ts` et `en.ts`, `locale` à `AdminPage`, les textes en propriétés aux composants client.
`lib/i18n/staff/text.ts` a les formats sans catalogue pour le navigateur (`dateText`, `dateTimeText`, `priceText`,
`madText`, `staffIntl`).
