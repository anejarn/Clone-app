# Tester la V1 de Sigma (V1.0 et V1.1) sur ton ordinateur

Ce guide couvre tout ce qui est livré : la V1.0 (louer sans double réservation et en règle) et la V1.1 en cours (messagerie, tableau de bord, enregistrement en ligne, ventes au bon moment, avis, voyageurs signalés).

## 1. Installer (une seule fois)

Il faut : Node 22.18 ou plus récent (version LTS de https://nodejs.org), pnpm (une fois Node installé : `npm install -g pnpm`), Docker Desktop (pour Postgres) et Git. Sous Windows, tape les commandes dans PowerShell ou Git Bash ; sous Mac, dans Terminal.

Ouvre Docker Desktop et attends qu'il soit prêt, puis tape les commandes **une par une** :

```bash
git clone https://github.com/anejarn/Clone-app.git sigma
cd sigma
git checkout sigma/v1
cp .env.example .env
docker compose up -d --wait
pnpm install
pnpm db:deploy
pnpm db:seed
```

- `cp .env.example .env` crée ton fichier de réglages. Ouvre ensuite `.env` avec un éditeur de texte et mets une longue phrase au hasard entre les guillemets de `BETTER_AUTH_SECRET` (par ex. `BETTER_AUTH_SECRET="sigma-test-cle-secrete-2026-marrakech"`). Ne touche pas au reste.
- `docker compose up -d --wait` démarre Postgres (utilisateur `sigma`, mot de passe `sigma`, port 5432) et attend qu'il soit prêt.
- `pnpm db:deploy` crée les tables ; `pnpm db:seed` charge les données de démonstration (quelques dizaines de secondes ; les lignes « … is not set: using the public development key » et « DeprecationWarning » sont normales).

## 2. Lancer

```bash
pnpm dev
```

Attends « Ready », puis ouvre http://localhost:3000. La première ouverture de chaque page prend quelques secondes (c'est le mode développement). Laisse ce terminal ouvert ; pour arrêter le site : Ctrl+C. Si le terminal annonce un autre port que 3000 (« Port 3000 is in use »), un autre programme l'occupe : ferme-le et relance `pnpm dev`.

**Si les pages sont très lentes ou se rechargent sans arrêt** (cela arrive en mode développement sur certains PC Windows, surtout quand le dossier est dans « Documents » synchronisé par OneDrive) : arrête avec Ctrl+C et lance le mode rapide à la place.

```bash
pnpm build
```

```bash
pnpm local
```

`pnpm build` prend quelques minutes, une seule fois ; à refaire après chaque `git pull`. Utilise bien `pnpm local` et non `pnpm start` : `pnpm start` est le mode du vrai serveur, qui refuse d'afficher les codes d'accès sans vraies clés de chiffrement (« ACCESS_CODES_KEY manquante »).

Dans un 2e terminal (même dossier) :

```bash
pnpm diagnostic
```

Il vérifie que tout est prêt et que la connexion marche (« Tout est en ordre »).

Facultatif, dans un 3e terminal : `pnpm worker` (synchronisation iCal, messages automatiques et tâches de fond). Tant qu'il ne tourne pas, la page http://localhost:3000/etat affiche « Synchronisation des calendriers » et « Tâches automatiques » en « Interrompu » : c'est normal sur ton ordinateur ; lance `pnpm worker` et recharge la page, tout passe à « Opérationnel ».

Les jours suivants : ouvre Docker Desktop, puis `docker compose up -d --wait` et `pnpm dev` dans le dossier `sigma`.

## 3. Se connecter

Mot de passe de tous les comptes de démonstration : `sigma-demo-2026`.

| Compte | Rôle | Double authentification |
|---|---|---|
| `amine@demo.sigma.test` | associé (admin) | code de secours `demo0-00001` (puis `demo0-00002`…), ou la clé TOTP du README dans une appli d'authentification |
| `felicia@demo.sigma.test` | associé | à configurer à la première visite (scanne le QR code avec Google Authenticator) |
| `agent1@demo.sigma.test` | agent terrain | mêmes codes de secours que Amine |
| `othman@demo.sigma.test`, `agent2@demo.sigma.test` | associé, agent terrain | mêmes codes de secours que Amine (comptes des tests de langue : FR · ع · EN dans le menu) |
| `hassan.benjelloun@demo.sigma.test` | propriétaire | aucune (facultative, proposée dans son espace) |
| `nadia.elfassi@demo.sigma.test` | propriétaire (un 2e, pour vérifier qu'il ne voit pas les données de Hassan) | aucune |
| `voyageur1@demo.sigma.test` | voyageur | aucune |
| `hammam-partenaire@demo.sigma.test` | partenaire de la conciergerie (V2 : « Hammam des Jardins (démo) ») | aucune (facultative, proposée dans son espace) |
| `coproprietaire@demo.sigma.test` | copropriétaire (V2 syndic : lots A01 et P01, membre du conseil syndical) | aucune (facultative) |
| `coproprietaire2@demo.sigma.test` | copropriétaire (V2 syndic : lot B02) | aucune (facultative) |

Chaque code de secours ne marche qu'une fois. Si tu les as tous utilisés, relance `pnpm db:seed`.

### Problèmes de connexion

**Commence toujours par `pnpm diagnostic`** (avec `pnpm dev` lancé dans un autre terminal) : il vérifie Node, la branche, `.env`, la base de données, les comptes de démonstration et fait une vraie connexion de test, puis dit quoi faire pour chaque problème.

- **« La base refuse le mot de passe »** (ou « Une erreur est survenue » à la connexion) : ta base Docker a été créée par une ancienne version. Recrée-la (cela efface seulement les données de démonstration) : `docker compose down -v`, `docker compose up -d`, `pnpm db:deploy`, `pnpm db:seed`.
- **Ouvre exactement l'adresse de `BETTER_AUTH_URL`** (dans `.env`, par défaut `http://localhost:3000`). Une autre adresse de la même machine (`http://127.0.0.1:3000`) marche en développement, mais en cas de doute utilise celle-là. Si la page de connexion affiche « Chargement de la page… » et que le bouton reste grisé, la page n'a pas fini de se charger : recharge-la à la bonne adresse (le formulaire n'envoie jamais rien tant qu'elle n'est pas prête, et jamais le mot de passe dans l'adresse).
- **Après chaque `git pull`** : `pnpm install`, puis `pnpm db:deploy`, puis `pnpm db:seed`.
- **Le code de secours est refusé dès le premier essai** : tu as rempli ou changé `BETTER_AUTH_SECRET` après `pnpm db:seed`. Relance `pnpm db:seed`, puis arrête (Ctrl+C) et relance `pnpm dev`.
- **Amine et agent1** demandent un code de secours : `demo0-00001`, puis `demo0-00002`… Chaque code ne sert qu'une fois ; `pnpm db:seed` les remet tous à neuf.
- **Depuis un téléphone** (même Wi-Fi) : mets l'adresse de l'ordinateur sur le réseau local dans `BETTER_AUTH_URL` (par ex. `http://192.168.1.20:3000`), relance `pnpm dev` et ouvre cette adresse sur le téléphone.
- **« Trop de tentatives »** : attends une minute avant de réessayer (limite de tentatives de connexion).
- Déjà connecté·e, la page de connexion propose ton espace : « Espace équipe » (associé, agent), « Mon espace propriétaire » (propriétaire), « Mon espace partenaire » (partenaire), « Mon espace copropriétaire » (copropriétaire) ou « Mes séjours » (voyageur).

## 4. Quoi tester (V1.0 et V1.1)

- **Espace équipe** : http://localhost:3000/admin
  - Biens : créer un bien, ajouter des photos, autorisation 80-14, guide d'accueil, onglet Plateformes.
  - Calendrier et Réservations : saisir une réservation par téléphone, un blocage propriétaire, essayer de créer un chevauchement.
  - Prix : créer une saison ou un événement, voir le calendrier des prix.
  - Utilisateurs : inviter un agent (lien à copier).
  - Opérations / Mes tâches / Ma journée (sur téléphone) / Pannes.
  - Déclarations : fiches voyageurs, export CSV DGSN, taxe de séjour ; Paramètres.
  - Synchronisation : liens iCal, conflits, « Déposer un e-mail », prix à reporter.
  - Conciergerie (voir ci-dessous).
  - Finances (voir ci-dessous).
  - Messagerie (voir ci-dessous).
- **Guide d'accueil voyageur** (démo) :
  - séjour en cours, codes visibles : http://localhost:3000/guide/demo-guide-current-stay-0000000000000000000
  - séjour à venir, en anglais : http://localhost:3000/guide/demo-guide-upcoming-stay-000000000000000000
  - séjour terminé hier, en espagnol (avis) : http://localhost:3000/guide/demo-guide-past-stay-0000000000000000000000
- **Site voyageur** : http://localhost:3000 (recherche, fiche logement, réservation directe). Clique une carte de logement : la fiche `/logements/<id>` montre photos, quartier, capacité, chambres, lits, salles de bain, description, équipements, règlement, un plan approximatif du quartier (jamais l'adresse exacte), les avis publiés sur le site, et le calendrier avec le prix de chaque nuit (saisons, événements, séjour minimum ; dates prises ou bloquées grisées). Choisis l'arrivée puis le départ : le détail du prix s'affiche (nuits, ménage, taxe de séjour estimée si un taux est en vigueur, en dirhams, avec l'équivalent en euros si le taux est saisi dans Finances → Paramètres). « Demander à réserver » ouvre la demande (connexion demandée si besoin), recalculée par le serveur ; « Envoyer la demande » crée la réservation directe, visible dans « Mes séjours ». Aucun paiement en ligne. Un brouillon, une expérience ou une adresse inconnue donne une page introuvable (404).

### Tester les langues du site voyageur

Le site voyageur existe en sept langues : français, espagnol, anglais, italien, néerlandais, allemand, arabe
(détail : `docs/I18N_VOYAGEURS.md`).

1. **Une adresse par langue** : ouvre http://localhost:3000/es, `/en`, `/it`, `/nl`, `/de`, `/ar`. Tout le site est dans
   la langue : accueil, recherche, fiche d'un logement, calendrier, demande de réservation, Favoris, Mes séjours,
   Connexion, Aide. Les liens restent dans la langue.
2. **Détection** : http://localhost:3000 (sans préfixe) t'envoie vers la langue de ton navigateur (`/fr` si ton
   navigateur est en français). Pour essayer : change la langue préférée du navigateur, ou utilise le sélecteur.
3. **Sélecteur** : le globe en haut à droite (et en bas de page). Choisis « Deutsch » : l'adresse devient `/de/…` et le
   choix est retenu — rouvre http://localhost:3000, tu arrives sur `/de`. Le choix vaut aussi pour Mes séjours,
   Favoris et Connexion.
4. **Arabe** : http://localhost:3000/ar — la page se lit de droite à gauche (logo à droite, calendrier avec le lundi à
   droite, formulaires alignés à droite) ; les prix et les dates gardent les chiffres habituels.
