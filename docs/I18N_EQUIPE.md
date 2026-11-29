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

## Déjà traduit

Cadre et navigation (toutes les rubriques), rôle, déconnexion, sécurité ; tableau de bord (cartes, alertes, résumé IA,
indicateurs, filtres et leurs erreurs de dates) ; agent : **Ma journée** (statuts réseau, file d'attente, check-list,
photos, remarques, messages), **Mes tâches** et la page d'une tâche (check-list, photos, messages des actions).

## Reste à traduire

Les autres pages gardent le français (et `lang="fr"`, de gauche à droite, même dans un cadre arabe) : biens,
réservations, calendrier, synchronisation, opérations, pannes, inspections, stocks, qualité, déclarations, prix,
revenus, conciergerie, messagerie, avis, voyageurs signalés, finances, utilisateurs, paramètres, sécurité du compte, ainsi
que les messages d'erreur métier venus de `lib/server` (`AppError`) et les titres d'onglet (`metadata`). Pour une page :
`const t = staffMessages(access.user.locale)`, ajouter ses clés dans `fr.ts` puis `ar.ts` et `en.ts`, passer `locale` à
`AdminPage`.
