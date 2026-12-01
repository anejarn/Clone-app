# Paiement en ligne (V2-1)

État au 01/12/2026 : **construit avec un prestataire SIMULÉ**. Aucun prestataire réel n'est choisi ni branché : la
passerelle CMI (banque de Sigma, cartes marocaines) et un lien de paiement international (voyageurs étrangers) seront
branchés après la signature du contrat bancaire. Aucune donnée de carte n'est jamais reçue ni conservée par
l'application.

## 1. Architecture

```
lib/payments/            pur (aucune base) — l'adaptateur et les règles d'argent
  types.ts               contrat PaymentProvider : createPayment, verifyCallback, acknowledge, refund, fetchStatus
  index.ts               choix par PAYMENTS_PROVIDER (disabled par défaut, simulated, cmi/international = stubs)
  disabled.ts            aucun paiement en ligne : le parcours V1 est inchangé
  simulated.ts           banque simulée : page /paiement/simulation (succès / refus / abandon), rappel signé HMAC
  cmi.ts, international.ts  STUBS documentés (rien ne fait semblant de marcher)
  amounts.ts             acompte, solde, échéance, reste dû, frais du prestataire, rappel du solde
  cancellation.ts        politiques flexible / modérée / stricte, remboursement par jours avant l'arrivée
  settings.ts            paramètres de l'organisation (valeurs par défaut « à valider »), formulaire
  reconcile.ts           rapprochement : écritures attendues, écarts
  receipt-pdf.ts         reçu PDF (pdf-lib, mêmes outils que les relevés)
lib/server/payments/     avec la base (RLS)
  checkout.ts            démarrer un paiement (réservation, solde, conciergerie, service résident)
  callback.ts            appliquer un rappel du prestataire (idempotent), créer la réservation payée
  refunds.ts             remboursements (associé, annulation par le voyageur, dates prises)
  notify.ts              reçu PDF et e-mails (langue du payeur), lien du solde
  views.ts               listes, détail, rapprochement, « Mes séjours », page de retour
  jobs.ts                tâche du worker toutes les 10 min (expirations, rattrapage, journal, rappels du solde)
```

Routes : `POST /api/payments/checkout` (voyageur connecté), `POST /api/payments/callback/<prestataire>` (serveur à
serveur), `POST /api/payments/simulated` (page simulée seulement), pages `/paiement/simulation`,
`/paiement/retour/<id>?k=…`, `/paiement/recu/<id>` (PDF), `/paiement/solde/<réservation>?s=…` (lien du solde),
`/admin/paiements` (liste, détail et remboursement, `rapprochement`, `parametres`),
`/api/admin/payments/<id>/receipt`. Actions : `payServiceAction` (guide), `payResidentAction` (espace copropriétaire).

Tables (migrations `20261210090000_online_payments`, `20261210090100_online_payments_rules`, RLS « org_isolation » sur
toutes) : `payment_settings`, `booking_payment_plans`, `payments`, `payment_refunds`, `payment_events` ;
`listings.paymentMode` / `cancellationPolicy` (règle par logement) ; `financial_entries.paymentId`.

### Parcours
- **Réservation directe** : la page de demande affiche l'acompte (ou le total), l'échéance du solde et la politique
  d'annulation. Si l'organisation exige le paiement pour confirmer (défaut), la réservation n'existe qu'après le
  succès : le paiement porte le séjour demandé et son prix (`draft`), et le rappel crée la réservation au prix payé.
  Sinon la réservation est confirmée tout de suite (comme en V1) et l'acompte demandé ensuite. Si les dates ont été
  prises pendant le paiement (autre réservation, import iCal), aucune réservation n'est créée, le paiement est
  remboursé intégralement et le voyageur prévenu (`DATES_TAKEN`). La contrainte `bookings_no_overlap` reste l'arbitre :
  jamais de double réservation.
- **Solde** : dû N jours avant l'arrivée ; bouton « Payer le solde » dans « Mes séjours » ; lien signé envoyé par
  e-mail à l'ouverture de la fenêtre de rappel et le jour de l'échéance.
- **Conciergerie** : bouton « Payer en ligne » dans le guide, pour une demande confirmée (prix définitif), non payée.
- **Services aux résidents** : bouton dans l'espace copropriétaire, devis accepté (ou prix du catalogue), non payé.
- **Retour** : la page de retour ne croit jamais l'adresse ; elle lit le statut posé par le rappel signé.