5. **Prix** : sur une fiche, choisis des dates : le total est en dirhams, avec en dessous une équivalence en euros,
   livres et dollars marquée « indicatif ». Les formats suivent la langue (`1 392 MAD`, `MAD 1,392`, `1.392 MAD`).
6. **Textes d'un bien** : Espace équipe → Biens → un bien → « Textes (IA) » → « Traductions » : saisis le titre et la
   description en anglais, enregistre, puis ouvre `/en/logements/<id>`. Une langue laissée vide s'affiche en anglais,
   sinon en français (la fiche le signale). Le règlement intérieur se traduit dans l'onglet « Guide d'accueil ».
7. **Guide et enregistrement en ligne** : les liens de démo ci-dessus ont maintenant sept langues dans leur sélecteur.
8. **Messages automatiques** : Messagerie → Modèles : chaque modèle a sept langues ; le message part dans la langue de
   la réservation.
9. **Portail propriétaire** : http://localhost:3000/proprietaire a maintenant l'espagnol (FR · ع · EN · ES).
10. En bas de chaque page : « Notre équipe vous répond en français, en anglais, en espagnol et en arabe. »

**Avant la mise en ligne** : les traductions juridiques (aide, conditions, cookies, données personnelles) sont à faire
relire par un traducteur humain, et tout l'arabe par un arabophone : liste dans `docs/I18N_VOYAGEURS.md`.

### Tester les agents terrain et le superviseur

Trois niveaux, chacun ne voit que ce qui le concerne :

- **Agent** (`agent1@demo.sigma.test`, Youssef) : « Mes tâches » et « Ma journée » ne montrent que les tâches qui lui sont affectées. Dans « Tâches à prendre », il voit les tâches que personne n'a encore prises pour les 14 prochains jours et clique sur « Prendre cette tâche » : elle passe dans « Mes tâches ». Si deux agents cliquent en même temps, le premier l'obtient.
- **Superviseur** (`agent2@demo.sigma.test`, Khadija) : c'est un agent à qui un associé a confié un lot de logements. Dans « Supervision », il voit toutes les tâches de ces logements, qui les fait, son téléphone, et l'avancement (« Commencée le … », « Terminée le … »). Il peut les affecter à un agent. Les tâches des autres logements lui restent invisibles.
- **Associé** (`amine@demo.sigma.test`) : voit tout. Pour confier un lot à un agent : « Utilisateurs », ouvre la fiche de l'agent, coche les logements dans « Supervision », enregistre. Sans logement coché, l'agent redevient un simple agent.

Le calendrier et les réservations d'un agent ne montrent que les logements où il a une tâche (d'il y a une semaine à dans deux mois) et ceux de son lot s'il est superviseur ; l'associé voit tout.

Les heures de début et de fin s'enregistrent toutes seules quand l'agent appuie sur « Commencer » puis « Terminer ». Le téléphone de l'agent est celui saisi dans son invitation.

### Tester la conciergerie (catalogue et demandes)

