# Sigma — Tâches pour Claude Code

À placer à la racine du dépôt `anejarn/clone-app`, à côté de `CLAUDE.md`.
Partir de la branche `claude/replica-recon-y2v1vg` et travailler sur une nouvelle branche `sigma/v1`.

## Règles de travail

- Un lot à la fois, dans l'ordre. Ne pas commencer un lot tant que le précédent n'est pas vert.
- Un lot est « vert » quand ces commandes passent : `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm test:integration`, `pnpm build`, puis `pnpm test:e2e`.
- Après chaque lot : commit, push sur `sigma/v1`, puis cocher les cases de ce fichier.
- Me demander avant tout choix irréversible : hébergeur (et pays où sont stockées les données), fournisseur de paiement, fournisseur WhatsApp, fournisseur d'IA, service de réception des e-mails, marque de serrures, suppression de données.
- Montants en centimes de dirham (MAD). Fuseau horaire `Africa/Casablanca`. Dates affichées en JJ/MM/AAAA.
- Tests obligatoires pour tout calcul d'argent : commissions, relevés, taxe de séjour.

## Plan de livraison (revue d'architecture du 17/10/2026)

Les 14 lots de la V1 ne tiennent pas d'ici janvier 2027 avec un seul développeur. La V1 est donc livrée en trois étapes, sans rien retirer :