### Règles d'argent (tests : `tests/unit/payments.test.ts`)
- Montants en centimes de MAD, taux en points de base ; arrondi du lot 6 (au centime, moitié loin de zéro).
- Montant en ligne d'un séjour = `Booking.totalCents` (nuits + ménage − code promo). **La taxe de séjour n'est pas
  encaissée en ligne** (elle dépend des voyageurs, connue à l'enregistrement) — à valider.
- Acompte = total × % (au moins 1 centime) ; solde = total − acompte. Arrivée dans moins de N jours, ou acompte qui
  vaut le total : paiement total immédiat.
- Frais du prestataire = montant × taux + fixe par paiement, plafonnés au montant ; à la charge de l'organisation
  (`PAYMENT_FEE`, déduit du résultat Sigma) — **paramètres à reprendre du contrat bancaire**.
- Annulation par le voyageur : l'organisation garde total × (100 % − % remboursable du palier), jamais plus que ce qui
  a été payé ; le reste est remboursé, le paiement le plus récent d'abord ; ce qui est gardé devient le revenu brut du
  séjour annulé (répartition lot 6, note « Paiement en ligne : … »). Paliers par défaut (À VALIDER) : flexible 100 %
  jusqu'à la veille ; modérée 100 % jusqu'à J-5 puis 50 % jusqu'à la veille ; stricte 100 % jusqu'à J-14 puis 50 %
  jusqu'à J-7. Une réservation garde la politique et les paliers de son jour de réservation.
- Remboursement par un associé (2FA) : partiel ou total, jamais plus que le remboursable (montant − remboursé − en
  cours), avec une raison ; un remboursement total d'une demande de conciergerie / résident la remet « non payée ».
- Reçus numérotés en séquence par organisation (`payment_settings.nextReceiptNumber`, préfixe paramétrable).

### Sécurité
- Rappel : origine vérifiée (refus d'un navigateur d'un autre site), signature vérifiée (simulé : HMAC-SHA256, horodatage
  ≤ 5 min, secret par environnement), montant et devise comparés au paiement attendu (sinon `REJECTED` et
  `AMOUNT_MISMATCH`, rien n'est confirmé), événement enregistré une seule fois (`payment_events (provider, eventId)`) :
  un rappel rejoué ne poste rien deux fois. Écritures au journal par différence (idempotentes) sous verrou.
- Limitation de débit : 20 démarrages de paiement par voyageur / 10 min, 300 rappels par adresse / 10 min.
- Lien de retour : clé aléatoire de 256 bits (seule son empreinte est stockée) ; lien du solde : HMAC.
- Isolation : RLS sur les cinq tables ; le rappel trouve l'organisation du paiement par sa référence (contournement
  documenté, `docs/DEPLOIEMENT.md` § 11) puis tout s'exécute confiné à elle ; chaque route et action est testée
  (`tests/integration/payments.test.ts`).

### Rapprochement avec les finances (lot 6)
Écritures `PAYMENT` (`PAYMENT_RECEIVED` +, `PAYMENT_FEE` +) et `PAYMENT_REFUND` (`PAYMENT_REFUNDED` −), avec le paiement,
la réservation ou la demande, le logement, jamais un propriétaire (elles ne changent pas le net à reverser). Le worker
re-synchronise le journal ; la page Paiements → Rapprochement compare chaque paiement au journal, chaque réservation
payée en ligne à ce qui est dû (solde en retard, trop-perçu, annulée à rembourser) et liste les rappels rejetés.

## 2. Ce qui reste pour brancher CMI et le lien international
1. Choix du prestataire international (associés + banque) — **ne pas coder avant**.
2. Recevoir le kit d'intégration CMI de la banque (identifiant marchand `clientid`, clé de boutique, URL de la
   passerelle de test puis de production, liste des codes de retour, IP ou mode d'authentification des rappels).
3. Implémenter `lib/payments/cmi.ts` (formulaire POST signé, hash du rappel, réponse « ACTION=POSTAUTH »,
   remboursement par l'API ou procédure manuelle → statut PENDING confirmé par un associé) et une page de lancement
   qui soumet le formulaire ; idem `international.ts` (page hébergée, webhook signé, remboursement par API).
4. Variables à créer avec la banque (ex. `PAYMENTS_CMI_CLIENT_ID`, `PAYMENTS_CMI_STORE_KEY`,
   `PAYMENTS_CMI_GATEWAY_URL`) — jamais dans le dépôt.
5. Recette sur l'environnement de test de la banque (paiement, refus, 3-D Secure, remboursement, rappel rejoué).
6. Choisir le prestataire selon la carte (marocaine → CMI, étrangère → lien international) : non fait en V2-1.

## 3. Ce que la banque / CMI demandera (à préparer)
Statuts et RC de la SARL, ICE, IF, RIB du compte qui reçoit les fonds, CIN du gérant, site en ligne avec : mentions
légales, CGV, politique d'annulation et de remboursement, politique de confidentialité, prix en MAD, coordonnées ;
description de l'activité (location courte durée, conciergerie, syndic), volumes estimés ; logos CMI / Visa /
Mastercard sur la page de paiement ; conformité PCI DSS (questionnaire SAQ A : page hébergée, aucune carte chez Sigma).

## 4. Points à valider
- **Office des changes** : encaissement de voyageurs non résidents (en MAD par CMI ; en devises par le lien
  international ? rapatriement, compte en devises, déclaration) ; remboursement à l'étranger.
- **Loi 09-08 / CNDP** : le prestataire reçoit nom, e-mail, montant (et la carte, chez lui) — transfert hors du Maroc
  pour le lien international : autorisation CNDP ou exception (exécution du contrat) à documenter dans `docs/CNDP.md` ;
  mise à jour de la déclaration (finalité « encaissement »), information des voyageurs, durée de conservation des
  paiements (comptable : 10 ans).
- **Loi 31-08** (protection du consommateur) : information préalable sur la politique d'annulation et le droit de
  rétractation des services.
- Comptable : taxe de séjour hors paiement en ligne, frais du prestataire à la charge de Sigma (ou refacturés ?),
  traitement des montants gardés après annulation, TVA sur la marge de conciergerie, reçu vs facture.
- Paramètres par défaut : acompte 30 %, solde à J-14, paliers d'annulation, rappel à J-3, expiration 30 min.