Les partenaires et les prix de démonstration sont **fictifs** (noms « (démo) », numéros +212 600 000 1xx qui n'existent pas).

1. Connecte-toi avec `amine@demo.sigma.test` et ouvre **Conciergerie** : 10 services (voiture, Ourika, Agafay, transfert, chef, hammam, ménage, courses sur devis, arrivée anticipée, départ tardif) avec prix de vente, prix partenaire et marge. Filtre par catégorie. Les prix de vente de la démo suivent la grille tarifaire 2026 (**données de démonstration**, `prisma/fixtures.ts`) : transfert aéroport 200 MAD (option van : 350), citadine 250 MAD/jour (option SUV compact : 550), Agafay 500/pers., chef 600/pers. (option dîner pour deux : 900/pers.), hammam 450/pers. (formule premium avec massage : 800), arrivée anticipée et départ tardif 200, ménage 260 / 310 / 450 selon la taille (prix partenaire = forfait ménage par départ 220 / 260 / 380) ; les activités montgolfière (700/pers.) et quad 2 h (450/pers.) sont dans les Expériences du site. Les frais de ménage des logements de la démo valent 260 / 310 / 450 MAD selon le nombre de chambres (1 / 2 / 3 et plus, faute de surface dans les fiches). Les prix partenaires sont inventés.
2. **Partenaires** : ajoute un partenaire (au moins un contact, et celui du canal préféré). **Nouveau service** : titre en français (espagnol et anglais facultatifs), tarification (unité, personne, jour, trajet, sur devis), prix de vente et prix partenaire en dirhams — la marge s'affiche en direct ; une marge négative est refusée. Ajoute une option (par ex. « Siège bébé », par unité) et une photo.
3. Ouvre le guide du séjour en cours (lien ci-dessus) → section **Services** : choisis un service, une date pendant le séjour, une heure, le nombre de personnes, les options, ton téléphone → « Envoyer la demande ». Essaie une date hors du séjour, ou trop proche (délai de prévenance) : la demande est refusée, dans la langue du guide (FR · ES · EN). La demande apparaît dans « Vos demandes » avec son statut et « À régler sur place ou à la conciergerie ».
4. Dans **Demandes de services** : ouvre la demande. « Ouvrir WhatsApp » / « Ouvrir l'e-mail » ouvrent le message prérempli pour le partenaire (aucun envoi automatique tant qu'un fournisseur n'est pas choisi), puis « Marquer comme transmise ». Pour un service sur devis, fixe le **prix final** avant de confirmer. « Confirmer », puis **Paiement** (espèces, carte sur place, virement), puis « Marquer comme réalisée ». Chaque étape est dans le journal.
5. Change le prix d'un service : les demandes déjà faites gardent leur prix. Le **tableau de bord** montre les nouvelles demandes et la marge du mois (demandes confirmées et réalisées).
6. Connecte-toi avec `agent1@demo.sigma.test` : Conciergerie montre le catalogue avec les seuls prix de vente, sans partenaires ni marges ; les demandes ne lui sont pas accessibles.

### Tester les finances

1. Connecte-toi avec `amine@demo.sigma.test`, ouvre une réservation (Réservations) : la carte **Répartition financière** montre le revenu brut, les frais de plateforme (estimés tant que le vrai montant n'est pas connu), le ménage, la commission Sigma et la part du propriétaire. Sur une réservation importée sans montant, saisis le revenu brut ; sur une réservation Booking.com en euros, saisis le taux de change.
2. Saisis une réservation à cheval sur deux mois : la répartition est partagée par nuits entre les deux mois.
3. **Finances → Dépenses** : ajoute une dépense avec sa photo de facture, ouvre-la, « Valider ». Elle ne se modifie plus : « Contre-passer » avec une raison. La panne « Chasse d'eau » (démo) est proposée comme dépense à refacturer.
4. **Finances → Vue mensuelle** : net dû à chaque propriétaire, résultat Sigma ; « Clôturer » le mois précédent (les loyers de sous-location sont passés), puis modifie un séjour de ce mois : l'écart apparaît en « ajustement » sur le mois suivant. « Rouvrir » demande une raison.
5. **Journal et export** : toutes les écritures (qui, quand, quoi), export CSV pour Excel / le comptable et CSV technique.

### Tester les relevés et l'espace propriétaire

1. Avec `amine@demo.sigma.test` : **Finances → Paramètres → En-tête des relevés** : saisis la raison sociale, l'adresse, l'ICE (15 chiffres), le RC, l'IF et éventuellement le logo (PNG ou JPEG). Rien n'est prérempli : ce sont les vraies informations de Sigma à fournir.
2. **Finances → Vue mensuelle** : « Clôturer » le mois précédent (s'il est déjà clôturé, « Rouvrir » puis « Clôturer »). Le message indique le nombre de relevés générés.
3. **Finances → Relevés propriétaires** : pour chaque propriétaire, le net dû de la vue mensuelle et celui du relevé sont identiques ; ouvre le PDF (« Relevé version 1 »), « Tous les relevés (un PDF) », l'« Aperçu » ; sur le mois en cours, l'aperçu porte « PROVISOIRE ». « Nouvelle version » crée la version 2, la 1 reste dans « Versions précédentes ».
4. Toujours sur Relevés : « Virement effectué » (date, référence bancaire, montant) → il apparaît sous le relevé et dans le journal ; « Annuler » demande une raison.
5. **Utilisateurs → Hassan Benjelloun → Documents du propriétaire** : ajoute un PDF (par exemple le mandat).
6. Déconnecte-toi, connecte-toi avec `hassan.benjelloun@demo.sigma.test` : tu arrives sur **/proprietaire** (sur téléphone aussi). Regarde l'accueil (occupation, revenus, prochaines arrivées sans nom de voyageur), Mes biens et leurs réservations, Revenus, Relevés (ouvre le relevé, puis le PDF), Documents (le mandat, les justificatifs de dépenses). Clique sur **ع** : la page passe en arabe, de droite à gauche ; **EN** pour l'anglais.
7. Copie l'adresse d'un relevé de Hassan, déconnecte-toi, connecte-toi avec `nadia.elfassi@demo.sigma.test` et colle-la : « Page introuvable ».

### Tester la messagerie

Aucun fournisseur WhatsApp, e-mail ou traduction n'est choisi : **rien ne part tout seul**. Sigma prépare les messages, tu les envoies d'un clic depuis ton téléphone ou ta messagerie, puis tu les marques comme envoyés. La démo contient un séjour Airbnb **qui arrive demain** (voyageuse fictive « Elena DEMO-Messagerie », en espagnol).

1. Connecte-toi avec `amine@demo.sigma.test` et ouvre **Messagerie** : la conversation d'Elena (Airbnb, 1 non lu) est rattachée à sa réservation. Ouvre-la : son message « ¿podemos llegar hacia las 13:00? ». Filtres : non lues, canal, bien, chargé, statut.
2. **Répondre** : le canal proposé est Airbnb, et la page indique « Non disponible — API officielle requise (V3-8) ». Écris, « Envoyer », puis « Copier » (à coller dans l'application Airbnb) et « Marquer envoyé ». Change le canal pour WhatsApp : « Ouvrir WhatsApp » ouvre wa.me avec le texte. Essaie un **modèle** (Arrivée anticipée, Transfert aéroport…), ajoute une **note interne**, une **traduction** saisie à la main, « Mettre en attente », « Fermer », attribue la conversation.
3. **À envoyer** : le message J-1 d'Elena, en espagnol, avec le lien du guide (jamais de code). Envoie-le d'un clic, puis « Marquer envoyé ». Plus bas, les messages automatiques prévus dans les 3 jours : « Préparer maintenant » ou « Ne pas envoyer ».
4. **Modèles et messages automatiques** : modifie le texte ou l'heure d'un moment (J-1, arrivée…) en français, espagnol, anglais (sans traduction, le français est utilisé). Essaie d'écrire `{code_porte}` : refusé, les codes passent uniquement par le guide. En bas, coupe les messages automatiques d'un bien.
5. Saisis une réservation directe (Réservations → Nouvelle saisie) avec un téléphone : sa page montre « Messages au voyageur » (confirmation, J-3, J-1…) avec leurs dates ; change ses dates puis annule-la : les messages suivent.
6. **Synchronisation → Déposer un e-mail** : colle un e-mail « Nouveau message de … » d'Airbnb avec un code de réservation existant, ou un e-mail d'un voyageur : il arrive dans la Messagerie (les e-mails de réservation, eux, restent dans Synchronisation).
7. Pour que les messages automatiques partent à leur heure, le traitement en arrière-plan doit tourner : `pnpm worker` (ou `pnpm worker --job=auto-messages` pour un passage tout de suite).
8. Connecte-toi avec `agent1@demo.sigma.test` : la Messagerie n'apparaît pas (associés seulement en V1).

### Tester le tableau de bord

1. Connecte-toi avec `amine@demo.sigma.test` : la page **Tableau de bord** commence par les **Indicateurs** du mois en cours (toutes les nuits du mois, celles à venir comprises) : taux d'occupation, prix moyen par nuit (ADR), revenu par nuit disponible (RevPAR) et revenu d'hébergement (hors ménage et hors taxe de séjour).
2. Sous les chiffres, la note explique le calcul : les nuits **bloquées par les propriétaires** sont retirées des nuits disponibles ; les nuits vendues sans montant (réservation iCal pas encore complétée dans Finances) comptent dans l'occupation mais pas dans le revenu.
3. **Chiffre d'affaires par source** : Directe, Airbnb, Booking.com, Agoda, Trip.com (les autres plateformes s'ajoutent quand elles ont des séjours) avec nuits, revenu, part, prix moyen et frais de plateformes. **Par bien** : occupation, revenu, ADR et RevPAR de chaque logement. **Avis** : note moyenne et répartition des avis de la période, ou « Aucun avis sur la période ».
4. Change la **période** : « Le mois dernier », « Les 30 derniers jours », « Depuis le 1er janvier », puis « Dates choisies » avec deux dates (affichées en JJ/MM/AAAA). Mets une date de fin avant la date de début : un message s'affiche et le mois en cours revient.
5. Choisis un **bien** : les chiffres ne portent plus que sur lui.
6. Vérifie un séjour à cheval sur deux mois : saisis une réservation directe du 30 au 2 du mois suivant (Réservations → Nouvelle saisie), puis compare « Dates choisies » sur chacun des deux mois : 2 nuits d'un côté, 1 de l'autre, le revenu partagé de même.
7. Plus bas, les **alertes** (tous les biens) : autorisations 80-14 expirées ou qui expirent sous 60 jours, pannes, **ménages en retard** (créneau passé, ménage pas fait, avec la prochaine arrivée), synchronisation des calendriers, **messages à envoyer**.
8. Connecte-toi avec `agent1@demo.sigma.test` : son tableau de bord n'a ni indicateurs, ni montants, ni ces alertes réservées aux associés.

### Tester l'enregistrement en ligne

Le voyageur remplit avant d'arriver ce que l'équipe saisissait au check-in : une fiche de police par voyageur, la photo de chaque pièce d'identité, son heure d'arrivée, et il signe le règlement intérieur. Il n'a pas de compte : c'est une page de son lien de guide d'accueil (`/guide/<lien>/enregistrement`), envoyée avec le message automatique **J-3** (`{lien_enregistrement}`). Rien n'est définitif tant que l'équipe n'a pas validé. La démo contient un enregistrement **commencé** sur le séjour à venir (voyageuse fictive « DEMO-VOYAGEUR Charlie », en anglais, arrivée vers 18:30).

1. Ouvre `http://localhost:3000/guide/demo-guide-upcoming-stay-000000000000000000` (de préférence sur un téléphone, ou en mode téléphone du navigateur) : en haut, la section **Online check-in** « Started, not sent yet ». « See my check-in ».
2. La page montre la notice sur les données personnelles (DGSN, taxe de séjour, durée de conservation ; **texte provisoire à valider par l'avocat**), Charlie déjà enregistrée sans photo (« Photo of the document missing »). Change de langue avec `?lang=fr` ou `?lang=es` : tout suit, y compris les noms de pays.
3. « Take a photo of the document » : sur un téléphone l'appareil photo s'ouvre ; choisis une photo (JPEG, PNG ou WebP, 5 Mo au plus ; un PDF est refusé). « Add a traveller » pour le second adulte de la réservation (le formulaire refuse un pays inconnu, une date impossible, plus de voyageurs que la réservation n'en prévoit ; un mineur se rattache à un adulte et n'a pas besoin de pièce).
4. En bas : heure d'arrivée, règlement intérieur (le texte du guide dans la langue du voyageur), case « I have read and accept… », nom complet, « Send my check-in ». Sans la case, sans la photo d'un adulte ou avec un adulte manquant, un message dit quoi compléter.
5. Côté équipe (`amine@demo.sigma.test`) : **Déclarations** affiche « Enregistrements en ligne à vérifier » ; la page du séjour montre la carte **Enregistrement en ligne** (statut **Reçu — à vérifier**, heure d'arrivée, règlement signé : nom tapé, empreinte de l'adresse IP, navigateur, texte et empreinte SHA-256 du texte signé) et chaque fiche « Reçue en ligne — à vérifier ». Ouvre la photo de la pièce, corrige une fiche si besoin.
6. Essaie « Marquer comme déclaré », l'export CSV ou « Clôturer » la taxe : refusés ou sans ces fiches tant que l'enregistrement n'est pas validé. « Valider l'enregistrement » : statut **Validé**, les fiches deviennent déclarables et exportables. Recharge la page du voyageur : elle est verrouillée (« checked by the team »).
7. La page de la réservation montre le statut (non commencé / en cours / reçu / validé) et l'heure d'arrivée ; dans **Opérations** et **Mes tâches**, la tâche d'accueil indique « Arrivée prévue vers 18:30 ». L'agent de l'accueil (`agent1@demo.sigma.test`, tâche d'aujourd'hui ou demain) peut aussi valider depuis « Saisir les voyageurs », sans voir la signature ni les photos.
8. Après la date d'arrivée, la page du voyageur est fermée (« Online check-in is closed ») ; un lien révoqué ou faux donne « Guide introuvable ».

### Tester les ventes au bon moment

Sigma propose automatiquement des services au bon moment du séjour : avec le message automatique de ce moment (un lien vers le guide, le service déjà choisi) et dans le guide tant que le moment dure. **Aucun service extérieur n'est appelé.** Les arrivées anticipées et départs tardifs ne sont proposés que si le planning de ménage le permet.

1. Connecte-toi avec `amine@demo.sigma.test`, **Conciergerie → Ventes au bon moment** : pour chaque moment (à la réservation, J-3, J-1, jour de l'arrivée, milieu de séjour, jour du départ), la case et les services proposés. La démo : transfert à la réservation, « Arrivée anticipée (1 h plus tôt) » la veille, excursions et « Départ tardif (2 h plus tard) » à l'arrivée, hammam et chef au milieu du séjour. Plus bas, le **temps de préparation** entre deux séjours (180 minutes, à confirmer avec l'équipe de ménage) et les biens concernés (décoche un bien : plus aucune proposition pour ses voyageurs).
2. Ouvre le guide du séjour en cours (lien ci-dessus) : en haut « Pour vous en ce moment », et dans **Services** les propositions du moment avec « Réserver » (le formulaire du service s'ouvre). Ajoute à l'adresse `?service=svc_demo_hammam&offre=arrivee` : le formulaire du hammam s'ouvre directement — c'est le lien qu'envoie le message.
3. Saisis une réservation directe (Réservations → Nouvelle saisie) avec un téléphone : dans **Messagerie → À envoyer**, « Préparer maintenant » sur sa confirmation : le message se termine par « la conciergerie vous propose : » avec le transfert, son prix et son lien.
4. **Arrivée anticipée et ménage** : saisis deux réservations qui se suivent sur le même bien (la première part le jour où la seconde arrive). Dans le guide de la seconde, Services liste « Arrivée anticipée (1 h plus tôt) » : « Arrivée le … à partir de 14:00 » (départ 11:00 + 3 h de préparation) ; la veille de l'arrivée, elle apparaît aussi dans « Pour vous en ce moment » et dans le message J-1. Si le voyageur de la première demande un départ tardif (dans son guide), l'arrivée anticipée de la seconde n'est plus proposée, et inversement. Dans Opérations, avance l'heure du linge : une arrivée plus tôt devient possible.
5. **Demandes de services** : une demande d'arrivée anticipée indique « Arrivée anticipée à 14:00 », si le planning le permet toujours, et « Ventes au bon moment · … » quand elle vient d'une proposition. Transmets-la puis « Confirmer » : dans Opérations, l'accueil passe à 14:00 et le linge doit être fini à 14:00 ; le guide affiche les codes dès 14:00.
6. La page **Ventes au bon moment** et le **tableau de bord** montrent la conversion : propositions envoyées, suivies d'une demande, taux, chiffre d'affaires et marge des demandes confirmées.

### Tester les avis

1. Ouvre le guide du séjour terminé hier (lien ci-dessus, en espagnol) : la section **Su opinión** ; choisis une note, un commentaire, « Enviar mi opinión ». Recharge : ton avis s'affiche, le formulaire a disparu (un seul avis par séjour). Le message automatique J+1 contient ce lien (`{lien_avis}`).
2. Avec `amine@demo.sigma.test`, **Avis** : l'avis du guide, et deux avis de plateformes saisis à la main (démo). Filtre par source, par bien, « Sans réponse ». « Répondre » → choisis un modèle (positif, mitigé, négatif, remerciement) : le texte se remplit dans la langue de l'avis avec le prénom ; corrige-le et enregistre. Recharge le guide du voyageur : la réponse de l'équipe s'affiche. Le bouton « Brouillon par IA » est désactivé (fournisseur d'IA à choisir).
3. **Saisir un avis d'une plateforme** : plateforme, logement, note, date, texte ; le code de réservation (facultatif) le rattache au séjour. Un code inconnu ou une date future sont refusés.
4. Le **tableau de bord** : le bloc Avis compte toutes les sources, avec la répartition par source et « avis sans réponse ». Les avis du guide et des plateformes ne sont **pas publiés** sur le site.

### Tester la liste des voyageurs signalés

1. Avec `amine@demo.sigma.test`, **Voyageurs signalés** : la notice loi 09-08 (**texte provisoire à valider par l'avocat**), l'inscription de démonstration (« Règlement intérieur non respecté ») et son séjour. Clique sur le séjour : la page de la réservation montre « Voyageur signalé ».
2. Saisis une réservation directe avec le téléphone **+34 600 000 077** (ou tapé autrement : `0034 600 000 077`) : sa page affiche l'avertissement, et le tableau de bord « Arrivées de voyageurs signalés ». Un numéro marocain se reconnaît aussi sous ses deux formes (`06 12 34 56 78` = `+212 6 12 34 56 78`).
3. Sur une réservation, « Signaler ce voyageur » : motif, date du fait, note factuelle, case de confirmation. Une réservation sans e-mail ni téléphone est refusée.
4. **Droit à l'effacement** : tape l'e-mail `sofia-avis@demo.sigma.test` → les inscriptions de ce voyageur sont supprimées. **Conservation** : 730 jours par défaut (provisoire), effacement automatique chaque nuit.
5. Connecte-toi avec `agent1@demo.sigma.test` : la page n'existe pas pour lui, et la réservation n'affiche ni l'avertissement ni le formulaire.

### Tester la qualité et les mandats

1. Avec `amine@demo.sigma.test`, **Qualité** : les alertes (score en baisse de 82 à 68 sur un logement de Hassan Benjelloun, savon à réapprovisionner, maintenance de la climatisation dans 5 jours, dépense de 1 500 MAD en attente du propriétaire), le score de chaque logement, la liste des mandats (un en gestion à distance à 15 % avec annonces au nom du propriétaire) et les **Paramètres** (commissions par défaut 20 % / 15 %, préavis, seuils d'alerte).
2. Ouvre la fiche qualité du logement de Hassan : mandat (change le type : la commission du bien suit), conformité et **certificat PDF**, pièces (ajoute une photo de référence), plans de maintenance, stocks.
3. **Inspections** : commence une inspection de ce logement, prends chaque pièce en photo, conforme ou non, puis « Terminer » (refusé tant qu'une pièce n'a pas de photo ou de verdict). Dans **Qualité**, « Tirer au sort un contrôle » ouvre une inspection d'un logement nettoyé ces 7 derniers jours. Avec `agent1@demo.sigma.test` : Inspections et Stocks sont visibles, Qualité ne l'est pas ; un agent ne voit que ses inspections.
4. **Stocks** : compte un article sous son minimum → « à réapprovisionner » et une tâche « Réapprovisionner : … » dans Opérations (une seule).
5. Avec `hassan.benjelloun@demo.sigma.test`, **Mandat** : la dépense en attente → Valider (elle passe au journal) ou Refuser (elle reste en brouillon chez l'équipe). Règle ton seuil, ta résidence et ton compte (seuls les 4 derniers caractères s'affichent ensuite). « Résilier le mandat » : tape RÉSILIER ; la date de fin = aujourd'hui + préavis, l'équipe est prévenue. Pour revenir en arrière : l'associé « Annuler la résiliation » sur la fiche qualité.
6. **Documents** (coffre-fort) : mandats, autorisations, assurances, relevés, certificats ; ajoute une attestation d'assurance avec sa date de validité → le certificat de conformité passe « Assurance : conforme ».
7. Relevé d'un propriétaire **non résident** (démo : Karim Alaoui, France) : section « Transfert des revenus — Office des changes, format à valider avec la banque ». Son logement en gestion à distance « au nom du propriétaire » : le relevé déduit ce qu'il a encaissé.
8. **Offre propriétaires fondateurs (taux de lancement)** : sur la fiche qualité d'un logement en mandat, saisis « Taux de lancement (%) » (ex. 15) et « Dernier jour au taux de lancement » (ex. dans 3 mois), puis Enregistrer : la ligne du mandat affiche « offre de lancement : 15 % jusqu'au JJ/MM/AAAA inclus, puis 20 % ». Les deux champs vont ensemble ; le taux ne peut pas dépasser la commission du mandat ni la date précéder le début du mandat. Saisis ensuite une réservation directe à cheval sur cette date : dans sa carte **Répartition financière**, la commission indique « N nuit(s) au taux de lancement de 15 %, les autres à 20 % ». Règle : **nuit par nuit** — chaque nuit jusqu'à la date incluse est au taux de lancement, les suivantes au taux normal (si Finances → Paramètres rattache les revenus au mois du départ, c'est la date de départ qui décide pour tout le séjour). Les réservations déjà réparties gardent leurs conditions (bouton « Réappliquer les conditions du bien ») ; un mois clôturé et un relevé déjà émis ne changent jamais. Côté propriétaire : **Mandat** affiche l'offre, et le relevé (page et PDF) indique sous le logement « Offre de lancement : commission de 15 % jusqu'au … inclus, puis 20 % » et, par séjour, le nombre de nuits au taux de lancement.
9. **Seuil de validation par défaut** : **Qualité → Paramètres**, champ « Accord du propriétaire : dépenses refacturées au-dessus de (MAD) » — 500 MAD dans la démo. Crée une dépense refacturée de 600 MAD sur le logement d'un propriétaire qui n'a pas réglé son seuil (tous sauf Hassan Benjelloun, 1 000 MAD) → « Valider » la met **en attente du propriétaire** ; à 500 MAD ou moins elle passe au journal. Le seuil que le propriétaire règle lui-même (Espace propriétaire → Mandat) l'emporte toujours ; son champ vide = le seuil par défaut ; paramètre vide = jamais demandé.

### Tester la gestion des revenus

1. Avec `amine@demo.sigma.test`, **Revenus** : chaque logement avec son prix de base, son prix plancher et plafond, son mode et ses suggestions à valider (démo : deux logements en « Suggestions à valider », un en « Automatique » à 10 % par jour ; les autres « À configurer »).
2. Ouvre un logement « Suggestions à valider », **Recalculer les suggestions** : une ligne par nuit libre des 180 prochains jours dont le prix change, avec le prix actuel, le prix suggéré, l'écart et les **raisons** (événement, remplissage élevé ou faible, dernière minute, réservation lointaine, nuit isolée entre deux réservations avec séjour minimum réduit, plancher ou plafond). Aucun prix ne descend sous le plancher ni ne dépasse le plafond.
3. Coche quelques nuits → **Accepter la sélection** : le prix de ces nuits change partout (fiche logement, réservation, **Prix → Calendrier des prix** « Gestion des revenus ») et **Synchronisation → Prix à reporter** affiche « Prix par nuit » pour chaque plateforme connectée. **Refuser la sélection** : la suggestion n'est plus proposée. **Tout accepter** : toutes d'un coup.
4. **Historique des prix** : chaque modification (qui, quand, avant → après) ; **Annuler** remet les prix d'avant (refusé si la nuit a changé depuis).
5. Passe un logement en **Automatique** (variation maximale par jour, par exemple 10 %) puis, sur la page Revenus, **Appliquer le mode automatique maintenant** : les prix bougent d'au plus 10 % vers la suggestion ; un second clic le même jour ne change rien (le serveur le fait chaque matin à 5 h 40).
6. **Calendrier des événements** : la liste provisoire 2027 (vacances françaises, espagnoles et belges, Ramadan et Aïds **à vérifier**, festivals, emplacements Coupe du monde 2030) ; modifie un pourcentage ou passe-le en montant fixe, ajoute un événement, supprime-le. **Paramètres de l'agence** (en bas de Revenus) : seuils et ajustements, puis Recalculer.
7. **Rapport mensuel** (bas de la page du logement) : remplissage, prix moyen, revenu par nuit disponible des 6 derniers mois, comparé au mois précédent et au même mois de l'an dernier, avec le nombre de suggestions acceptées.
8. Avec `agent1@demo.sigma.test` : Revenus n'existe pas.

### Tester l'IA

L'IA (fournisseur DeepSeek) a besoin de la clé **`DEEPSEEK_API_KEY`** sur le serveur (fournie par les associés, jamais dans le dépôt). **Sans elle, tout affiche « IA non configurée »** et rien n'est envoyé : c'est le cas normal tant que l'autorisation CNDP n'est pas obtenue (transfert vers la Chine, `docs/CNDP.md`). Pour un essai sans clé ni envoi, le serveur peut tourner avec `AI_PROVIDER=mock` : réponses simulées « [Simulation] », jamais avec de vraies données.

1. Avec `amine@demo.sigma.test`, **Paramètres → Intelligence artificielle** : bandeau « IA non configurée » (sans clé) ; lis la **notice de transfert de données**, coche « J'ai lu la notice », active une ou plusieurs fonctions, règle les **quotas** (requêtes et jetons par mois) et le **modèle** (par défaut `deepseek-chat`), **Enregistrer**. Sans la notice cochée, aucune fonction ne s'active.
2. **Biens → un logement → Textes (IA)** : « Traduire le texte français » ou « Rédiger un nouveau texte », choisis les langues (français, anglais, espagnol, arabe, chinois, coréen, japonais), **Proposer les textes** : un brouillon par langue, à relire. Modifie-le, **Accepter** (en français il remplace le titre et la description de la fiche ; sinon il devient le texte validé de la langue) ou **Rejeter**. Un texte qui garde un marqueur [ADRESSE_1]… ne peut pas être accepté.
3. **Messagerie → une conversation** : sous un message, **Traduction → Traduire par IA** (le texte part sans nom, téléphone, e-mail, adresse ni code ; la traduction les remet). Sous un message du voyageur (« la climatisation ne marche pas »), **Proposer une panne (IA)** : vérifie le logement, le titre, la catégorie, la priorité, puis **Créer la panne** (jamais automatique).
4. **Avis → Répondre → Brouillon par IA** : un brouillon dans la langue de l'avis remplit le champ ; relis, modifie, **Enregistrer la réponse** (rien n'est publié sans toi).
5. **Résumé quotidien** : active-le (et « par e-mail » si un fournisseur d'e-mail est branché) ; le serveur l'écrit chaque matin à 6 h 50 à partir des chiffres (arrivées, départs, pannes, alertes, chiffres du jour — aucun nom de voyageur) ; il s'affiche en haut du **Tableau de bord** des associés, avec « Écrire le résumé maintenant ».
6. De retour dans **Paramètres → IA** : l'utilisation du mois (requêtes, jetons, **coût réel** en dollars), par fonction, et le **journal** des 30 dernières demandes (qui, quoi, résultat, jetons, coût, nombre de valeurs masquées ; jamais les textes). Mets le quota de requêtes à la valeur déjà utilisée : la demande suivante est refusée (« Quota d'IA du mois atteint »).
7. Avec `agent1@demo.sigma.test` : ni Paramètres, ni Textes (IA), ni Messagerie, ni Avis.

### Tester le portail partenaires (V2)

Premier lot de la V2 (V2-2). Le partenaire (loueur de voitures, guide, chef, transporteur, hammam…) a son propre espace, **/partenaire**, en français, arabe (de droite à gauche), anglais et espagnol. Compte de démonstration : `hammam-partenaire@demo.sigma.test`, mot de passe `sigma-demo-2026` (partenaire « Hammam des Jardins (démo) »). Après `git pull` : `pnpm db:deploy`, puis `pnpm db:seed` (le compte est créé par le seed).

1. Connecte-toi avec `hammam-partenaire@demo.sigma.test` : tu arrives sur **/partenaire**. En « À réaliser », le hammam de la démo (séjour en cours, aujourd'hui à 18:00). Ouvre-le : date, heure, **lieu de rendez-vous** (adresse du logement), nombre de personnes, options, **prénom** du client, sa note, **ton montant** (prix partenaire). Jamais : le prix de vente, la marge, le nom complet, l'e-mail ou le téléphone du client, ni les demandes des autres partenaires. Clique sur **ع** (arabe, de droite à gauche), **EN**, **ES**.
2. Dans un autre navigateur (ou fenêtre privée), un voyageur demande un **hammam** depuis le guide du séjour en cours (http://localhost:3000/guide/demo-guide-current-stay-0000000000000000000), pour demain.
3. Avec `amine@demo.sigma.test`, **Conciergerie → Demandes** : ouvre la demande. Le cadre **Espace partenaire** propose « **Transmettre via l'espace partenaire** » (les accès du partenaire sont prévenus par e-mail si un fournisseur d'e-mail est branché ; sinon rien ne part, la demande apparaît quand même dans son espace). Les boutons WhatsApp / e-mail habituels restent possibles. Case « Montrer le téléphone du voyageur au partenaire » : décochée par défaut (Sigma reste le seul interlocuteur du voyageur).
4. Retour sur l'espace partenaire : la demande est dans « À répondre ». **Accepter la demande** (elle devient « Confirmée » côté équipe), ou **Refuser la demande** avec une raison (visible par l'équipe sur la demande). Une demande sur devis sans prix ne peut pas être acceptée tant que l'équipe n'a pas fixé le prix.
5. Une fois acceptée : **Confirmer : prestation réalisée**. Côté équipe, la demande passe « Réalisée » (sa marge et le coût partenaire vont au journal financier, comme quand l'associé la marque réalisée) ; le **Journal** de la demande et l'**Activité du partenaire** (sur sa fiche) montrent qui a accepté, refusé, confirmé, et quand.
6. Espace partenaire → **Relevés** : un relevé par mois de prestation (prestations réalisées, montant de chacune, total, payé, reste dû), **Télécharger le PDF**. L'accueil affiche le « Restant dû ».
7. Avec Amine, **Conciergerie → Partenaires et services → Hammam des Jardins (démo)**, cadre **Espace partenaire** : les accès (dernière connexion, « Retirer l'accès »), **Inviter un accès** (e-mail : lien personnel valable 7 jours, à copier ou partager sur WhatsApp ; c'est le même parcours que les invitations d'Utilisateurs, mais avec le rôle partenaire), les invitations en cours (Renvoyer, Révoquer), et **Prestations réalisées et montants dus** par mois avec « **Marquer le mois payé** » (le partenaire voit alors « Payé le … »). Sur une demande réalisée, « Marquer payé au partenaire » fait la même chose pour une seule demande.
8. Isolation : un partenaire n'ouvre ni /admin ni /proprietaire (« Page introuvable ») ; l'adresse d'une demande d'un autre partenaire affiche « Demande introuvable ». La double authentification est facultative (Espace partenaire → Sécurité), comme pour les propriétaires.

Langues : les e-mails envoyés aux accès d'un partenaire (nouvelle demande, intervention confiée) et le PDF de son relevé suivent la langue qu'il a choisie dans son espace (français, arabe, anglais, espagnol ; le PDF arabe se lit de droite à gauche).

Limites de ce lot : le règlement des partenaires est seulement **marqué** payé (qui, quand) ; il n'y a pas de registre de virements aux partenaires ni d'écriture de décaissement au journal (le coût partenaire y est déjà depuis la réalisation). Le message WhatsApp / e-mail prérempli de la V1 contient toujours le téléphone du voyageur (envoi manuel par l'associé) ; seul l'espace partenaire le masque par défaut. Les e-mails aux partenaires sont en français.

### Tester le syndic (V2)

Lot V2-5. Règles de calcul et paramètres à faire valider : `docs/SYNDIC.md`. Après `git pull` : `pnpm db:deploy`, puis `pnpm db:seed`. La copropriété de démonstration **« Résidence Les Jardins de l'Hivernage (démo) »** est fictive : 2 bâtiments, 12 lots, 11 copropriétaires, budget de l'année voté, premier appel émis il y a 60 jours (échéance dépassée), paiements (Hassan Idrissi n'a rien payé, Rania Benjelloun la moitié), une facture à payer, un ticket « Éclairage du parking » en cours, une AG convoquée dans 3 semaines avec vote ouvert. Comptes copropriétaires : `coproprietaire@demo.sigma.test` (Nadia, conseil syndical) et `coproprietaire2@demo.sigma.test` (Karim), mot de passe `sigma-demo-2026`.

1. Avec `amine@demo.sigma.test`, menu **Syndic** : la liste des copropriétés (taux d'encaissement, retards, tickets ouverts, prochaine AG). Ouvre la résidence. **Vue d'ensemble** : indicateurs, solde par lot, vérifications (clés complètes, quotes-parts).
2. **Lots et tantièmes** : bâtiments, clés (« Charges générales » 1000, « Ascenseur bâtiment A » 1000), saisie des tantièmes par lot (essaie une somme fausse : la clé s'affiche en rouge et bloque budget et appels), ajout d'un lot, propriétaires d'un lot avec quotes-parts (B04 : deux propriétaires à 50 %).
3. **Copropriétaires** : conseil syndical (nommer / retirer), « **Donner accès à l'espace copropriétaire** » (invitation : lien à copier ou à partager sur WhatsApp, comme dans Utilisateurs ; si un compte copropriétaire existe déjà avec cette adresse, la copropriété est ajoutée à son espace).
4. **Budget** : lignes par catégorie et par clé, réalisé (factures), fonds de travaux. Budget voté : bouton **Émettre T2 …** (appel provisionnel du 2e trimestre). Quand les 4 appels sont émis : **Clôturer l'exercice** calcule la régularisation (réel − provisions) et l'émet.
5. **Appels** : liste et détail par lot et copropriétaire (charges, fonds de travaux, réglé, reste) ; **appel exceptionnel** sur une clé (par ex. travaux votés).
6. **Encaissements** : comptes des copropriétaires ; **Enregistrer un paiement** (virement, chèque, espèces — pas de paiement en ligne) : il règle l'appel le plus ancien d'abord ; un compte → **Annuler ce paiement** (motif obligatoire). **Envoyer les relances dues** (délais 15 / 45 / 90 jours par défaut) et lettre PDF de chaque relance.
7. **Factures** : ajoute une facture avec un PDF ou une photo, rattache-la à une ligne du budget, marque-la payée. Elle apparaît côté copropriétaires (Dépenses).
8. **Tickets** (et menu **Parties communes**) : crée un ticket, change le statut, affecte un agent (`agent1@demo.sigma.test` le voit dans Parties communes) et un prestataire, commente.
9. **Assemblées** : prépare une AG (date, lieu ou visio), ajoute des résolutions (clé, majorité, seuils), joins un document, **Convoquer** (fenêtre de vote ; refusé si l'AG est à moins de 15 jours — paramètre) : chaque copropriétaire reçoit la convocation PDF par e-mail si un fournisseur est branché. Sur l'AG de démo : participation en direct, **Clore le vote et calculer les résultats**, puis **Procès-verbal (PDF)**.
10. **Paramètres** : chaque valeur porte la mention « à faire valider par un juriste ».
11. Dans un autre navigateur, `coproprietaire@demo.sigma.test` arrive sur **/copropriete/…** : solde, lots, budget prévu / dépensé, impayés (totaux ; comme membre du conseil, Nadia voit les noms), tickets, AG. **Mon compte** : appels, paiements, relances. **Tickets** : signale un problème avec une photo. **Assemblées** : vote pour chacun de ses lots (définitif). Change la langue : **ع** (arabe, de droite à gauche), **EN**, **ES**.
12. Avec `coproprietaire2@demo.sigma.test` (Karim, pas au conseil) : les impayés n'affichent que des totaux. Isolation : /admin, /proprietaire et l'adresse d'une autre copropriété donnent « Page introuvable ».

13. **Pouvoirs (procurations)** — l'« Assemblée générale extraordinaire … (pouvoirs) » de la démo est convoquée, vote ouvert. Avec Nadia (`coproprietaire@demo.sigma.test`) → Assemblées → cette AG → cadre **Pouvoirs** : pour le lot A01, « donner pouvoir à » Karim Bennani → **Donner le pouvoir**. Elle ne peut plus voter pour A01 (seulement pour P01) ; **Révoquer** reste possible tant que le lot n'a pas voté. Avec Karim (`coproprietaire2@…`), la même AG : une ligne « Lot A01 — pouvoir de Nadia… » → il vote. Nadia voit « Vote exprimé par votre mandataire » et ne peut plus révoquer. Avec Amine, sur l'AG : cadre **Pouvoirs** (lot, mandant, mandataire, votes), « dont 1 lot(s) par pouvoir » dans la participation ; **Enregistrer le pouvoir** pour un pouvoir reçu sur papier (mandataire copropriétaire, ou **personne nommée** dont l'associé saisit ensuite les votes) ; la limite par mandataire se règle dans **Paramètres** (« Pouvoirs : nombre de copropriétaires au plus par mandataire », défaut 3, **à faire valider par un juriste**) — au-delà, le pouvoir est refusé. Après clôture, le **procès-verbal** liste les pouvoirs.
14. **Vente d'un lot en cours d'année** — Lots et tantièmes → un lot → Modifier → **Vente du lot** : date de la vente (premier jour de l'acquéreur) et acquéreur(s). L'ancien propriétaire passe dans « Anciens propriétaires ». Émets ensuite un appel : il va à l'acquéreur (un appel daté d'avant la vente irait au vendeur). À la **clôture de l'exercice**, la régularisation du lot est partagée entre vendeur et acquéreur **au prorata des jours** (règle à faire valider, `docs/SYNDIC.md` § 2).
15. **Export comptable** — Budget → **Export comptable AAAA (CSV)** : appels (par lot, copropriétaire et clé), encaissements, factures de l'exercice ; s'ouvre dans Excel. C'est la comptabilité de la copropriété seulement (rien du journal de Sigma, et inversement).
16. **Langues des documents** — onglet Copropriétaires → Modifier → **Langue des documents** (français, arabe, anglais, espagnol) : convocation, avis d'appel et relance partent dans cette langue (ou dans celle que le copropriétaire a choisie dans son espace). En arabe, l'e-mail est en arabe et le PDF reste en français.

Limites de ce lot : pas de paiement en ligne des charges ; les textes arabes des PDF sont à faire relire par un arabophone ; la règle de prorata en cas de vente et la limite des pouvoirs sont des conventions à faire valider par un juriste ; **un compte = un rôle** : un copropriétaire qui est aussi propriétaire d'un logement géré (ou membre de l'équipe) utilise une autre adresse e-mail pour son espace copropriétaire.

### Tester les services aux résidents (V2)

Lot V2-6. Les résidents sont les copropriétaires des copropriétés gérées (comptes de l'espace copropriétaire). Après `git pull` : `pnpm db:deploy`, puis `pnpm db:seed`. Le catalogue de démonstration est fictif (chaque nom porte « (démo) », les prix sont des **prix de démonstration**) : quatre types de maintenance sur devis (chaudière, climatisation, plomberie, électricité), bonbonnes de gaz 12 kg (60 MAD) et 3 kg (20 MAD), ménage 2 h (200 MAD) et 4 h (380 MAD), suivi à distance 2 visites par mois (250 MAD la visite). Pour Nadia (`coproprietaire@demo.sigma.test`, lot A01) : une demande de maintenance reçue, un devis en attente de réponse, une livraison de gaz planifiée, un ménage fait et payé, une intervention confiée au partenaire fictif « Clim & Plomberie Atlas (démo) », et un suivi à distance avec un rapport de visite passé et la prochaine visite planifiée.

1. Dans un navigateur, `coproprietaire@demo.sigma.test` → onglet **Services** : « Mes demandes », puis **Demander une intervention** (type, objet, description, photos), **Commander du gaz** (bonbonne, quantité, date et créneau ; paiement à la livraison), **Réserver un ménage** (formule, date, créneau), **Suivi à distance** (formule, consignes). Une date trop proche (moins de 24 h, paramètre) est refusée.
2. Avec `amine@demo.sigma.test`, menu **Services résidents** : la liste avec ses filtres (statut, service, copropriété), le montant et la **marge** de chaque demande. Ouvre la nouvelle demande : **Nouveau devis** (désignation, quantité, prix unitaire, coût unitaire — le coût n'est jamais montré au résident), validité (15 jours par défaut), message ; **Envoyer le devis**.
3. Côté résident, ouvre la demande : le devis (lignes et total, sans coût ni marge) → **Accepter le devis** (ou Refuser).
4. Côté associé : **Planifier** (jour, heures) avec un membre de l'équipe (Youssef) — une tâche apparaît dans Opérations et dans **Mes tâches** de `agent1@demo.sigma.test` (nom et téléphone du résident, adresse de la résidence et lot) — **ou** avec un partenaire : il voit l'intervention dans son espace (**/partenaire**, section « Interventions chez des résidents ») avec son prix (le coût du devis), sans le montant facturé, la marge ni les coordonnées du résident, et la confirme réalisée avec au moins une photo.
5. L'agent commence la tâche, coche la check-list, ajoute les photos demandées, termine : la demande passe **Réalisée**, elle est comptabilisée dans le journal de **Finances** (type « Services aux résidents » : marge et coût, sans bien ni propriétaire), et le résident reçoit un e-mail avec le **rapport PDF** (si un fournisseur e-mail est branché).
6. Côté résident : la demande réalisée montre les points contrôlés, les observations, les photos et le **Rapport (PDF)**. Le suivi à distance liste les **rapports de visite** (celui de la démo date de 6 jours).
7. Côté associé : **Paiement du résident** (espèces, carte, virement — pas de paiement en ligne), notes, annulation avec motif. Onglet **Suivis à distance** : créer un suivi pour un copropriétaire, l'arrêter, **Planifier les visites dues** (le worker le fait chaque matin à 6 h 35). Onglet **Catalogue et paramètres** : services, prix, coûts, durées, visites par mois, check-lists (« [photo] » en fin de ligne pour exiger une photo), délai de prévenance (24 h), annulation en ligne jusqu'à 24 h avant, validité des devis (15 jours), créneaux (09:00-12:00, 14:00-18:00).
8. Langues : espace copropriétaire en **ع** (arabe, de droite à gauche), EN, ES ; espace équipe en arabe et anglais (Langue).
9. Séparation : ces services sont facturés par l'organisation au résident ; rien n'apparaît dans les comptes de la copropriété (appels, encaissements, factures, budget) ni dans les relevés des propriétaires. Isolation : `coproprietaire2@demo.sigma.test` (Karim) ne voit aucune demande de Nadia (« Demande introuvable »).

10. **Propriétaires des logements gérés** — avec `nadia.elfassi@demo.sigma.test` (espace propriétaire) → onglet **Services** : « Demander une intervention », « Commander du gaz », « Réserver un ménage » pour un de ses logements ; mêmes devis, suivi et rapport que pour un résident. Avec Amine → **Services résidents** (filtre « Demandeur : propriétaires de logements gérés ») → la demande porte l'étiquette **Propriétaire** et un cadre **Règlement** : *Paiement direct* ou **Déduire du prochain relevé du propriétaire**. Dans ce cas, quand la prestation est réalisée, son prix devient une **dépense refacturée** du logement (Finances → Dépenses) : validée tout de suite, ou — au-dessus du seuil de validation du propriétaire (Mandat) — en attente de son accord dans son espace ; validée, elle est déduite du net du mois et figure sur son relevé. S'il refuse, repasse en paiement direct. La marge du service reste comptée à part (« Services aux résidents »).
11. **Relevés partenaires** — une intervention chez un résident ou un propriétaire faite par un partenaire figure dans son relevé du mois (espace partenaire → Relevés, et PDF) avec son montant, et dans son « Restant dû » ; « Marquer le mois payé » (fiche du partenaire) la marque payée avec les prestations de conciergerie.

Limites de ce lot : le suivi à distance reste réservé aux copropriétaires (un logement géré est déjà visité par l'équipe) ; le paiement en ligne d'un service depuis l'espace propriétaire n'est pas proposé (paiement direct enregistré par l'équipe, ou déduction du relevé) ; le rapport PDF est dans la langue de la demande (français pour l'arabe) et les e-mails à l'équipe sont en français ; une visite de suivi suit le premier créneau de l'organisation.

### Tester le prix dynamique avancé (V2)

Lot V2-4. Après `git pull` : `pnpm db:deploy` (migrations `20261209090000_dynamic_pricing_direct_site` et `…090100_…_rules`).

1. **Journal des prix** : avec `amine@demo.sigma.test`, **Revenus → Journal des prix**. Chaque changement de prix y est : prix par nuit (suggestions acceptées, mode automatique, saisie à la main, outil externe), prix de base d'un logement (**Biens → Modifier**, nouveau champ « Raison du changement de prix »), saison ou événement (**Prix**, même champ). Filtres par logement, objet et origine ; pour chacun : avant → après, qui (ou « mode automatique », « outil externe (nom) »), quand, raison.
2. **Fixer le prix de nuits à la main** : Revenus → un logement → première et dernière nuit, prix, séjour minimum (facultatif), **raison obligatoire** → « Prix fixé : n nuits modifiées ». Le prix change partout (fiche, demande de réservation, Prix à reporter) ; il reste entre plancher et plafond si le logement est en gestion des revenus.
3. **Annuler** depuis le journal (ou l'historique du logement) : la valeur d'avant revient, par un nouveau changement « Annulation » lui aussi inscrit. Fixe deux prix qui se chevauchent puis annule le premier : refus « Le prix de la nuit du … a été modifié depuis (…) : annulez d'abord cette modification plus récente » ; annule le second, puis le premier : tout revient. Même règle pour le prix de base d'un logement et pour une saison (une saison supprimée revient, une saison créée disparaît).
4. **Données de marché** (Revenus → Données de marché) : importe un fichier CSV (une ligne d'en-tête `quartier;chambres;date;prix;occupe;ref`, puis par exemple `Guéliz;2;2027-03-14;1 200;oui;A1`) de logements comparables issus d'une source autorisée — **Sigma ne collecte jamais rien sur Airbnb, Booking.com ou un autre site**. Les lignes fausses sont listées et ignorées ; réimporter la même ligne la remplace. Le tableau donne la médiane et le remplissage par quartier, chambres et mois. Règle le **poids** (0 % = sans effet, 50 % = à mi-chemin de la médiane), le nombre minimum de comparables et la fenêtre (± jours), puis **Recalculer les suggestions** : la raison « Marché du quartier : médiane … » apparaît, toujours entre plancher et plafond. Le fournisseur payant est **désactivé** (« Aucun fournisseur payant n'est branché »).
5. **Outil de prix externe** (Revenus → Outil de prix externe) : nom de l'outil, **Créer l'adresse d'import** (adresse secrète à copier dans l'outil ; Régénérer / Révoquer), puis **Confier à l'outil** un logement en gestion des revenus. Essai sans outil : `curl -X POST <adresse> -H 'Content-Type: application/json' -d '{"reason":"essai","prices":[{"listingId":"<id>","night":"2027-03-14","priceCents":120000}]}'` → les prix arrivent au journal (« Outil externe (nom) ») ; un prix hors plancher / plafond, une nuit passée ou un séjour minimum sous celui du logement : tout est refusé (422, ligne par ligne). Pour ce logement, Recalculer et le mode automatique ne font plus rien ; **Reprendre dans Sigma** les rétablit.
6. Avec `agent1@demo.sigma.test` : Revenus n'existe pas.

Limites : aucune source de données de marché n'est branchée (choix et coût à décider par les associés ; adaptateur `lib/market/` prêt) ; la raison des suggestions et du journal reste en français.

### Tester le site de réservation directe (V2)

Lot V2-3 (le paiement en ligne : « Tester le paiement en ligne (V2, simulé) » ci-dessus).

1. **Codes promo** : avec `amine@demo.sigma.test`, menu **Site direct → Codes promo** → Nouveau code (par ex. `FIDELE10`, 10 % des nuits, séjour minimum 2 nuits, 50 utilisations, une seule utilisation par voyageur, tous les logements ou seulement certains, dates de validité). Le code s'affiche avec son nombre d'utilisations ; un code déjà utilisé ne peut qu'être désactivé.
2. Dans un autre navigateur, crée un compte voyageur, choisis un logement et des dates → **Demander à réserver** → champ **Code promo** → **Appliquer** : la ligne « Code promo FIDELE10 −… » apparaît dans le détail du prix, le total baisse ; le ménage et la **taxe de séjour** ne changent pas (la remise porte sur les nuits seulement et ne dépasse jamais leur prix). Un code inconnu, expiré, pas encore valable, réservé à d'autres logements, pour un séjour trop court ou déjà utilisé : message clair, dans la langue de la page. **Envoyer la demande** : le serveur recalcule tout ; le total de « Mes séjours » est le total remisé. Une réservation annulée rend son utilisation.
3. **Guide d'accueil envoyé automatiquement** : à la confirmation d'une réservation directe (site, ou saisie d'une réservation directe avec l'e-mail du voyageur), le voyageur reçoit son lien de guide par e-mail, dans la langue de la réservation, **si un fournisseur d'e-mail est branché** (sinon rien ne part ; le lien se partage comme avant depuis la réservation). Jamais de code d'accès dans l'e-mail.
4. **Pages quartiers** : http://localhost:3000/fr/quartiers/hivernage, puis `/en/…`, `/ar/…` : présentation, logements du quartier, autres quartiers ; dans le code source, `hreflang` pour les sept langues et `x-default`. **Site direct → Pages quartiers** : un quartier par lieu où un logement est publié ; « Modifier les textes » (introduction et texte par langue, vos propres mots) ; une langue vide garde la présentation générique.
5. **Référencement** : http://localhost:3000/sitemap.xml (toutes les pages publiques dans les sept langues, avec leurs alternatives) et `/robots.txt` (espace équipe, portails, pages privées et guides exclus). Sur une fiche logement, le code source contient les données structurées (`application/ld+json`, LodgingBusiness / Accommodation : quartier, capacité, prix en MAD, note) — jamais l'adresse.
6. **Disponibilités** : une nuit bloquée par l'import iCal d'une plateforme (Synchronisation) n'est jamais proposée ni réservable sur le site (« Ces dates ne sont plus disponibles »).
7. **Code promo et commission** : Finances → Paramètres → « Commission d'un séjour avec code promo » : *Après la remise* (défaut) ou *Avant la remise*. Les nouvelles répartitions prennent le réglage ; une réservation déjà répartie le prend avec « Réappliquer les conditions du bien ». Exemple : 3 nuits à 1 000 MAD, code −300 MAD, commission 20 % → 540 MAD après la remise, 600 MAD avant (le propriétaire porte alors la remise). **À confirmer avec le comptable.**

Limites : pas de paiement en ligne (V2-1) ; l'e-mail du guide part seulement avec un fournisseur d'e-mail ; textes des pages quartiers à rédiger par l'équipe (sinon présentation générique) ; traductions des nouveaux textes du site à faire relire comme les autres (`docs/I18N_VOYAGEURS.md`).

### Tester le paiement en ligne (V2, simulé)

Lot V2-1, construit avec un prestataire **SIMULÉ** : aucune banque, aucune carte, rien n'est débité. CMI et le lien international ne sont pas branchés (`docs/PAIEMENTS.md`). Après `git pull` : `pnpm db:deploy` (migrations `20261210090000_online_payments` et `…090100_…_rules`), puis démarrer avec `PAYMENTS_PROVIDER=simulated pnpm dev` (sans cette variable, aucun paiement en ligne : tout reste comme en V1). Le worker (`pnpm worker`) gère les pages de paiement expirées et les rappels du solde.

1. **Paramètres** : avec `amine@demo.sigma.test`, menu **Paiements** (bandeau « Prestataire SIMULÉ ») → **Paramètres** : coche « Proposer le paiement en ligne », paiement demandé « Acompte, puis solde », acompte 30 %, solde à J-14, « confirmée seulement une fois le premier paiement accepté », conciergerie et services résidents ; frais du prestataire (ex. 1,8 %), politique par défaut et ses paliers (« 5:100, 1:50 »). En bas, **Règles par logement** : un logement peut demander « Totalité » ou « Aucun », ou suivre une autre politique.
2. **Réserver avec acompte** : dans un autre navigateur, compte voyageur → un logement → **Demander à réserver** : section **Paiement** (acompte maintenant, solde avant le JJ/MM/AAAA, politique d'annulation) → **Payer l'acompte** → page de la banque simulée → **Payer (succès)** → « Paiement accepté », **Télécharger le reçu (PDF)** (numéro RC-000001, puis RC-000002…). « Mes séjours » : payé, reste à payer avant le …, **Payer le solde**, lien du reçu. Une arrivée dans moins de 14 jours demande la totalité.
3. **Refus et abandon** : recommence avec d'autres dates et choisis **Refuser le paiement** (ou **Abandonner**) : « Paiement refusé », aucune réservation.
4. **Dates prises pendant le paiement** : ouvre la page de la banque simulée, puis (dans l'espace équipe) saisis une réservation sur les mêmes dates, et seulement ensuite **Payer (succès)** : la réservation n'est pas créée, le paiement est remboursé intégralement (« Ces dates ont été réservées pendant votre paiement… ») et apparaît dans le Rapprochement.
5. **Annulation par le voyageur** : « Mes séjours » → Annuler : remboursement automatique selon la politique du logement (modérée : tout jusqu'à J-5, 50 % jusqu'à la veille) ; ce qui est gardé devient le revenu du séjour annulé (Finances → la réservation).
6. **Remboursement par un associé** : Paiements → un paiement → **Rembourser** (montant proposé selon la politique si le séjour est annulé, sinon le remboursable ; partiel possible ; raison obligatoire) ; un montant trop grand est refusé. Avec `agent1@demo.sigma.test` : Paiements n'existe pas.
7. **Conciergerie** : dans le guide d'un séjour, une demande **confirmée** (prix définitif) affiche **Payer en ligne · …** ; après paiement : « Payé en ligne », et la demande ne peut plus être « dépayée » à la main (seulement remboursée).
8. **Services aux résidents** : espace copropriétaire → une demande au devis accepté → **Payer en ligne**.
9. **Rapprochement** : Paiements → Rapprochement : encaissé, remboursé, frais, net ; chaque paiement comparé au journal (« Rapproché » ou l'écart), réservations payées en ligne (attendu, payé, reste dû, solde en retard, annulée à rembourser), notifications rejetées (montant différent, signature fausse : rien n'est appliqué). Finances → Journal : écritures « Paiement en ligne », « Remboursement en ligne », « Frais du prestataire ».

Limites : prestataire simulé seulement ; la taxe de séjour n'est pas encaissée en ligne ; le reçu PDF d'un voyageur arabophone est en français (police) ; un seul prestataire à la fois (pas encore de choix selon la carte).

### Pointage GPS (arrivée et départ)

Quand un agent appuie sur **Commencer la tâche** puis sur **Terminer**, son téléphone demande l'autorisation de
localisation (une seule fois) et la position est enregistrée à ces deux moments — jamais entre les deux. Le superviseur
et l'associé voient à côté de l'heure : « sur place (35 m) », « à 1,2 km du logement » (en rouge) ou « position non
transmise », avec un lien vers la carte. Sans GPS (refus, pas de réseau), la tâche n'est pas bloquée. Sur PC, le
navigateur donne une position approximative : testez de préférence sur téléphone. À déclarer à la CNDP (loi 09-08)
et à annoncer aux agents avant la mise en service.

### Rondes de sécurité d'une résidence

1. Associé : **Syndic** → la résidence → onglet **Rondes** → ajoutez un point (« Entrée principale »). Sa carte montre
   un **QR code à imprimer** et un lien « Ouvrir la page de passage » (pratique pour tester sans imprimer).
2. Agent de sécurité (un compte agent, par exemple `agent1@demo.sigma.test`) : sur son téléphone, il scanne le QR code
   (ou ouvre le lien), puis appuie sur **Enregistrer mon passage** — avec une remarque s'il y a une anomalie.
3. Associé : le **journal des passages** de l'onglet Rondes montre l'heure, le point, l'agent et son téléphone, la
   position (« sur place » ou « à 3,0 km du point » en rouge, lien carte) et la remarque. L'agent voit les siens dans
   **Rondes** (menu).
La position d'un point est celle du premier passage précis ; si le QR code est déplacé, « Le QR code a été déplacé ».
Pour l'installation sur téléphone et les magasins d'applications : `docs/APPLICATION_MOBILE.md`.

## 5. Valeurs provisoires à confirmer avant la vraie mise en service

- Délai de conservation des pièces d'identité (365 jours provisoire) — avocat / CNDP.
- Format exact de la télé-déclaration DGSN.
- Taux et exonérations de la taxe de séjour (aucun taux réel saisi ; démo : 10 MAD fictif).
- Numéros de la conciergerie et numéros d'urgence affichés dans le guide.
- Partenaires, services et prix de la conciergerie (ceux de la démo sont fictifs) ; envoi automatique aux partenaires dès qu'un fournisseur WhatsApp / e-mail est choisi.
- Règles financières (à valider avec le comptable) : commission calculée sur le revenu net des frais de plateforme, hors ménage et taxe de séjour ; ménage gardé par Sigma par défaut ; séjour à cheval réparti par nuits ; frais de plateforme par défaut (Airbnb 15,5 %, Booking.com 17 %, Agoda 18 %, Trip.com 15 %, Expedia 15 %) ; taux de change à retenir ; taxe de séjour comptée comme collectée par Sigma pour toutes les réservations ; annulation = rien gardé sauf saisie.
- En-tête des relevés (raison sociale, ICE, RC, IF, logo) et textes arabes de l'espace propriétaire à relire par un arabophone.
- Portail partenaires (V2) : textes arabe et espagnol de l'espace partenaire à relire ; façon de régler les partenaires (virement, espèces) et éventuel registre des paiements ; partage du téléphone du voyageur avec le partenaire (loi 09-08 : à valider).
- Syndic (V2) : **tous les paramètres légaux** (quorum, majorités, délais de convocation et de relance, fonds de travaux, communication des noms des débiteurs) et les mentions de la convocation et du procès-verbal — liste dans `docs/SYNDIC.md` § 6, à faire valider par un juriste ; textes arabe et espagnol de l'espace copropriétaire à relire.
- Services aux résidents (V2) : catalogue et prix (ceux de la démo sont fictifs), délai de prévenance (24 h), annulation en ligne jusqu'à 24 h avant, validité des devis (15 jours), créneaux, fréquence et contenu des visites de suivi ; textes arabe et espagnol à relire ; TVA éventuelle sur ces services (comptable).
- Choix à faire : hébergeur (et pays des données), fournisseur e-mail / WhatsApp (WhatsApp Business : webhook `/api/messaging/whatsapp` prêt, désactivé), service de réception des e-mails de réservation, service de traduction (messagerie).
- Textes des messages automatiques (modèles Sigma fr/es/en à relire) et leurs heures d'envoi. En français, une espace (fine) insécable précède « ! ? ; : » ; elle est gardée telle quelle à l'envoi.
- Ventes au bon moment : temps de préparation entre deux séjours (180 minutes), services et prix proposés à chaque moment (démo fictive), textes des propositions dans les messages.
- Avis : modèles de réponse (fr/es/en) à relire ; publication éventuelle sur le site des avis du guide (aujourd'hui internes : il faudrait le consentement du voyageur).
- Voyageurs signalés : notice loi 09-08 et durée de conservation (730 jours) à valider par l'avocat, déclaration CNDP de ce traitement.
- Qualité et mandats : formule et seuils du score qualité (70, baisse de 10 points), préavis de résiliation (30 jours), commissions par défaut (20 % / 15 %), offre de lancement (taux et durée saisis par mandat ; règle d'application nuit par nuit **à confirmer avec le comptable**), seuil de validation par défaut des dépenses (500 MAD dans la démo), libellé du certificat de conformité (avocat), écritures de l'option « au nom du propriétaire » (comptable), section Office des changes des relevés (**format à valider avec la banque**), impression du compte bancaire (4 derniers caractères seulement).
- Enregistrement en ligne : notice loi 09-08 / RGPD et formulation de la signature du règlement intérieur (valeur probante, loi 53-05) à valider par l'avocat ; pièce d'identité photographiée par le voyageur acceptée telle quelle ou vérifiée à l'arrivée (choix des associés).
- IA : **autorisation CNDP du transfert vers la Chine (DeepSeek) avant toute activation**, quotas par défaut (300 requêtes et 600 000 jetons par mois), tarifs DeepSeek utilisés pour le coût (0,28 $ / 0,028 $ en cache / 0,42 $ par million de jetons, à vérifier), heure du résumé quotidien (6 h 50), textes des consignes données à l'IA.
- Prix dynamique avancé (V2) : source des données de marché (payante ou non, à choisir ; aucune n'est branchée), poids du marché par défaut (0 %), nombre minimum de comparables (3) et fenêtre (± 3 jours) ; outil de prix externe éventuel.
- Site direct (V2) : codes promo réels, règle de la remise (sur les nuits seulement, avant taxe de séjour) **à confirmer avec le comptable** ; **commission d'un séjour avec code promo** : paramètre Finances → Paramètres « Commission d'un séjour avec code promo » — *après la remise* (défaut : sur ce que le voyageur a payé) ou *avant la remise* (comme si le code n'avait pas été utilisé : le propriétaire porte la remise) — **question à poser au comptable** ; textes des pages quartiers.
- Paiement en ligne (V2-1) : prestataire (CMI + lien international, contrat bancaire), acompte 30 %, solde à J-14, rappel à J-3, paliers des politiques d'annulation, frais du prestataire, taxe de séjour hors paiement en ligne, points Office des changes et loi 09-08 (`docs/PAIEMENTS.md` § 4).
- Gestion des revenus : dates de la liste provisoire des événements (surtout Ramadan et Aïds, vacances scolaires) et leurs pourcentages ; seuils par défaut (remplissage 80 % / 40 %, dernière minute −15 % sous 7 jours, lointain +10 % à 120 jours, nuits isolées −15 % jusqu'à 2 nuits) ; prix plancher de chaque logement **à convenir avec le propriétaire** ; variation maximale par jour en automatique (10 %).

## Pas encore livré

Le lot 8 est terminé (messagerie et tableau de bord). Du lot 9 : l'enregistrement en ligne, les ventes au bon moment, la demande d'avis et la liste des voyageurs signalés sont livrés ; l'assistant IA sur WhatsApp attend le fournisseur WhatsApp (reporté) ; le brouillon de réponse aux avis par IA est livré (lot 13). Les lots 11 (qualité) et 12 (gestion des revenus, sans données de marché externes : V2) sont livrés. Le lot 13 (IA, fournisseur DeepSeek) est livré, désactivé tant que la clé et l'autorisation CNDP manquent. Restent le lot 10 (logement connecté) et le choix des fournisseurs WhatsApp et e-mail. Paiement en ligne (V2-1) : construit avec un prestataire simulé ; CMI et le lien international restent à brancher après le contrat bancaire.