| Étape | Date visée | Lots | Objectif |
| --- | --- | --- | --- |
| V1.0 « Démarrage » | Janvier 2027 | 0, 1, 2, 3 (tâches de ménage simples), 4 (guide d'accueil simple), 5, 7 (iCal + lecture des e-mails Airbnb et Booking.com) | Louer les premiers logements sans double réservation et en règle |
| V1.1 « Gestion complète » | Mars 2027 | 6, 7 (autres plateformes), 8, 9 (enregistrement en ligne) | Rendre des comptes aux propriétaires d'Othman |
| V1.2 « Niveau mondial » | Juin 2027 | 9 (assistant IA), 10, 11, 12, 13 | Être au niveau des meilleurs logiciels |
| Pilote V3 | Octobre 2027 | V3-1 à V3-3 | 5 conciergeries pilotes, après 6 mois d'usage interne |

---

## Lot 0 — Identité Sigma

> État au 17/10/2026 : lot 0 terminé (commit 985efad) : nom, logo, bleu Majorelle, MAD, quartiers de Marrakech, frais de service à 0, bases `sigma`/`sigma_test`, e-mails `@*.sigma.test`. Tous les tests passent.

Objectif : plus aucune trace visible de « Nidou » ou d'Airbnb.

- [x] Renommer Nidou en Sigma partout :
  - `components/layout/Logo.tsx` (nouveau logo, pas celui d'Airbnb), `app/layout.tsx` (titre et description), `components/home/HomePage.tsx`, `lib/server/auth.ts` (`appName`) ;
  - clés `nidou_consent` (`components/layout/CookieConsent.tsx`, `tests/e2e/fixtures.ts`) et `nidou:wishlist` (`lib/wishlist.ts`, `tests/unit/wishlist-store.test.ts`) ;
  - bases `nidou`/`nidou_test` (`docker-compose.yml`, `prisma/docker-init.sql`, `.env.example`, `.github/workflows/ci.yml`, `playwright.config.ts`, `tests/integration/global-setup.ts`) ;
  - e-mails `@demo.nidou.fr` et `@test.nidou.fr` dans `prisma/seed.ts`, `prisma/fixtures.ts` et les tests ;
  - `package.json` (`name`).
- [x] Couleurs : remplacer le rose Airbnb (`#ff385c`, `#da1249` et le dégradé dans `app/globals.css`) par une couleur Sigma, par exemple le bleu Majorelle (`#3550a8`, foncé `#233c8c`). Mettre à jour `tests/e2e/design.spec.ts` (couleur du bouton de recherche).
- [x] Textes : réécrire `components/layout/Footer.tsx` (colonnes Assistance / Propriétaires / Sigma, « © Sigma SARL, Marrakech », « MAD », « Français (MA) »). Dans `components/layout/UserMenu.tsx`, « Devenir hôte » devient « Confier mon bien ».
- [x] Monnaie : `lib/format.ts`, `formatEuros` devient `formatPrice` en MAD (« 1 392 MAD ») ; mettre à jour `app/trips/page.tsx`, `lib/server/cards.ts`, `tests/unit/format.test.ts`.
- [x] Frais de service voyageur : `SERVICE_FEE_RATE` passe à 0 dans `lib/pricing.ts` (Sigma n'est pas une place de marché) ; adapter `tests/unit/rules.test.ts`.
- [x] Données de démo (`prisma/fixtures.ts`) : remplacer les villes françaises par les quartiers de Marrakech (Hivernage, Guéliz, Médina, Palmeraie, Agdal, Targa, Route de l'Ourika, Agafay, Semlalia, Ménara), fuseau `Africa/Casablanca`, prix en MAD, prénoms locaux, activités locales (Ourika, Agafay, cuisine marocaine, médina, montgolfière, hammam). Garder au moins 10 lieux (le test de design compte 10 tuiles).
- [x] Contenus (`lib/content.ts`) : services de conciergerie (voitures, transferts aéroport, excursions, chef, hammam, ménage, courses, photographe) et liens d'inspiration vers les quartiers.
- [x] Sections de l'accueil (`lib/server/catalog.ts`, fonction `homeSections`) : « Quartiers de Marrakech », « Services de conciergerie Sigma », « Logements populaires · Hivernage », « Villas avec piscine · Palmeraie », « Activités populaires · Marrakech », etc.
- [x] Mettre à jour tous les tests qui citent Paris, Lyon, Annecy, Chamonix, Nice… (`tests/integration/*`, `tests/e2e/*`, `tests/unit/search-draft.tz.test.tsx`, `tests/unit/safe-redirect.test.ts`). Réécrire `tests/integration/timezones.test.ts` avec Marrakech, en choisissant une date hors Ramadan (le Maroc passe alors en UTC+0).
- [x] Mettre à jour le README (nom, bases de données, état des lots).

## Lot 1 — Modèle de données Sigma

> État au 17/10/2026 : lot 1 terminé (migrations `20261017120000_organizations_and_roles`, `20261018090000_listing_owners`, `20261019090000_booking_sources`, `20261019100000_reviews_wishlists_organizations`). `externalRef` est unique par (organisation, source) et non globalement : deux gestionnaires (V3) peuvent importer le même flux, et un index global laisserait une organisation découvrir les réservations d'une autre. Montants d'une réservation : tous connus ou tous à NULL (blocage propriétaire toujours, réservation de plateforme tant que le montant n'est pas connu, l'iCal n'en donnant pas). Avis, listes de favoris et leurs éléments portent aussi `organizationId`, garanti par des clés étrangères composites.

- [x] Rôles : enum `Role` (ADMIN = associé, AGENT = agent terrain, OWNER = propriétaire, GUEST = voyageur) et champ `role` sur `User` (par défaut GUEST, jamais choisi à l'inscription) ; champ `phone`. Supprimer `isProfessional` et l'étiquette « Particulier / Professionnel » des cartes (`lib/server/cards.ts`, `components/listing/ListingCard.tsx`).
- [x] Logements : `hostId` devient `ownerId` (propriétaire). Ajouter `managementType` (MANAGED = mandat de gestion, SUBLEASE = sous-location), `commissionBps` (2000 = 20 %), `address`, `licenseNumber` et `licenseExpiresAt` (autorisation loi 80-14), `minNights`. Ajouter `RIAD` aux types de logement. Ne plus exposer le propriétaire dans l'API publique du logement.
- [x] Réservations : `source` (DIRECT, AIRBNB, BOOKING, AGODA, TRIPCOM, EXPEDIA, OWNER pour un blocage propriétaire), `externalRef` (code de la plateforme, unique par source), `guestId` optionnel, plus `guestName`, `guestEmail`, `guestPhone` pour les voyageurs sans compte.
- [x] Migration SQL qui s'applique sur une base existante, avec les contraintes : commission entre 0 et 10000, un blocage propriétaire sans montant ni voyageur, une réservation de plateforme toujours avec `externalRef`. La règle « pas de chevauchement » (`bookings_no_overlap`) doit aussi bloquer les blocages propriétaires.
- [x] Faire respecter `minNights` dans `quoteStay` (`lib/server/bookings.ts`).
- [x] Seed : 3 associés (ADMIN), 2 agents, 6 à 8 propriétaires, quelques sous-locations, des réservations Airbnb, Booking, Agoda et Trip.com sans compte voyageur, et quelques blocages propriétaires.
- [x] Tests : rôles par défaut, contraintes de la base, blocages, unicité de `externalRef`.
- [x] **Multi-organisation (prépare la V3)** : table `Organization` et `organizationId` sur les utilisateurs, biens, réservations et toutes les tables métier créées ensuite. Chaque requête filtre par organisation, avec des tests qui prouvent qu'une organisation ne voit jamais les données d'une autre. Les rôles (ADMIN, AGENT, OWNER) s'appliquent à l'intérieur d'une organisation. Sigma est la première organisation.

## Lot 2 — Back-office (équipe Sigma)

- [x] Espace `/admin`, accessible aux seuls ADMIN (et en partie aux AGENT), avec contrôle d'accès côté serveur sur chaque route et chaque action, et des tests d'accès refusé.
- [x] Double authentification pour ADMIN et AGENT (plugin `twoFactor` de Better Auth).
- [x] Gestion des biens : liste, fiche, création et modification (photos, équipements, adresse, autorisation 80-14 avec alerte 60 jours avant expiration, commission, type de gestion).
- [x] Gestion des utilisateurs : inviter un propriétaire ou un agent, changer un rôle.
- [x] Calendrier unifié de tous les biens (réservations par couleur de source, blocages propriétaires).
- [x] Saisie manuelle d'une réservation (téléphone, WhatsApp) et d'un blocage propriétaire.
- [x] Prix : prix par saison et par événement, durée minimale (`minNights`).

Lot 2 terminé (octobre 2026) : moteur de prix `lib/pricing/engine.ts` utilisé par le devis, la réservation, la recherche et la saisie manuelle ; règles de prix dans `/admin/prix` avec calendrier des prix par bien.

## Lot 3 — Opérations terrain (sur téléphone)

- [x] Tâches créées automatiquement à chaque réservation : ménage après départ, préparation du linge, accueil à l'arrivée.
- [x] Affectation à un agent, statut (à faire, en cours, fait), check-list avec photos obligatoires.
- [x] Signalement de panne avec photo, priorité et suivi jusqu'à la résolution.
- [x] Vue « Ma journée » pour l'agent, installable sur téléphone (PWA), qui fonctionne hors connexion et se synchronise au retour du réseau.
- [x] Tâches libres à prendre, superviseur par lot de logements, coordonnées de l'agent et avancement (début, fin) sur chaque tâche. *Décembre 2026.*
- [x] Pointage GPS : position de l'agent relevée au début et à la fin de chaque tâche (distance au logement, « sur place » ou non, lien carte) ; jamais de suivi continu ; ne bloque pas la tâche. *Décembre 2026. À déclarer à la CNDP et à annoncer aux agents ; en mode hors ligne, la position n'est pas encore relevée.*
- [x] Rondes de sécurité d'une résidence (syndic) : points de passage avec QR code, passage enregistré par l'agent (heure, position, remarque), journal pour l'associé. *Décembre 2026. Pas encore : horaires de ronde attendus et alerte en cas de ronde manquée.*
- [ ] Application dans Google Play et l'App Store (emballage du site ; comptes développeur, domaine et hébergement à décider — `docs/APPLICATION_MOBILE.md`). *Déjà installable comme application depuis le navigateur (PWA).*

## Lot 4 — Guide d'accueil et conciergerie

> État au 19/10/2026 : lot 4 terminé. Lot 4b (migrations `20261031090000_conciergerie`, `20261031090100_conciergerie_status_check`, `20261031090200_services_title_check`) : partenaires et catalogue par organisation (`/admin/conciergerie`, gestion réservée aux associés, les agents voient le catalogue avec les seuls prix de vente), demandes depuis le guide avec prix figé au moment de la demande, délai de prévenance et dates du séjour vérifiés (heure de Marrakech), envoi au partenaire par lien wa.me / mailto prérempli (aucun fournisseur WhatsApp / e-mail choisi : `lib/notifications` ne livre rien en attendant), statut, prix final avant confirmation, paiement sur place enregistré (espèces comprises), compteur et marge du mois au tableau de bord. Paiement en ligne : V2 (CMI).

- [x] Page web unique par réservation, avec un lien secret : accès, Wi-Fi, règles de la maison, recommandations, contact. Les codes d'accès ne sont visibles qu'entre l'arrivée et le départ.
- [x] Catalogue de services : voitures, activités, transferts, chef, hammam, ménage, courses (prix de vente, prix partenaire, marge).
- [x] Demande de service depuis le guide, transmise au partenaire par WhatsApp ou e-mail, avec un statut et la marge enregistrée.
- [x] Multilingue côté voyageur : français, espagnol, anglais (prévoir l'ajout des autres langues). — **Sept langues depuis décembre 2026** : français, espagnol, anglais, italien, néerlandais, allemand, arabe (droite à gauche), pour le guide, l'enregistrement en ligne et les messages (`docs/I18N_VOYAGEURS.md`).

## Lot 5 — Déclaration des voyageurs et taxe de séjour

- [x] Saisie des pièces d'identité au check-in (stockage chiffré, accès réservé, suppression automatique après le délai légal).
- [x] Export pour la télé-déclaration DGSN.
- [x] Calcul de la taxe de séjour par nuit et par voyageur, avec le taux paramétrable, et ses tests.

## Lot 6 — Finances et portail propriétaire

- [x] À chaque réservation, enregistrer la répartition : revenu, commission Sigma, part propriétaire, frais de plateforme, ménage. Pour une sous-location, tout le revenu revient à Sigma (le loyer au propriétaire est une dépense). (lot 6a : Finances, journal en ajout seul, clôture mensuelle, mois à cheval par nuits, taux de change saisi ; règles à confirmer avec le comptable, voir README « Finances »)
- [x] Dépenses refacturées au propriétaire (réparations, achats) avec justificatif.
- [x] Relevé mensuel PDF par propriétaire. (lot 6b : généré à la clôture, figé et versionné, mêmes chiffres que la vue mensuelle, aperçu « Provisoire » pour un mois ouvert, virements enregistrés au journal ; en-tête de l'organisation à remplir dans Finances → Paramètres)
- [x] Export comptable (CSV) et journal de toutes les opérations financières (qui, quand, quoi).
- [x] Portail propriétaire en lecture seule : ses biens, ses réservations, ses revenus, ses relevés, ses documents. Un propriétaire ne voit jamais les données d'un autre (tests à l'appui). (lot 6b : `/proprietaire` en français, arabe et anglais ; double authentification proposée, facultative ; « Bloquer des dates » depuis le portail : V2)
- [x] Tests sur tous les calculs : arrondis, sommes toujours égales au total, mois à cheval.

## Lot 7 — Synchronisation avec les plateformes (sans channel manager payant)

L'application Sigma est le calendrier central de chaque bien. Chaque plateforme importe le calendrier Sigma, et Sigma importe le calendrier de chaque plateforme. Une réservation prise sur Airbnb bloque donc les dates dans Sigma, puis sur Booking, Agoda, etc.

- [x] Couche d'adaptation `lib/channels/` avec une interface commune, pour pouvoir brancher plus tard une API officielle sans tout réécrire.
- [x] **Export** : un lien `.ics` secret par bien et par plateforme, qui contient toutes les dates occupées (réservations de toutes les sources et blocages propriétaires). Lien révocable et régénérable. On exclut de l'export de chaque plateforme ses propres réservations, pour éviter les boucles.
- [x] **Import** : pour chaque bien, enregistrer le lien iCal de chaque plateforme (Airbnb, Booking.com, Agoda, Trip.com, Vrbo…). Lecture automatique toutes les 10 minutes, plus un bouton « Synchroniser maintenant ».
- [x] Chaque événement importé crée ou met à jour une réservation (source = plateforme, `externalRef` = identifiant iCal). Un événement qui disparaît du fichier annule la réservation correspondante.
- [x] **Protection contre les doubles réservations** (alertes par `lib/notifications` : aucun fournisseur WhatsApp / e-mail choisi, le bandeau rouge et le tableau de bord font foi en attendant) :
  - détection immédiate des conflits (deux réservations sur les mêmes nuits), avec une alerte WhatsApp et e-mail à l'équipe et un bandeau rouge dans le back-office ;
  - délai de préparation et préavis minimum réglables par bien (par exemple pas de réservation le jour même), à reporter aussi dans les paramètres de chaque plateforme ;
  - alerte si un lien iCal ne répond plus ou n'a pas été lu depuis plus d'une heure (une synchronisation cassée ne prévient pas d'elle-même).
- [x] **Lecture des e-mails de réservation** (pour compenser les limites d'iCal) — **fournisseur de réception à choisir** (choix des associés, question du transfert loi 09-08) : l'adresse webhook par organisation est prête, et « Déposer un e-mail » (.eml ou collé) sert en attendant ; lecture FR/EN/ES d'Airbnb, Booking.com, Agoda, Trip.com, file « E-mails à traiter », messages chiffrés et effacés après 30 jours (lot 7b) : une adresse de réception propre à chaque organisation, vers laquelle sont transférés les e-mails de confirmation, de modification et d'annulation d'Airbnb, Booking.com, Agoda et Trip.com. L'application en extrait le code de réservation, le nom du voyageur, les dates, le nombre de voyageurs et le montant, bloque les dates **immédiatement** (sans attendre la lecture iCal) et complète la réservation. Les e-mails non reconnus vont dans une file à traiter à la main. Tests avec de vrais exemples d'e-mails anonymisés.
- [x] Journal de chaque synchronisation (heure, nombre d'événements, erreurs).
- [x] Les prix ne passent pas par iCal : afficher dans le back-office un rappel des prix à reporter sur chaque plateforme quand un prix change dans Sigma. (Synchronisation → Prix à reporter, un rappel par plateforme connectée, bouton « Fait », compteur au tableau de bord)
- [x] Guide pas à pas dans l'application pour connecter un bien à chaque plateforme (où trouver le lien d'import et d'export). (Biens → un bien → Plateformes ; formulations génériques « à vérifier sur l'interface actuelle de la plateforme », liste de vérification)
- [x] Tests : import, mise à jour, annulation, conflit, flux indisponible, fichier invalide, fuseau horaire.
- [ ] Plus tard (pas en V1) : demander l'accès aux API officielles d'Airbnb et de Booking.com, pour synchroniser en temps réel et transmettre les prix. Ces accès demandent une revue de sécurité et l'accord de chaque plateforme.

## Lot 8 — Messagerie et tableau de bord

- [x] Boîte de réception unique : WhatsApp, e-mail, et les messages des plateformes qui arrivent par e-mail de notification. Les messages Airbnb et Booking.com en direct ne seront possibles qu'avec leurs API officielles (V3-8) : prévoir l'emplacement dans la couche `lib/channels/`. — **Messagerie** (associés) : conversations par séjour, messages chiffrés, notes internes, traduction saisie à la main, « À envoyer » avec wa.me / mailto / copier ; adaptateurs `lib/channels/messaging/` (Airbnb, Booking.com, Agoda, Trip.com : « API officielle requise (V3-8) »). **Fournisseurs à choisir** (choix des associés, transfert loi 09-08) : WhatsApp Business (webhook prêt, désactivé), envoi d'e-mails, service de traduction.
- [x] Messages automatiques avant, pendant et après le séjour, dans la langue du voyageur. — Modèles fr/es/en par organisation (confirmation, J-3, J-1, matin de l'arrivée, milieu de séjour, départ, J+1 avis), réglage par bien, planifiés à chaque réservation et envoyés par le traitement en arrière-plan toutes les 10 minutes ; sans fournisseur, ils attendent dans « À envoyer ».
- [x] Tableau de bord Sigma : occupation, revenu par nuit disponible, chiffre d'affaires par source, avis, alertes (autorisation 80-14 qui expire, panne ouverte, ménage en retard). — **Tableau de bord** `/admin` (indicateurs pour les associés seulement) : taux d'occupation, prix moyen par nuit (ADR), revenu par nuit disponible (RevPAR), revenu d'hébergement, chiffre d'affaires par source et par bien, avis ; période (ce mois-ci, le mois dernier, 30 derniers jours, depuis le 1er janvier, dates choisies) et filtre par bien ; nuits comptées une à une dans la période, nuits bloquées par le propriétaire retirées des nuits disponibles ; alertes : autorisations 80-14, pannes, ménages en retard avant une arrivée, synchronisation, messages « À envoyer ». Calculs dans `lib/dashboard/`.

## Lot 9 — Expérience voyageur de niveau mondial

Référence : les meilleurs outils d'enregistrement en ligne et de messagerie (Chekin, Duve, Enso Connect, l'assistant IA de Guesty et Hospitable).

- [x] **Enregistrement en ligne avant l'arrivée** : lien envoyé 3 jours avant, le voyageur remplit ses informations, photographie sa pièce d'identité, signe le règlement intérieur, indique son heure d'arrivée. Les données alimentent directement la déclaration DGSN (lot 5) et la taxe de séjour. — (lot 9a) page `/guide/<lien>/enregistrement` du lien de guide (pas de compte), fr/es/en, lien `{lien_enregistrement}` dans le message J-3 ; fiches du lot 5 (mêmes champs, validation et chiffrement, mineurs rattachés à un adulte), photo de chaque pièce (appareil photo du téléphone, images seulement, 5 Mo, chiffrée), heure d'arrivée, règlement intérieur signé (case + nom tapé ; texte signé et son empreinte SHA-256 gardés, nom, empreinte de l'IP et navigateur chiffrés) ; ouvert jusqu'au jour d'arrivée, modifiable jusqu'à la validation ; l'équipe voit « Reçu — à vérifier » (Déclarations, réservation, tâche d'accueil avec l'heure d'arrivée), corrige et **valide** : avant, ni déclaration, ni export, ni clôture de la taxe ; limites d'envoi, journal sans données personnelles, purge avec les fiches. **Notice loi 09-08 / RGPD et valeur de la signature à valider par l'avocat.**
- [ ] **Assistant voyageurs par IA sur WhatsApp**, dans la langue du voyageur : répond aux questions à partir du guide d'accueil et de la fiche du logement, propose les services (voitures, excursions, transferts), crée une tâche pour l'équipe en cas de problème, et passe la main à un humain dès qu'il n'est pas sûr ou que le voyageur le demande. Toutes les réponses sont journalisées ; un mode « brouillon à valider » existe pour démarrer. — **Non construit : WhatsApp reporté par les associés.** Le fournisseur d'IA est choisi (DeepSeek, couche `lib/ai/` prête, lot 13) ; l'assistant attend le fournisseur WhatsApp Business.
- [x] **Ventes au bon moment** : propositions automatiques selon le moment du séjour (transfert à la réservation, excursions à l'arrivée, arrivée anticipée ou départ tardif selon le planning de ménage). — (lot 9b) Conciergerie → « Ventes au bon moment » : par moment des messages automatiques (réservation, J-3, J-1, arrivée, milieu de séjour, départ) on/off et services du catalogue proposés, temps de préparation entre deux séjours (180 min, à confirmer), biens exclus ; les propositions s'ajoutent au message automatique du moment (prix de vente, lien vers le guide avec le service présélectionné) et s'affichent dans le guide tant que le moment dure ; arrivée anticipée / départ tardif = services du catalogue (décalage en minutes, prix), proposés, affichés et acceptés seulement si le planning de ménage le permet (départ et arrivée voisins, tâches de préparation, demandes des voisins), décalage des tâches et des codes du guide à la confirmation ; conversion (propositions envoyées → demandes, chiffre d'affaires et marge en centimes) sur la page et au tableau de bord.
- [x] **Demande d'avis** automatique après le départ. — (lot 9b) demande J+1 (lot 8) avec `{lien_avis}`, avis du voyageur depuis le guide après le départ (note + commentaire, fr/es/en, un par séjour, interne), avis des plateformes saisis à la main, réponse de l'équipe rédigée à partir de modèles (fr/es/en), répartition par source et avis sans réponse au tableau de bord.
- [x] Brouillon de réponse aux avis proposé par l'IA, validé par l'équipe. — (lot 13) Avis → Répondre → « Brouillon par IA » : brouillon dans la langue de l'avis (note, texte masqué, nom du logement ; ni contact ni identité), placé dans le champ de réponse, que l'associé relit, modifie et enregistre ; désactivé sans clé du fournisseur ou si la fonction est coupée.
- [x] Liste interne des voyageurs à problème, partagée seulement au sein de l'organisation, conforme à la loi 09-08. — (lot 9c) « Voyageurs signalés » (associés seulement) : inscription depuis une réservation (motif, date, note factuelle chiffrée, auteur), reconnaissance sur les nouvelles réservations par empreintes salées de l'e-mail et du téléphone (avertissement sur la réservation et au tableau de bord), jamais visible des voyageurs, propriétaires, agents ni des autres organisations ; conservation 730 jours par défaut (purge quotidienne), droit à l'effacement, journal sans données personnelles. **Notice loi 09-08 et durée de conservation provisoires, à valider par l'avocat (déclaration CNDP).**

## Lot 10 — Logement connecté

Référence : les intégrations de serrures connectées et de capteurs de bruit des grands logiciels (par exemple Minut sur Hostaway).

- [ ] **Serrures connectées** : couche d'adaptation pour plusieurs marques disponibles au Maroc (par exemple TTLock, Nuki, Igloohome — **me demander** avant de choisir la première). Un code unique par séjour, actif de l'heure d'arrivée à l'heure de départ, envoyé seulement après l'enregistrement en ligne ; codes séparés pour le ménage et la maintenance.
- [ ] **Capteurs de bruit et d'occupation** (sans enregistrement audio) : seuils réglables par logement, message automatique au voyageur en cas de bruit excessif, alerte à l'équipe si ça continue. Le voyageur en est informé dans l'annonce et le règlement intérieur.
- [ ] Alertes de batterie faible et d'appareil hors ligne.

## Lot 11 — Qualité et confiance des propriétaires

Référence : Breezeway pour les inspections, les portails propriétaires de Guesty et Hospitable, et la transparence de YourHostHelper.

- [x] **Inspections avec photos de référence** : pour chaque pièce, la photo « comme il faut » ; l'agent compare et prend la sienne. Contrôle aléatoire par un associé. *Espace équipe → Inspections (agents et associés) ; pièces et photos de référence dans Qualité → fiche du logement ; « Tirer au sort un contrôle » parmi les logements nettoyés ces 7 derniers jours.*
- [x] **Stocks et consommables** par logement (linge, produits d'accueil) avec alerte de réapprovisionnement. *Espace équipe → Stocks : au minimum, alerte dans Qualité et tâche « Réapprovisionner » créée une fois dans Opérations.*
- [x] **Maintenance préventive** : calendrier par équipement (climatisation, chauffe-eau, piscine) avec rappels. *Plans par logement (fréquence, rappel N jours avant) ; tâche créée par le travail de nuit `preventive-maintenance` et rappel aux associés (e-mail quand un fournisseur sera choisi).*
- [x] **Score qualité par logement** : avis, problèmes signalés, délais de ménage ; alerte quand il baisse. *Formule `lib/quality/score.ts` (avis 40 %, pannes 25 %, ménages à l'heure 20 %, inspections 15 %, sur 90 jours), calcul chaque nuit ; seuil d'alerte (70) et baisse (10 points) provisoires, réglables dans Qualité → Paramètres.*
- [x] **Certificat de conformité par logement**, visible par le propriétaire : autorisation 80-14, déclarations voyageurs à jour, taxes reversées, assurance. *PDF établi à la demande (`/api/compliance-certificates/<id>`) ; « taxes reversées » = taxe de séjour clôturée pour les séjours des mois passés ; assurance = attestation du coffre-fort avec date de validité. Libellé et valeur du certificat à valider avec l'avocat.*
- [x] **Coffre-fort de documents** par propriétaire : mandat, autorisation, assurance, relevés. *Espace propriétaire → Documents : par type, date de validité, relevés, certificats ; le propriétaire peut déposer son assurance ou son autorisation.*
- [x] Validation par le propriétaire des dépenses au-dessus d'un montant qu'il fixe. *Seuil dans Espace propriétaire → Mandat ; « Valider » une dépense refacturée au-dessus du seuil la met en attente ; acceptée = validée et passée au journal, refusée = reste un brouillon.*
- [x] Option « annonces et encaissements au nom du propriétaire » (le propriétaire garde son compte et ses avis s'il part). *Case du mandat ; le relevé déduit ce que le propriétaire a encaissé (le solde devient la commission et le ménage de Sigma, à facturer). Le journal financier n'est pas modifié : écritures et facturation à valider avec le comptable.*
- [x] Résiliation du mandat de gestion par le propriétaire sans frais, depuis son portail ; s'il a choisi l'option « annonce à son nom », il garde son annonce et ses avis. *Mot de confirmation, préavis paramétrable (30 jours provisoire, à valider avec l'avocat), associés prévenus, journalisé ; à la date de fin le logement repasse en brouillon.*
- [x] Deux types de mandat paramétrables : gestion complète (commission par défaut 20 %) et gestion à distance où le propriétaire organise le ménage (commission par défaut 15 %). *Commissions par défaut = paramètres de l'organisation ; gestion à distance : frais de ménage au propriétaire ; tests unitaires `tests/unit/quality-mandate.test.ts`.*
- [x] **Offre propriétaires fondateurs** : commission de lancement sur un mandat (ex. 15 % pendant 3 mois, puis 20 %). *Taux et dernier jour saisis par mandat (fiche qualité, fr/ar/en), jamais codés en dur ; appliqués nuit par nuit jusqu'à la date incluse (ou selon la date de départ si les revenus sont rattachés au mois du départ) ; sous-location : sans objet ; affichés au propriétaire (Mandat, relevé, PDF) ; les mois clôturés et relevés émis ne changent pas. Pas de valeur par défaut au niveau de l'organisation (non fait, volontairement : l'offre se décide mandat par mandat). Tests `tests/unit/finance-intro-commission.test.ts`, `tests/integration/intro-commission.test.ts`. Règle à confirmer avec le comptable.*
- [x] Seuil par défaut de l'organisation pour la validation des dépenses par le propriétaire (Qualité → Paramètres ; 500 MAD dans la démo), utilisé quand le propriétaire n'a pas fixé le sien ; le sien l'emporte.
- [x] Démo alignée sur la grille tarifaire 2026 (frais de ménage 260 / 310 / 450, forfait ménage 220 / 260 / 380, catalogue conciergerie) — données de démonstration uniquement (`prisma/fixtures.ts`).
- [x] Relevés de gestion utilisables pour les transferts des propriétaires non résidents (Office des changes), au format validé avec la banque. *Section « Transfert des revenus » (résidence, titulaire, banque, fin du compte, BIC, nature des fonds, solde transférable) et ligne de certification : **format à valider avec la banque** (provisoire).*

## Lot 12 — Gestion des revenus

Référence : PriceLabs et les outils de prix dynamique intégrés des grands logiciels.

- [x] Prix de base, prix plancher fixé avec le propriétaire, prix plafond. *Revenus → fiche du logement ; toute suggestion et tout prix automatique restent entre plancher et plafond.*
- [x] Calendrier des événements de Marrakech et du Maroc (vacances françaises, espagnoles et belges, Ramadan et Aïd, festivals, matchs de la CAN et de la Coupe du monde 2030) avec ajustements. *Liste provisoire 2027 (dates à vérifier, Ramadan et Aïds approximatifs, emplacements CAN / Coupe du monde 2030), modifiable par les associés, ajustement en % ou en MAD par nuit.*
- [x] Ajustements selon le taux de remplissage, le délai avant l'arrivée et les nuits isolées entre deux réservations. *Paramètres de l'agence ; nuits isolées : remise et séjour minimum réduit.*
- [x] Au départ : suggestions de prix à valider ; puis mode automatique par logement. *Accepter / refuser une à une ou en masse, raisons affichées ; automatique chaque matin avec variation maximale par jour, historique et annulation ; les prix changés vont dans « Prix à reporter ».*
- [x] Rapport mensuel par logement : revenu par nuit disponible comparé aux mois précédents. *Et au même mois de l'an dernier, avec prix moyen, remplissage et suggestions acceptées.*

## Lot 13 — Intelligence artificielle dans tout l'outil

- [x] Rédaction et traduction des annonces (français, anglais, espagnol, arabe, puis chinois, coréen, japonais). — Biens → un logement → « Textes (IA) » : traduire la fiche française ou rédiger un nouveau texte, une langue par demande, brouillons à relire (`ai_listing_drafts`), modifiables, acceptés (en français : la fiche change) ou rejetés ; un marqueur de masquage restant bloque l'acceptation. Envoyé : faits publics de la fiche, jamais l'adresse, le propriétaire ni les codes.
- [x] Résumé quotidien pour les associés : arrivées, départs, problèmes, alertes, chiffres du jour. — tâche du worker `ai-daily-summary` (6 h 50) à partir de chiffres agrégés (logements, nombre de voyageurs, source ; aucune identité), en haut du tableau de bord des associés (« Écrire le résumé maintenant »), par e-mail en option (`lib/notifications`).
- [x] Transformation automatique d'un message voyageur en tâche (« la climatisation ne marche pas » → ticket de panne). — Messagerie : « Proposer une panne (IA) » sous un message du voyageur → formulaire prérempli (logement, titre, catégorie, priorité, description), « Créer la panne » en un clic, jamais automatique (audit `ai.ticket_from_message`). Aussi : « Traduire par IA » dans la messagerie (option à côté de la traduction saisie, lot 8).
- [x] Règle commune : l'IA propose, un humain valide pour tout ce qui engage de l'argent ou la réputation ; tout est journalisé ; aucune donnée d'identité envoyée à l'IA sans nécessité. Le fournisseur d'IA est un transfert de données hors du Maroc : voir « Avant la mise en ligne ». — Couche `lib/ai/` indépendante du fournisseur (DeepSeek par l'API HTTPS compatible OpenAI, désactivé, simulation pour les tests) ; **désactivé tant que `DEEPSEEK_API_KEY` manque** (« IA non configurée ») et, par organisation, tant qu'un associé n'a pas accepté la notice de transfert et activé chaque fonction (Paramètres → IA) ; masquage avant envoi (`lib/ai/redact.ts` : noms, téléphones, e-mails, adresses exactes, codes, Wi-Fi, pièces d'identité, liens, longs numéros), journal `ai_usage` sans aucun texte. **Autorisation CNDP du transfert vers la Chine à obtenir avant toute activation avec de vraies données.**
- [x] Coûts maîtrisés : quota de conversations IA et WhatsApp par organisation et par formule, suivi des coûts réels par organisation. WhatsApp facture désormais chaque message de modèle (hors fenêtre de 24 h) et le Maroc aura sa propre grille tarifaire à partir du 1er octobre 2026.

## Avant la mise en ligne

- [ ] Interface équipe et propriétaires en français, arabe (de droite à gauche) et anglais. *Portail propriétaire fait (Lot 6b ; espagnol ajouté en décembre 2026). Espace équipe : langue choisie par chaque membre et enregistrée sur son compte ; toutes les rubriques traduites (cadre, navigation, titres d'onglet, formulaires, messages, historique, erreurs métier fixes et construites avec des valeurs, validation champ par champ, titres de tâche par défaut). Décembre 2026 : textes calculés traduits à l'affichage (raisons des suggestions de prix, détails des contrôles de conformité, valeurs des rappels de prix), message d'invitation dans la langue du membre qui invite, PDF en arabe (relevé partenaire, convocation, procès-verbal, relance, rapport résident). Restent en français, volontairement : les libellés du journal financier (pièce comptable) ; la page de connexion suit la langue du site voyageur (`docs/I18N_EQUIPE.md`). Reste à faire : relecture de l'arabe par un arabophone.*
- [x] Site et application voyageurs en sept langues (français, espagnol, anglais, italien, néerlandais, allemand, arabe de droite à gauche) : pages publiques, recherche, fiche logement, tunnel de réservation, compte, favoris, connexion, aide, guide d'accueil, enregistrement en ligne, messages automatiques. Une adresse par langue pour les pages publiques (`/fr/`, `/es/`…, `hreflang` et `x-default`), détection par le navigateur, sélecteur de langue sur chaque page et choix retenu (cookie déposé seulement au choix), formats de dates et de prix par langue, équivalence indicative EUR / GBP / USD à côté du total en MAD, titre et description de chaque bien saisissables dans les sept langues (repli anglais puis français), mention des langues de l'assistance humaine. Portail propriétaire : espagnol ajouté. Détail : `docs/I18N_VOYAGEURS.md`.
- [ ] Faire relire par un traducteur humain les traductions à portée juridique (aide, conditions de séjour et d'annulation, cookies, données personnelles de l'enregistrement en ligne) dans les six langues, et **tout l'arabe par un arabophone natif** ; relecture simple de l'italien, du néerlandais et de l'allemand. Liste : `docs/I18N_VOYAGEURS.md`, « À faire avant la mise en ligne ».
- [x] Langue du compte voyageur : le choix de langue d'un voyageur connecté est enregistré sur son compte (`users.guestLocale`) ; sans cookie (nouvel appareil), les pages privées s'ouvrent dans cette langue, et une réservation directe sans langue la reprend.
- [x] Déclaration CNDP (loi 09-08) prête : liste des données personnelles traitées. *Inventaire par catégorie, finalités, durées, destinataires dans `docs/CNDP.md` (novembre 2026) ; le dépôt auprès de la CNDP reste à faire par les associés.*
- [ ] **Transferts de données hors du Maroc** (loi 09-08, art. 43-44) : lister chaque service qui reçoit des données personnelles hors du Maroc (hébergeur, fournisseur d'IA, WhatsApp, e-mails, serrures) et obtenir l'autorisation de la CNDP, ou s'appuyer sur une exception prévue par la loi (consentement explicite, exécution du contrat). Le choix d'un hébergement au Maroc ou dans l'Union européenne simplifie ce point. *Liste des transferts prête (`docs/CNDP.md` § 3 : OVHcloud France, Brevo UE, DeepSeek Chine — pays non adéquat, plateformes) ; autorisations à obtenir.*
- [ ] Chiffrement des données sensibles (pièces d'identité, codes d'accès) au repos et en transit ; clés gérées hors de la base.
- [x] Isolation des organisations renforcée au niveau de la base (sécurité au niveau des lignes PostgreSQL) en plus du filtre dans le code. *Appliquée à chaque requête du serveur web avec `DATABASE_RLS=on` (production, suites d'intégration et e2e) : rôle `sigma_app` et organisation de la requête fixés par les assistants d'autorisation, le catalogue public et les liens à jeton ; une requête oubliée ne voit rien (échec fermé). Politiques sur toutes les tables d'organisation, les photos et équipements des logements, les sessions et comptes. Contournements listés et testés (Better Auth, recherche d'un jeton, `/media`, santé, worker, scripts) : `docs/DEPLOIEMENT.md` § 11, `tests/integration/rls-enforced.test.ts`.*
- [ ] Sauvegarde quotidienne de la base, et restauration testée (objectif : moins d'une heure). *`scripts/backup.sh` (base + fichiers, chiffré, 14 + 12, copie S3) et `scripts/restore-test.sh` prêts ; restauration testée le 28/11/2026 sur les données de test en 1 s. Reste : planifier sur le serveur.*
- [ ] Surveillance 24 h/24 avec alertes (application, synchronisations, lecture des e-mails, serrures) et page d'état publique. *`GET /api/health` (base, migrations, worker, iCal, e-mails) et page `/etat` faits ; reste : créer le moniteur externe et l'astreinte (`docs/DEPLOIEMENT.md` § 8), serrures quand elles seront branchées.*
- [ ] Audit de sécurité externe avant d'ouvrir le logiciel à d'autres organisations.
- [x] Performance : pages principales en moins de 2 secondes sur un téléphone en 4G ; accessibilité vérifiée. *Mesuré le 29/11/2026 sur un build de production (Pixel 7, 4G lente de Lighthouse, processeur ÷ 4) : accueil, recherche, fiche, tableau de bord, Ma journée, portail propriétaire entre 0,9 et 1,9 s (avant : jusqu'à 2,8 s) ; contrôles axe étendus aux pages des lots 11 à 13 (`docs/PERFORMANCE.md`, `scripts/perf-measure.ts`). À re-mesurer sur l'hébergeur choisi.*
- [x] Documentation technique à jour (installation, architecture, procédures d'urgence), pour qu'un second développeur puisse reprendre le projet. *`docs/DEPLOIEMENT.md`, `docs/PROCEDURES_URGENCE.md`, `docs/architecture.md`.*
- [ ] **Me demander** le choix de l'hébergeur avant de déployer.

## Version 2 (après validation de la V1)

Même règles : un lot à la fois, tout vert avant le suivant.

### V2-1 — Paiement en ligne
> État au 01/12/2026 : construit avec un prestataire **SIMULÉ** à la demande des associés (adaptateur `lib/payments/`, désactivé par défaut) ; CMI et le lien international se brancheront après le contrat bancaire. Détail : `docs/PAIEMENTS.md`, test : `docs/TESTER_V1.md` « Tester le paiement en ligne (V2, simulé) ».
- [ ] **Me demander** le fournisseur avant de coder : passerelle CMI de la banque de Sigma pour les cartes marocaines, et lien de paiement international pour les voyageurs étrangers. *Décision des associés (01/12/2026) : coder dès maintenant avec un prestataire simulé ; le choix reste ouvert.*
- [ ] Brancher CMI (kit de la banque) et le lien de paiement international (prestataire à choisir) — stubs documentés `lib/payments/cmi.ts`, `international.ts` ; valider Office des changes et loi 09-08 (`docs/PAIEMENTS.md` § 2 à 4).
- [x] Paiement des réservations directes et des services de conciergerie, avec acompte ou paiement total selon le cas. *Par organisation et par logement (aucun / acompte / total), solde à J-N avec lien envoyé par e-mail, confirmation après paiement (paramètre) ; aussi les services aux résidents. Avec le prestataire simulé seulement.*
- [x] Remboursements et annulations selon la politique d'annulation de chaque bien. *Politiques flexible / modérée / stricte par logement, paliers paramétrables « à valider » ; remboursement automatique à l'annulation par le voyageur, remboursement partiel ou total par un associé ; journalisés.*
- [x] Aucune donnée de carte stockée chez Sigma (tout passe par le fournisseur), et reçu envoyé par e-mail. *Référence, statut, montant et libellé du moyen seulement ; reçu PDF numéroté par organisation, dans la langue du payeur.*
- [x] Rapprochement automatique des paiements avec les finances du lot 6, avec tests. *Écritures encaissé / frais / remboursé au journal, lien avec la répartition du séjour, page Rapprochement (écarts, réservations dues, rappels rejetés).*

### V2-2 — Portail partenaires
- [x] Rôle PARTNER (loueurs de voitures, guides, chefs, transporteurs). *Décembre 2026 : compte rattaché à un partenaire de la conciergerie d'une seule organisation, invité depuis la fiche du partenaire (pas d'inscription publique), double authentification facultative ; espace /partenaire en français, arabe, anglais et espagnol.*
- [x] Le partenaire reçoit les demandes, accepte ou refuse, et confirme la prestation. *« Transmettre via l'espace partenaire » + e-mail aux accès du partenaire (si un fournisseur est branché) ; refus avec raison ; chaque action reflétée dans la demande et journalisée.*
- [x] Il voit ses prestations et ses montants dus, mais jamais les données des autres partenaires ni la marge de Sigma. *Ni le prix de vente, ni les coordonnées du voyageur (prénom seulement ; téléphone si l'associé le partage pour une demande). Tests d'isolation entre partenaires, organisations et rôles, aussi par la sécurité au niveau des lignes.*
- [x] Relevé mensuel par partenaire. *Page et PDF ; les règlements aux partenaires sont seulement marqués « payé » par l'associé (par demande ou par mois) : pas de registre des virements ni d'écriture de décaissement au journal. Décembre 2026 : les interventions faites chez des résidents et des propriétaires (V2-6) figurent dans le relevé et le restant dû ; e-mails et PDF dans la langue du partenaire (PDF en français pour l'arabe).*

### V2-3 — Site de réservation directe complet
- [x] Construire la page détaillée du logement, qui manque dans le clone : photos, équipements, carte, règles, avis, calendrier et prix. *Fait en avance pendant la V1 (novembre 2026) : `/logements/[id]`, plan approximatif du quartier, détail du prix avec taxe de séjour, demande de réservation directe sans paiement en ligne.*
- [ ] Tunnel de réservation avec paiement (V2-1) et guide d'accueil envoyé automatiquement. *Décembre 2026 : guide d'accueil envoyé par e-mail dès la confirmation d'une réservation directe (site, ou saisie directe avec l'e-mail du voyageur), dans la langue de la réservation, par le fournisseur d'e-mail quand il est branché (`lib/server/guide/send.ts`). Étape de paiement du tunnel livrée avec le prestataire simulé (V2-1) ; **reste à brancher un vrai prestataire** (CMI / lien international).*
- [x] Référencement naturel (pages par quartier), multilingue, et codes promo pour les clients fidèles. *Pages `/{langue}/quartiers/<quartier>` pour chaque quartier où un logement est publié, textes par langue saisis par l'équipe (Site direct → Pages quartiers), `hreflang` ; `sitemap.xml` (toutes les pages publiques dans les sept langues) et `robots.txt` ; données structurées LodgingBusiness / Accommodation sur chaque fiche. Codes promo (Site direct → Codes promo, fr/ar/en) : % ou montant fixe en MAD sur les nuits seulement (jamais le ménage ni la taxe de séjour), dates, séjour minimum, utilisations, une fois par voyageur, logements ; recalculés par le serveur ; tests `tests/unit/promo.test.ts`, `tests/integration/direct-site.test.ts`. Effet de la remise sur la commission : paramètre de l'organisation (Finances → Paramètres : commission calculée après la remise — défaut — ou avant), **à confirmer avec le comptable**.*
- [x] Disponibilités toujours issues du calendrier central Sigma (lot 7), pour éviter les doubles réservations. *Vérifié : devis et réservation directe lisent toutes les réservations confirmées, quelle que soit leur source ; test d'intégration : des nuits bloquées par un import iCal refusent une réservation directe.*

### V2-4 — Prix dynamique avancé
La gestion des revenus de base est dans le lot 12 (V1.2). La V2 ajoute :
- [x] Données de marché externes (prix et remplissage des logements concurrents du quartier). *Décembre 2026 : adaptateur `lib/market/` indépendant de la source — import CSV (quartier, chambres, nuit, prix, occupé) et interface HTTP pour une future source payante, **désactivée** tant qu'aucune n'est choisie ; jamais de collecte sur Airbnb, Booking.com ou un autre site. Médiane et remplissage par quartier, chambres et nuit ; signal de plus des suggestions avec un poids par organisation (0 % par défaut), toujours entre plancher et plafond. Le choix et le coût d'une source restent à décider.*
- [x] Toute modification de prix est journalisée et peut être annulée. *Journal des prix (Revenus → Journal des prix) : prix par nuit (suggestion acceptée, automatique, à la main, outil externe), prix de base d'un logement, saisons et événements, avec avant / après, auteur ou source et raison ; « Annuler » = un nouveau changement qui remet la valeur d'avant, refusé si un changement plus récent a touché les mêmes nuits.*
- [x] Possibilité de brancher un outil externe de prix dynamique à la place. *Revenus → Outil de prix externe : adresse d'import secrète par organisation, logements confiés à l'outil (Sigma ne fait plus de suggestions ni d'automatique pour eux), prix contrôlés (plancher, plafond, séjour minimum) et journalisés.*

### V2-5 — Syndic de copropriété (loi 18-00 modifiée par 106-12 et 30-24)
Livré le 01/12/2026 (première version complète) ; règles et paramètres à valider : `docs/SYNDIC.md`, test : `docs/TESTER_V1.md` « Tester le syndic (V2) ».
- [x] Rôle COOWNER (copropriétaire) et accès conseil syndical. *(Invitation depuis la copropriété ; un compte peut appartenir à plusieurs copropriétés ; 2FA facultative.)*
- [x] Copropriétés, bâtiments, lots et tantièmes. *(Clé générale + clés spéciales, somme contrôlée contre le total déclaré ; quotes-parts en cas d'indivision.)*
- [x] Budget prévisionnel annuel, appels de charges par lot selon les tantièmes, fonds de travaux. *(Plus fort reste à chaque niveau ; appels provisionnels, exceptionnels, régularisation de fin d'exercice.)*
- [x] Encaissements, relances et suivi des impayés, avec historique par copropriétaire. *(Saisie manuelle — pas de paiement en ligne avant V2-1 ; imputation à l'appel le plus ancien ; relances manuelles ou automatiques, lettre PDF.)*
- [x] Factures fournisseurs scannées et consultables, et comptabilité de la copropriété séparée de celle de Sigma. *(Tables propres ; réel vs budget ; export comptable par exercice en CSV — appels, encaissements, factures — séparé de l'export de Sigma.)*
- [x] Tickets pour les parties communes (ascenseur, piscine, jardins, éclairage) avec suivi.
- [x] Convocation à l'assemblée générale, ordre du jour, vote électronique et procès-verbal. *(Convocation PDF par e-mail ; vote pondéré, non modifiable ; quorum et majorités paramétrables ; pouvoirs gérés : voir plus bas.)*
- [x] Tableaux de bord de transparence pour les copropriétaires (dépenses, impayés, travaux). *(Noms des débiteurs seulement pour le conseil syndical, paramétrable.)*
- [x] Tests sur tous les calculs de répartition de charges.
- [ ] Validation juridique des paramètres par défaut (quorum, majorités, délais, fonds de travaux, **nombre de pouvoirs par mandataire**), de la **règle de prorata en cas de vente** et des mentions de la convocation / du PV — `docs/SYNDIC.md` § 6.
- [x] Procurations (pouvoirs), prorata en cas de vente d'un lot en cours d'année, export comptable de la copropriété. *Décembre 2026 : pouvoir par lot et par AG à un autre copropriétaire (depuis son espace) ou à une personne nommée (saisie par un associé, qui enregistre ses votes) ; limite par mandataire paramétrable « à faire valider » ; révocable tant que le lot n'a pas voté ; compté au quorum, listé au PV, journalisé. Vente : périodes de propriété datées, appels à l'acquéreur à partir de la vente, régularisation au prorata des jours (plus fort reste) — règle « à faire valider ». Export CSV par exercice. Convocations, appels, relances dans la langue du copropriétaire (PDF en français pour l'arabe). Tests `tests/unit/syndic-{votes,allocation,export}.test.ts`, `tests/integration/syndic-v2.test.ts`, `tests/e2e/v2-completion.spec.ts`.*
- Limite connue : **un compte = un rôle** (un copropriétaire qui est aussi propriétaire d'un logement géré ou membre de l'équipe utilise une autre adresse e-mail) — `docs/SYNDIC.md` § 1.

### V2-6 — Services aux résidents
- [x] Maintenance privative (chaudière, climatisation) sur demande, avec devis et suivi.
- [x] Commande et livraison de bonbonnes de gaz.
- [x] Ménage à domicile sur réservation.
- [x] Suivi à distance de l'appartement pour les MRE (photos, rapport de visite).
- [x] Ouverture aux propriétaires des logements gérés et interventions des partenaires dans leurs relevés. *Décembre 2026 : espace propriétaire → Services (maintenance sur devis, gaz, ménage ; mêmes devis, suivi et rapport) ; facturé au propriétaire avec, au choix de l'associé pour chaque demande, paiement direct ou déduction du prochain relevé (dépense refacturée, avec l'accord du propriétaire au-dessus de son seuil) ; les interventions faites par un partenaire figurent dans son relevé mensuel et son restant dû. Pas fait : suivi à distance pour les propriétaires (réservé aux copropriétaires), paiement en ligne d'un service depuis l'espace propriétaire. Question pour le comptable : présentation (marge du service + dépense refacturée) et TVA.*
- Livré pour les copropriétaires des copropriétés gérées (espace copropriétaire, onglet Services ; équipe : Services résidents) et pour les propriétaires des logements gérés (espace propriétaire, onglet Services). Paiement en ligne : V2-1 (prestataire simulé pour l'instant). Détail : `docs/architecture.md` (V2-6), test : `docs/TESTER_V1.md`.

## V3 — Sigma devient un logiciel pour d'autres gestionnaires

Objectif : d'autres conciergeries et propriétaires utilisent l'application pour gérer leurs biens sur Airbnb, Booking, Agoda, etc., avec un abonnement payé à Sigma. À commencer quand la V1 tourne bien chez Sigma. La séparation des données est préparée dès le lot 1.

### V3-1 — Organisations et inscription
- [ ] Page d'inscription d'une organisation (conciergerie ou propriétaire) avec vérification de l'e-mail.
- [ ] Assistant de démarrage : informations de l'organisation (nom, ICE, adresse), premier bien, connexion des calendriers des plateformes (lot 7), invitation de l'équipe.
- [ ] Gestion des membres et des rôles par organisation ; une personne peut appartenir à plusieurs organisations et choisir laquelle utiliser.
- [ ] Les données de Sigma (ses biens, ses propriétaires, ses finances) restent invisibles pour les autres organisations, et inversement.

### V3-2 — Abonnements et facturation
- [ ] Formules décidées (prix HT par logement actif et par mois, minimum 2 logements, −15 % en annuel) :
  - **Essentiel 99 DH** : calendrier central, synchronisation des plateformes, alertes e-mail, réservations manuelles et blocages, prix saisonniers, déclaration DGSN, taxe de séjour, suivi 80-14, guide d'accueil (marque Sigma), revenus par logement ; 2 utilisateurs ; support e-mail.
  - **Pro 179 DH** : Essentiel + alertes WhatsApp, messagerie unifiée, messages automatiques, conciergerie et marge, opérations terrain (tâches, check-lists, pannes), commissions, relevés PDF, portail propriétaire, export comptable, guide avec le logo du client ; 10 utilisateurs ; support WhatsApp.
  - **Business 279 DH** : Pro + prix dynamique, site de réservation directe avec paiement, portail partenaires, marque complète du client ; utilisateurs illimités ; support prioritaire 7 j/7.
  - **Syndic** (vendu à part) : 15 DH par lot et par mois, minimum 600 DH par résidence.
  - Ajouts issus de l'étude de marché : enregistrement en ligne, lecture des e-mails de réservation et certificat de conformité dans toutes les formules ; assistant IA WhatsApp (quota de conversations), serrures connectées, inspections et score qualité en Pro et Business ; capteurs de bruit et gestion des revenus automatique en Business.
  - Options : prix dynamique en Pro 49 DH/logement, utilisateur supplémentaire 49 DH, WhatsApp au-delà de 300 messages par logement et par an refacturé au coût + 20 %, mise en route 1 500 DH.
  - Remises : −10 % de 31 à 60 logements, −20 % au-delà ; offre fondateurs −30 % à vie pour les 20 premiers clients (cumulable seulement avec l'annuel). Mois d'essai gratuit en Pro, sans carte.
- [ ] Chaque fonction de l'application vérifie la formule de l'organisation (côté serveur), avec un message clair et un lien pour changer de formule quand elle n'est pas incluse. Les prix et le contenu des formules sont des paramètres modifiables par le SUPERADMIN, pas des valeurs codées en dur.
- [ ] **Résiliation instantanée** : bouton « Résilier » dans l'application, effet immédiat, sans préavis, sans frais, sans appel obligatoire, avec une seule question facultative sur la raison du départ.
  - Mensuel : plus aucun prélèvement dès la résiliation.
  - Annuel : remboursement automatique des mois entiers non utilisés, après recalcul des mois utilisés au tarif mensuel. Tests sur ce calcul.
  - Les liens de calendrier exportés restent actifs 30 jours en lecture seule, et l'application affiche la liste des liens à débrancher sur chaque plateforme (pas de double réservation à la sortie).
  - Export complet des données pendant 30 jours, puis suppression définitive ; réactivation en un clic pendant ces 30 jours, avec toutes les données.
- [ ] Un impayé ne coupe jamais la synchronisation des calendriers déjà en place (pour ne pas provoquer de doubles réservations chez le client) : relance à J+3 et J+10, lecture seule à J+15.
- [ ] Période d'essai gratuite, passage à l'abonnement payant, changement de formule.
- [ ] Factures conformes au Maroc (ICE de Sigma et du client, TVA), numérotées et téléchargeables en PDF.
- [ ] Paiement de l'abonnement par le fournisseur choisi en V2-1, relances automatiques, suspension en lecture seule en cas d'impayé, puis réactivation.
- [ ] Limites selon la formule (nombre de biens, d'utilisateurs, de modules) avec des messages clairs.

### V3-3 — Modules pour les clients
- [ ] Chaque organisation peut activer les modules dont elle a besoin : calendrier et synchronisation des plateformes, opérations terrain, guide d'accueil, déclaration voyageurs, finances et relevés propriétaires, conciergerie, syndic.
- [ ] Les paramètres propres à Sigma (commission, partenaires, catalogue de services) deviennent des paramètres par organisation.

### V3-4 — Personnalisation
- [ ] Logo, couleurs et nom de l'organisation sur le guide d'accueil, les relevés et les e-mails envoyés aux voyageurs et aux propriétaires.
- [ ] Langues par défaut de l'organisation.
- [ ] Plus tard : domaine personnalisé pour le site de réservation directe du client.

### V3-5 — Administration de la plateforme (pour l'équipe Sigma)
- [ ] Rôle SUPERADMIN, distinct des rôles d'organisation, avec double authentification obligatoire.
- [ ] Liste des organisations clientes : formule, nombre de biens, usage, état des paiements, santé des synchronisations.
- [ ] Support : tickets des clients, et accès à l'espace d'un client uniquement avec son accord, limité dans le temps et journalisé.
- [ ] Indicateurs : clients actifs, revenus d'abonnement mensuels, résiliations.

### V3-6 — Sécurité, conformité et données des clients
- [ ] Tests automatiques d'isolation sur chaque route et chaque action : aucune fuite de données entre organisations.
- [ ] Conditions générales d'utilisation, politique de confidentialité et contrat de traitement des données (Sigma est sous-traitant des données de ses clients au sens de la loi 09-08) ; mise à jour de la déclaration CNDP.
- [ ] Export complet des données d'une organisation (CSV et PDF), et suppression définitive à la résiliation après un délai annoncé.
- [ ] Sauvegardes quotidiennes et procédure de restauration testée.
- [ ] Limites d'usage pour protéger la plateforme (nombre de requêtes, taille des fichiers, fréquence des synchronisations).

### V3-7 — Site commercial et aide
- [ ] Page de présentation du logiciel, des formules et des tarifs, en français, arabe et anglais.
- [ ] Centre d'aide : guides pas à pas, notamment la connexion des calendriers Airbnb, Booking, Agoda et Trip.com.
- [ ] Formulaire de contact et demande de démonstration.

### V3-7 bis — Écosystème
- [ ] API publique et webhooks documentés, pour que les clients et partenaires branchent leurs outils.
- [ ] Import en un clic depuis un tableur ou un autre logiciel (pour attirer les réseaux de conciergeries).
- [ ] Place de marché de prestataires (ménage, maintenance, photographes) vérifiés, que les organisations clientes peuvent réserver depuis l'application.
- [ ] Vérifier avec Maroc PME si l'abonnement Sigma peut être financé pour les clients par le programme Go Siyaha (volet digitalisation).

### V3-8 — Connexion officielle aux plateformes
- [ ] Quand la plateforme compte assez de logements, demander l'accès aux API officielles d'Airbnb et de Booking.com (revue de sécurité, accord de chaque plateforme) pour une synchronisation en temps réel et le transfert des prix.
- [ ] Brancher ces API dans la couche d'adaptation `lib/channels/` du lot 7, sans changer le reste de l'application.
