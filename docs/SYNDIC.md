# Syndic de copropriété (V2-5)

Module de gestion des copropriétés dont l'organisation est le syndic (loi 18-00 modifiée par les lois 106-12 et 30-24).
L'application **implémente les mécanismes** (répartition, encaissements, relances, votes) ; elle **ne contient aucune règle
légale vérifiée** : chaque seuil, délai ou majorité est un **paramètre de la copropriété**, avec une valeur par défaut
marquée « à faire valider par un juriste » dans l'interface (Syndic → copropriété → Paramètres).

## 1. Modèle de données

Toutes les tables portent `organizationId` et sont isolées par la sécurité au niveau des lignes (`org_isolation`,
migrations `20261207090000_syndic`, `20261207090100_syndic_rules`, `20261207090200_syndic_cascades`). Des clés
étrangères composites `(coproprieteId, organizationId)` et le déclencheur `copro_links_check` empêchent qu'une ligne
pointe vers un lot, un copropriétaire, une clé ou une résolution d'une autre copropriété.

| Table | Rôle |
|---|---|
| `coproprietes` | la copropriété et ses paramètres (§ 4) |
| `copro_buildings`, `copro_lots` | bâtiments ; lots (numéro, type, étage, surface) |
| `copro_owners` | copropriétaires (avec ou sans compte), drapeau **conseil syndical** ; `userId` = compte `COOWNER` |
| `copro_ownerships` | qui possède quel lot, avec sa **quote-part** (points de base, total 10 000 par lot) |
| `copro_keys`, `copro_tantiemes` | clés de répartition (une clé « Charges générales » par copropriété, clés spéciales : ascenseur d'un bâtiment, piscine…) et tantièmes par lot |
| `copro_budgets`, `copro_budget_lines` | budget prévisionnel annuel par catégorie et par clé ; statut brouillon → voté → clôturé |
| `copro_calls`, `copro_call_items` | appels de fonds (provisions, exceptionnel, régularisation) et leurs lignes par lot et par copropriétaire |
| `copro_payments` | encaissements saisis à la main (virement, chèque, espèces) ; jamais supprimés, annulés avec motif |
| `copro_reminders` | relances envoyées (niveau, montant, échéance la plus ancienne) |
| `copro_invoices`, `copro_files` | factures fournisseurs (fichier scanné PDF / photo), photos des tickets, documents d'AG |
| `copro_tickets`, `copro_ticket_events` | tickets des parties communes et leur historique |
| `copro_assemblies`, `copro_resolutions`, `copro_votes` | assemblées, résolutions (clé, majorité, seuils), votes **immuables** (déclencheur `copro_votes_immutable`) |

**Comptabilité séparée** : aucune de ces tables n'est lue par les finances de l'organisation (journal
`financial_entries`, relevés propriétaires, tableau de bord). Les montants sont des centimes de dirham entiers. Inversement, les **services aux résidents** (V2-6 : maintenance privative, gaz, ménage, suivi à distance) sont facturés
par l'organisation au résident et comptabilisés dans son journal (`RESIDENT_SERVICE`) : ils n'écrivent jamais dans ces
tables (`docs/architecture.md`, V2-6).

**Rôle `COOWNER`** : un compte copropriétaire appartient à une organisation et peut être lié à plusieurs copropriétaires
(un par copropriété). Il est créé par une invitation depuis la copropriété (Syndic → Copropriétaires → « Donner accès »),
ou lié directement si un compte copropriétaire existe déjà avec la même adresse. Le rôle n'est jamais donné depuis
Utilisateurs. Double authentification facultative (`/copropriete/securite`). Limite : un compte n'a qu'un rôle ; un
propriétaire de la conciergerie qui est aussi copropriétaire utilise une autre adresse e-mail.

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

**Changement de propriétaire en cours d'année : non géré au prorata.** Les quotes-parts sont l'état actuel ; un appel
émis après le changement va au nouveau propriétaire. À la régularisation, l'ancien propriétaire retrouve ses provisions
en crédit et le nouveau porte la part réelle de l'année entière (cas testé). Un prorata à la date de mutation reste à
faire si le syndic le demande.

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
- **Pouvoirs (procurations) : non gérés** dans cette version.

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

Aussi : mentions obligatoires de la convocation et du procès-verbal (signatures, président de séance), valeur du vote
électronique et de la visio, vote d'un lot en indivision, pouvoirs, régularisation en cas de vente en cours d'année,
fonds de travaux non régularisé, conservation des documents. Démo : la copropriété « Résidence Les Jardins de
l'Hivernage (démo) » est fictive ; son AG a un quorum de 10 % pour la démonstration.
