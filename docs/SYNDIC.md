# Syndic de copropriété (V2-5)

Module de gestion des copropriétés dont l'organisation est le syndic (loi 18-00 modifiée par les lois 106-12 et 30-24).
L'application **implémente les mécanismes** (répartition, encaissements, relances, votes) ; elle **ne contient aucune règle
légale vérifiée** : chaque seuil, délai ou majorité est un **paramètre de la copropriété**, avec une valeur par défaut
marquée « à faire valider par un juriste » dans l'interface (Syndic → copropriété → Paramètres).

## 1. Modèle de données

Toutes les tables portent `organizationId` et sont isolées par la sécurité au niveau des lignes (`org_isolation`,
migrations `20261207090000_syndic`, `20261207090100_syndic_rules`, `20261207090200_syndic_cascades`, puis
`20261211090000_v2_completion` et `20261211090100_v2_completion_rules` pour les pouvoirs et les périodes de propriété). Des clés
étrangères composites `(coproprieteId, organizationId)` et le déclencheur `copro_links_check` empêchent qu'une ligne
pointe vers un lot, un copropriétaire, une clé ou une résolution d'une autre copropriété.

| Table | Rôle |
|---|---|
| `coproprietes` | la copropriété et ses paramètres (§ 4) |
| `copro_buildings`, `copro_lots` | bâtiments ; lots (numéro, type, étage, surface) |
| `copro_owners` | copropriétaires (avec ou sans compte), drapeau **conseil syndical** ; `userId` = compte `COOWNER` |
| `copro_ownerships` | qui possède quel lot **aujourd'hui**, avec sa **quote-part** (points de base, total 10 000 par lot) et la date d'acquisition `since` (vide : depuis l'origine) |
| `copro_ownership_periods` | les **anciens propriétaires** d'un lot, avec leurs dates (du … au … inclus), écrits quand une vente est enregistrée (§ 2) |
| `copro_keys`, `copro_tantiemes` | clés de répartition (une clé « Charges générales » par copropriété, clés spéciales : ascenseur d'un bâtiment, piscine…) et tantièmes par lot |
| `copro_budgets`, `copro_budget_lines` | budget prévisionnel annuel par catégorie et par clé ; statut brouillon → voté → clôturé |
| `copro_calls`, `copro_call_items` | appels de fonds (provisions, exceptionnel, régularisation) et leurs lignes par lot et par copropriétaire |
| `copro_payments` | encaissements saisis à la main (virement, chèque, espèces) ; jamais supprimés, annulés avec motif |
| `copro_reminders` | relances envoyées (niveau, montant, échéance la plus ancienne) |
| `copro_invoices`, `copro_files` | factures fournisseurs (fichier scanné PDF / photo), photos des tickets, documents d'AG |
| `copro_tickets`, `copro_ticket_events` | tickets des parties communes et leur historique |
| `copro_assemblies`, `copro_resolutions`, `copro_votes` | assemblées, résolutions (clé, majorité, seuils), votes **immuables** (déclencheur `copro_votes_immutable`) ; `copro_votes.proxyId` quand le vote est exprimé par un mandataire |
| `copro_proxies` | les **pouvoirs** d'une assemblée : lot, copropriétaire qui le donne, mandataire (un copropriétaire, ou une personne nommée), révocation (§ 4) |

**Comptabilité séparée** : aucune de ces tables n'est lue par les finances de l'organisation (journal
`financial_entries`, relevés propriétaires, tableau de bord). Les montants sont des centimes de dirham entiers. Inversement, les **services aux résidents** (V2-6 : maintenance privative, gaz, ménage, suivi à distance) sont facturés
par l'organisation au résident et comptabilisés dans son journal (`RESIDENT_SERVICE`) : ils n'écrivent jamais dans ces
tables (`docs/architecture.md`, V2-6).

**Rôle `COOWNER`** : un compte copropriétaire appartient à une organisation et peut être lié à plusieurs copropriétaires
(un par copropriété). Il est créé par une invitation depuis la copropriété (Syndic → Copropriétaires → « Donner accès »),
ou lié directement si un compte copropriétaire existe déjà avec la même adresse. Le rôle n'est jamais donné depuis
Utilisateurs. Double authentification facultative (`/copropriete/securite`).

**Un compte = un rôle (limite connue, voulue pour l'instant).** Une adresse e-mail n'a qu'un compte, et un compte
n'a qu'un rôle (associé, agent, propriétaire, partenaire, copropriétaire ou voyageur). Une personne qui a deux rôles —
par exemple propriétaire d'un logement géré **et** copropriétaire d'une résidence dont l'organisation est le syndic, ou
associé et propriétaire — utilise **une adresse e-mail différente pour chaque rôle**. Conséquences : l'invitation d'une
adresse déjà membre est refusée (« déjà membre de l'organisation ») ; changer le rôle d'un compte copropriétaire le
détache de ses copropriétés ; ses deux espaces ne se voient pas l'un l'autre. Le rappel est affiché sur la page
d'invitation (Utilisateurs → Inviter) et sur l'onglet Copropriétaires. Réunir plusieurs rôles sur un compte serait une
refonte des accès (non prévue en V2).

## 2. Règles de répartition (`lib/syndic/allocation.ts`, testées dans `tests/unit/syndic-allocation.test.ts`)

Toutes les répartitions utilisent la **méthode du plus fort reste** : chaque part reçoit la partie entière de son quota
exact, les centimes restants vont un par un aux plus forts restes (égalité : le premier dans l'ordre — lots triés par
bâtiment puis numéro, copropriétaires par identifiant). **La somme des parts est toujours exactement le montant réparti**,
à chaque niveau :

1. montant annuel d'une clé → périodes de l'année (`callsPerYear` parts égales, les premières périodes prennent les
   centimes en trop) ;
2. montant d'une clé pour la période → lots, selon leurs tantièmes dans cette clé (un lot à 0 tantième ou absent de la
   clé ne paie rien) ;
3. montant d'un lot pour une clé → ses copropriétaires, selon leurs quotes-parts ;
4. **fonds de travaux** : taux × budget annuel (arrondi au centime, demi au-dessus), réparti sur les périodes puis selon
   la clé générale.

Une clé n'est utilisable (appel, vote) que si la somme de ses tantièmes est **égale** au total déclaré (1000, 10000…) ;
un lot qui reçoit un montant doit avoir des propriétaires dont les quotes-parts font 100 %.

**Régularisation de fin d'exercice** : pour chaque clé, dépenses réelles de l'année (factures rattachées à une ligne de
budget → sa clé ; sans ligne → clé générale) réparties comme ci-dessus, moins les provisions appelées (partie « charges »
des appels provisionnels, sans le fonds de travaux, qui n'est pas régularisé). Positif : complément dû ; négatif : crédit.
La somme des lignes est exactement (réel − provisions).

**Vente d'un lot en cours d'année (mutation) — règle « à faire valider par un juriste ».** Sur l'onglet Lots et
tantièmes, « Vente du lot » enregistre la **date de la vente** (premier jour de l'acquéreur, au plus tard aujourd'hui)
et les acquéreurs avec leurs quotes-parts : les propriétaires précédents sont conservés dans l'historique jusqu'à la
veille (`copro_ownership_periods`), les acquéreurs possèdent le lot depuis cette date (`copro_ownerships.since`).

- **Appels** : un appel va aux propriétaires du lot **à sa date d'émission** (`ownersAt`). Émis le jour de la vente ou
  après → l'acquéreur ; daté d'avant (appel antidaté) → le vendeur. Les appels déjà émis ne sont jamais modifiés.
- **Régularisation de fin d'exercice** : la part réelle du lot (par clé) est répartie entre ses propriétaires successifs
  **au prorata des jours** de l'année civile que chacun couvre (365, ou 366 les années bissextiles ; plus fort reste,
  centime restant à la période la plus ancienne en cas d'égalité), puis entre les propriétaires d'une même période
  selon leurs quotes-parts. Chacun retrouve **les provisions qui lui ont été appelées** : ligne = part réelle au
  prorata − provisions appelées (positive : complément ; négative : crédit). La somme reste exactement (réel −
  provisions). Vente le 1er janvier : le vendeur ne porte aucun jour de l'année ; le 31 décembre : l'acquéreur en
  porte un. Plusieurs ventes dans l'année : une période par propriétaire. Jours sans propriétaire connu : attribués au
  propriétaire suivant.
- Une simple **correction** des propriétaires (« Enregistrer les propriétaires ») ne date rien : sans vente enregistrée,
  le comportement est celui d'avant (les propriétaires actuels portent l'année entière, l'ancien retrouve ses
  provisions en crédit).
- Testé : `tests/unit/syndic-allocation.test.ts` (année bissextile, vente le premier et le dernier jour, plusieurs
  ventes, indivision, sommes exactes sur tirages aléatoires), `tests/integration/syndic-v2.test.ts`.

Ce que la loi ou le règlement de copropriété prévoit réellement (répartition entre vendeur et acquéreur, opposabilité
au syndic, date à retenir : acte, notification) **n'est pas vérifié** : la règle ci-dessus est une convention de calcul
à valider (§ 6).

**Export comptable de la copropriété** (Budget → « Export comptable AAAA (CSV) », `lib/syndic/export.ts`,
`/admin/syndic/<id>/export?annee=AAAA[&format=machine]`) : un fichier par exercice — journal des **appels** (une ligne
par lot, copropriétaire et clé ; fonds de travaux à part ; la régularisation de l'exercice y figure quelle que soit sa
date d'émission), **encaissements** de l'année (les paiements annulés restent, marqués), **factures** fournisseurs de
l'année avec leur catégorie et leur clé. Mêmes formats que l'export de l'organisation (français pour Excel : `;`,
JJ/MM/AAAA, virgule décimale ; « machine » : `,`, dates ISO, centimes), mais **séparé** : aucune écriture du journal de
l'organisation n'y figure, et inversement. Chaque export est journalisé.

## 3. Encaissements et relances (`lib/syndic/payments.ts`, `lib/syndic/reminders.ts`)

- Un paiement est imputé **à l'appel le plus ancien d'abord** (par échéance, puis date d'émission). Les crédits d'une
  régularisation négative agissent comme un paiement à leur date. Un trop-perçu est une **avance** qui règle
  automatiquement les appels suivants. L'imputation est recalculée à chaque lecture (jamais stockée) : une annulation ou
  un nouvel appel est pris en compte immédiatement.
- Solde par copropriétaire et par lot ; « en retard » = reste dû après l'échéance. Taux d'encaissement = réglé ÷ appelé
  parmi les appels déjà échus.
- Relance : à partir de l'appel impayé le plus ancien (échéance D), le niveau atteint est le plus haut délai dépassé
  (`reminderDelaysDays`, par défaut 15 / 45 / 90 jours). Une relance par niveau et par échéance ; elle est journalisée,
  envoyée par e-mail si possible, et la lettre PDF est disponible (Encaissements). Envoi manuel (« Envoyer les relances
  dues ») ou automatique chaque matin (tâche `syndic-reminders` du worker, si la copropriété l'a activé).
- **Pas de paiement en ligne** (V2-1 attend le choix du prestataire) : les paiements sont saisis par l'équipe.

## 4. Assemblées générales et votes (`lib/syndic/votes.ts`)

- Convocation : date, lieu et/ou lien de visio, ordre du jour (résolutions), documents joints, fenêtre de vote
  électronique (close au plus tard à l'heure de l'AG). Refusée si l'AG a lieu moins de `noticeDays` jours après l'envoi.
  Chaque copropriétaire ayant un e-mail reçoit la convocation en PDF (notifier).
- Vote : **un vote par lot et par résolution** (pour / contre / abstention), pondéré par les tantièmes du lot dans la clé
  de la résolution ; non modifiable (contrainte unique + déclencheur), journalisé. Un lot en indivision vote une seule
  fois : le premier de ses copropriétaires qui vote (à valider : la loi prévoit un mandataire commun). Pas de résultat
  partiel affiché aux copropriétaires pendant le vote.
- **Quorum** : tantièmes ayant voté (abstentions comprises) ≥ quorum × total de la clé. Non atteint → résolution rejetée.
- **Majorités** (paramètres de chaque résolution, valeurs par défaut de la copropriété) :
  - simple : plus de tantièmes « pour » que « contre » (abstentions non comptées) ;
  - absolue : « pour » **strictement plus** que le seuil × total des tantièmes (défaut 50 %) ;
  - qualifiée : « pour » **au moins** le seuil × total (défaut 66,67 %) ;
  - double : « pour » ≥ seuil des tantièmes (défaut 66,67 %) **et** copropriétaires « pour » ≥ seuil en nombre (défaut
    50 %) — un copropriétaire compte « pour » si ses tantièmes pour dépassent ses tantièmes contre ;
  - unanimité : tous les tantièmes de la clé « pour ».
  Comparaisons en entiers (pas d'arrondi).
- Clôture : résultats calculés sur le serveur, **figés** sur chaque résolution ; procès-verbal PDF tiré de ces résultats.
- **Pouvoirs (procurations)** — pour une assemblée donnée, un copropriétaire donne pouvoir pour **un lot** :
  - à un **autre copropriétaire de la même copropriété**, depuis son espace (ou saisi par un associé) : le mandataire
    vote pour ce lot depuis son propre espace ;
  - à une **personne nommée** qui n'est pas copropriétaire, saisie par un associé (pouvoir reçu sur papier) : ses votes
    sont enregistrés par un associé (« Vote du mandataire »), journalisés à son nom d'utilisateur.
  - Tant que le pouvoir est actif, **seul le mandataire vote** pour le lot (le copropriétaire qui l'a donné est refusé,
    par l'application et par la base : déclencheur `copro_votes_proxy_check`) ; un lot ne vote toujours qu'**une fois**
    par résolution.
  - **Limite par mandataire** : `maxProxiesPerHolder` copropriétaires au plus par mandataire et par assemblée (plusieurs
    lots d'un même copropriétaire comptent une fois) — paramètre de la copropriété, défaut 3, **« à faire valider par
    un juriste »** (aucune valeur légale n'est codée).
  - **Révocable** par celui qui l'a donné (ou par un associé) **tant que le lot n'a pas voté** pour cette assemblée —
    donc avant l'ouverture du vote et, après, jusqu'au premier vote du mandataire pour ce lot ; ensuite, et une fois
    l'assemblée close, plus jamais. Un pouvoir n'est jamais supprimé ni modifié (seulement révoqué).
  - **Quorum et majorités** : un vote sous pouvoir compte comme tout vote (tantièmes du lot dans le quorum et les
    majorités) et, pour la double majorité, compte pour **le copropriétaire qui a donné le pouvoir**, pas pour le
    mandataire. Le résultat figé garde le nombre de lots et de tantièmes votés par pouvoir.
  - **Procès-verbal** : liste des pouvoirs (lot, mandant, mandataire, « le mandataire n'a pas voté » le cas échéant) et,
    par résolution, « dont par pouvoir : N lot(s), T tantièmes ». La convocation mentionne la possibilité et la limite.
  - Donner, révoquer et voter sous pouvoir sont **journalisés** (le nom d'un mandataire non copropriétaire n'est pas
    recopié dans le journal). Tests : `tests/unit/syndic-votes.test.ts`, `tests/integration/syndic-v2.test.ts`,
    `tests/e2e/v2-completion.spec.ts`.

## 4 bis. Langue des documents

Convocation, avis d'appel de charges, relance (e-mail et lettre PDF), accès à l'espace : dans la **langue du
copropriétaire** — celle qu'il a choisie dans son espace (retenue sur son compte), sinon la « langue des documents »
saisie sur sa fiche (onglet Copropriétaires), sinon le français. Français, anglais, espagnol ; en **arabe**, l'e-mail est
en arabe mais le **PDF reste en français** : les polices standard des PDF n'ont pas de caractères arabes ni d'écriture
de droite à gauche (il faudrait embarquer une police arabe et un moteur de mise en forme — `docs/architecture.md`).
Le procès-verbal téléchargé depuis l'espace copropriétaire suit la langue de l'espace. Ce que les personnes ont saisi
(titres de résolutions, libellés) n'est jamais traduit. Les messages de validation des formulaires du syndic suivent la
langue du membre de l'équipe (arabe, anglais).

## 5. Transparence

- Copropriétaire : son compte (appels, paiements, relances), budget voté et dépenses réelles par catégorie, factures
  (fichiers consultables), tickets (sans l'identité de celui qui les a signalés, sauf lui-même), assemblées.
- Impayés : **totaux seulement** (montant en retard, nombre de copropriétaires concernés, taux d'encaissement). Les noms
  ne sont visibles que par le **conseil syndical** si `debtorNamesToCouncil` (par défaut oui), ou par tous si
  `debtorNamesToAll` (par défaut non). Jamais les coordonnées d'un autre copropriétaire.
- Équipe : toutes les copropriétés, taux d'encaissement, retards, tickets ouverts, prochaine AG.

## 6. À faire valider par un juriste avant la mise en service

Chaque valeur ci-dessous est un **paramètre modifiable** ; la valeur par défaut n'est **pas** une règle légale vérifiée.

| Paramètre | Défaut | Question |
|---|---|---|
| `callsPerYear` | 4 (trimestriel) | périodicité des appels prévue par le règlement / la loi |
| `worksFundBps` | 5 % du budget | taux minimal du fonds de travaux (lois 106-12 / 30-24) |
| `paymentDueDays` | 30 jours | délai d'exigibilité d'un appel |
| `reminderDelaysDays` | 15, 45, 90 jours | délais et forme des relances, mise en demeure, recouvrement |
| `quorumBps` | 50 % des tantièmes | quorum d'une AG (et seconde convocation) |
| `noticeDays` | 15 jours | délai de convocation |
| `absoluteThresholdBps` | > 50 % | majorité absolue |
| `qualifiedThresholdBps` | ≥ 66,67 % | majorité qualifiée |
| `doubleThresholdBps`, `doubleHeadcountBps` | ≥ 66,67 % des tantièmes, ≥ 50 % des copropriétaires | double majorité |
| `debtorNamesToCouncil`, `debtorNamesToAll` | oui / non | communication des noms des débiteurs (loi 09-08) |
| `maxProxiesPerHolder` | 3 copropriétaires par mandataire | nombre de pouvoirs qu'un mandataire peut détenir ; qui peut être mandataire (un tiers ? le syndic ?) ; forme du pouvoir |

Aussi : mentions obligatoires de la convocation et du procès-verbal (signatures, président de séance), valeur du vote
électronique et de la visio, vote d'un lot en indivision, **pouvoirs** (limite, forme écrite, mandataire non
copropriétaire, révocation, pouvoir compté ou non dans le quorum en l'absence de vote), **règle de répartition entre
vendeur et acquéreur en cas de vente en cours d'année** (prorata des jours appliqué ici, § 2 — et date à retenir),
fonds de travaux non régularisé (y compris en cas de vente), conservation des documents. Démo : la copropriété « Résidence Les Jardins de
l'Hivernage (démo) » est fictive ; son AG a un quorum de 10 % pour la démonstration.
