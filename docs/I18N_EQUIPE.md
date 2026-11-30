# Espace équipe en français, arabe et anglais

**Arabe : à relire par un arabophone** avant la mise en ligne (traduction faite sans relecture native ; vérifier le
vocabulaire métier : « associé », « agent terrain », « autorisation 80-14 », « déclaration », « ménage »).

## Fonctionnement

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
  messages construits avec des valeurs (`${…}`, une trentaine) restent en français.
- Les messages de succès et d'erreur propres aux actions (`app/admin/**/actions.ts`) sont dans la section de la page.

## Déjà traduit

Cadre et navigation (toutes les rubriques), rôle, déconnexion ; tableau de bord (cartes, alertes, résumé IA,
indicateurs, filtres et leurs erreurs de dates, badges des pannes) ; agent : **Ma journée** (statuts réseau, file
d'attente, check-list, photos, remarques, messages), **Mes tâches** et la page d'une tâche ; **Opérations** (liste,
filtres, page d'une tâche, nouvelle tâche, formulaires et messages des actions) ; **Pannes** (liste, filtres, page d'une
panne et son suivi, signalement, formulaires, badges, messages) ; **Inspections** (liste, inspection d'un logement) ;
**Stocks** ; **Sécurité du compte** (double authentification ; le portail propriétaire garde ces écrans en français) ;
**Réservations** (liste, filtres, page d'une réservation avec voyageur signalé, fiches et taxe, messages automatiques,
lien du guide d'accueil, changement de dates et annulation, nouvelle saisie et son aperçu de prix, messages des actions) ;
**Calendrier** (frise, agenda sur téléphone, panneau d'une réservation, légende ; la frise se lit de gauche à droite
dans les trois langues, les noms des biens suivent la langue) ; **Biens** (liste, fiche, badges et autorisation 80-14,
photos, nouveau bien et modification, guide d'accueil du bien et réglages communs, textes proposés par l'IA, en-tête
de l'onglet Plateformes) ; **Déclarations** (liste, fiches voyageurs d'un séjour, enregistrement en ligne, saisie des
fiches — aussi depuis « Mes tâches » —, taxe de séjour d'un séjour et du mois, boutons et messages ; noms des pays
dans la langue du membre, les exports DGSN restent en français).
Le test e2e `langue-equipe` parcourt en arabe le tableau de bord, Mes tâches, Opérations, Pannes, Inspections,
Réservations, Calendrier, Biens, Déclarations (bureau) et Ma journée, Signaler une panne (téléphone), avec axe.

## Reste à traduire

Ces pages gardent le français (et `lang="fr"`, de gauche à droite, même dans un cadre arabe) : synchronisation (et,
dans Biens → Plateformes, les règles anti-double réservation, les cartes et guides pas à pas de chaque plateforme, le
journal), qualité, prix, revenus, conciergerie, messagerie, avis, voyageurs signalés, finances, utilisateurs,
paramètres. Dans une page traduite, les cartes de ces sections restent en français dans un bloc `lang="fr"` (page
d'une réservation : partage des revenus, bouton de conversation, formulaire « Signaler ce voyageur »). Les codes
d'accès de « Mes tâches » (`TaskCodes`) restent aussi en français. Restent aussi en français :
l'historique (`components/admin/users/AuditList.tsx`, marqué `lang="fr"`), les messages de validation champ par champ
de `lib/admin/*-form.ts`, les messages d'erreur de connexion (`lib/auth-messages.ts`), les messages `AppError`
construits avec des valeurs, et les titres de tâche par défaut enregistrés sur les tâches. Pour une page :
`const t = staffMessages(access.user.locale)`, ajouter ses clés dans `fr.ts` puis `ar.ts` et `en.ts`, passer `locale` à
`AdminPage`, et aux composants client leurs textes en propriétés (le guide d'accueil, formulaires imbriqués, les
reçoit par un contexte : `<GuideTexts>` de `components/admin/guide/GuideForms.tsx`). `lib/i18n/staff/text.ts` a les
formats sans catalogue pour le navigateur (`dateText`, `dateTimeText`, `priceText`, `madText`, `staffIntl`).
