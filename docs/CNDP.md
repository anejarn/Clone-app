# Données personnelles et CNDP (loi 09-08)

Document de travail pour la déclaration à la CNDP et pour le registre des traitements de Sigma SARL. Il décrit ce
que **l'application** traite (état du code au 28/11/2026, V1). À faire relire par un conseil juridique avant dépôt.
Responsable du traitement : Sigma SARL, Marrakech. Interlocuteur : un associé désigné (à compléter).

## 1. Inventaire par catégorie

| Catégorie | Personnes | Données | Finalité | Base légale | Conservation | Accès dans Sigma |
|---|---|---|---|---|---|---|
| Comptes de l'équipe | associés, agents terrain | nom, e-mail, téléphone, mot de passe (haché), secret de double authentification (chiffré), sessions (adresse IP, navigateur), dernière connexion | accès sécurisé au back-office | contrat de travail / intérêt légitime | durée de la collaboration ; sessions : expiration | associés |
| Propriétaires | propriétaires des biens (dont MRE) | nom, e-mail, téléphone, biens confiés, relevés mensuels, versements (montant, date, référence), documents (mandat, contrats) | exécution du mandat de gestion, relevés, comptabilité | contrat | durée du mandat + 10 ans (pièces comptables) | associés ; le propriétaire pour ses propres données |
| Voyageurs — réservation | clients des réservations directes et des plateformes | nom, e-mail, téléphone, dates, nombre de voyageurs, montants, plateforme, langue, messages échangés, avis | exécution du séjour, service client | contrat | 5 ans après le séjour (à valider) ; e-mails de réservation bruts : 30 jours, lignes : 400 jours | associés ; agents : ce qui sert à leurs tâches |
| Voyageurs — déclaration de police (DGSN) | toute personne hébergée, mineurs compris | identité (nom, prénoms, sexe, date et lieu de naissance, nationalité), pièce d'identité (type, numéro, scan), adresse, profession, provenance et destination, dates | obligation légale de déclaration des hébergés ; taxe de séjour | obligation légale | délai de l'organisation (365 jours par défaut, réglable) puis purge automatique | associés ; chiffré (AES-256-GCM, clé `IDENTITY_DOCS_KEY`) |
| Enregistrement en ligne | voyageurs | mêmes données que la déclaration, saisies par le voyageur avant l'arrivée | idem | obligation légale | idem | idem |
| Guide d'accueil | voyageurs en séjour | lien secret, codes d'accès et Wi-Fi (chiffrés), demandes de services (note, téléphone de contact) | accès au logement, conciergerie | contrat | durée du séjour (codes visibles seulement pendant le séjour) ; demandes : avec la réservation | associés, agents |
| Conciergerie | voyageurs, partenaires | demande (service, date, nombre de personnes, note), coordonnées transmises au partenaire | exécution du service demandé | contrat | avec la réservation | associés ; partenaire : le strict nécessaire |
| Voyageurs à problème | voyageurs ayant causé un incident | clés salées de l'e-mail et du téléphone (jamais en clair), note factuelle courte (chiffrée), date de l'incident | prévention des dégradations et impayés | intérêt légitime — **traitement sensible : liste d'exclusion, autorisation préalable de la CNDP probablement requise** | 2 ans par défaut après l'incident, puis purge ; effacement sur demande | associés seulement |
| Opérations terrain | agents | tâches affectées, check-lists, photos des logements (pas de personnes), signalements de pannes | organisation du travail | contrat / intérêt légitime | photos : avec la tâche (à définir) ; synchronisation hors ligne : 30 jours | associés, agents |
| Journal des opérations | équipe | qui a fait quoi et quand (sans le contenu sensible) | sécurité, preuve | intérêt légitime / obligation comptable | à définir (proposition 3 ans) | associés |
| Surveillance technique | aucune | `/api/health` et `/etat` : agrégats sans donnée personnelle | disponibilité | — | — | public |

Mesures de sécurité : HTTPS partout ; double authentification obligatoire pour l'équipe ; pièces d'identité, codes
d'accès, liens de guide et e-mails reçus chiffrés au repos (AES-256-GCM), clés hors de la base et des sauvegardes ;
cloisonnement par organisation dans le code, et dans PostgreSQL lui-même (sécurité au niveau des lignes appliquée à
chaque requête, `DATABASE_RLS=on` ; contournements limités et listés, `docs/DEPLOIEMENT.md` § 11) ; sauvegardes chiffrées ; purges automatiques ; journal des opérations.

Droits des personnes (accès, rectification, opposition, effacement) : adresse de contact à publier dans les
conditions et sur le guide d'accueil (à compléter) ; réponse sous 30 jours. Effacement possible sauf obligation
légale de conservation (déclaration de police pendant son délai, pièces comptables).

## 2. Destinataires

- Interne : associés, agents (selon leurs tâches), chaque propriétaire pour ses biens.
- Autorités : DGSN (télé-déclaration des hébergés), commune / administration fiscale (taxe de séjour), sur demande
  légale.
- Partenaires de la conciergerie (loueurs de voitures, guides, chauffeurs, chefs) : nom, téléphone, date et lieu de
  la prestation, uniquement pour la prestation demandée. Contrat de sous-traitance à signer avec chacun.
- Plateformes de réservation (Airbnb, Booking.com, Agoda, Trip.com…) : Sigma **reçoit** d'elles les réservations ;
  elle ne leur envoie, par l'export iCal, que des dates occupées (sans nom ni coordonnées).

## 3. Transferts hors du Maroc (art. 43 et 44)

Chaque service ci-dessous reçoit des données personnelles hors du Maroc : il faut, **avant la mise en ligne**, soit
l'autorisation de la CNDP, soit une exception de l'art. 43 (consentement explicite de la personne, exécution du
contrat avec elle…). La CNDP tient une liste des pays offrant une protection suffisante ; l'Union européenne (RGPD) y
est en principe, à vérifier au moment du dépôt.

| Service | Pays | Données | Statut | Démarche proposée |
|---|---|---|---|---|
| Hébergement (OVHcloud : serveur, base PostgreSQL, stockage des sauvegardes) | France (UE) | **toutes** les données ci-dessus | proposé, à valider | déclaration du transfert vers un pays de l'UE ; contrat OVH (accord de traitement des données, données hébergées en France) ; alternative : hébergeur au Maroc |
| E-mails transactionnels et réception des e-mails de réservation (Brevo) | France / UE | nom, e-mail, contenu des messages (invitations, messages aux voyageurs), e-mails de réservation reçus (nom du voyageur, dates, montants) | adaptateur prêt, désactivé tant que la clé n'est pas fournie | déclaration du transfert UE ; accord de traitement Brevo |
| IA (DeepSeek, Lot 13) : textes d'annonces, traduction des messages, brouillons de réponse aux avis, résumé quotidien, message → panne | **Chine — pays non adéquat** | **après masquage** (voir ci-dessous) : texte de la fiche publique du logement, texte d'un message ou d'un avis, chiffres agrégés du jour et noms des logements ; jamais de pièce d'identité, de fiche de police, de code d'accès, de mot de passe Wi-Fi, ni de nom, téléphone, e-mail ou adresse exacte | **branché mais désactivé** : rien n'est envoyé sans la clé `DEEPSEEK_API_KEY` sur le serveur **et** sans qu'un associé ait accepté la notice et activé la fonction (Paramètres → IA) | **autorisation préalable de la CNDP obligatoire** (ou consentement explicite de chaque voyageur) **avant toute activation avec de vraies données** ; contrat / conditions de DeepSeek à examiner ; envisager un fournisseur dans l'UE (le code est indépendant du fournisseur, `lib/ai/`) |
| WhatsApp Business (Meta), prévu | Irlande / États-Unis | téléphone, nom, contenu des messages | pas branché (liens wa.me manuels) | autorisation ou exception art. 43 (exécution du contrat) à faire valider |
| Plateformes de réservation | Irlande / États-Unis (Airbnb), Pays-Bas (Booking.com), Singapour (Agoda), Chine / Singapour (Trip.com) | aucune donnée envoyée par Sigma (export iCal : dates seulement) ; les données reçues viennent d'elles | en place (lecture iCal) | pas de transfert sortant ; mentionner la réception dans la déclaration |
| Serrures connectées, capteurs de bruit (module 14), prévus | selon le fournisseur | codes par séjour, dates | pas branchés | à évaluer lors du choix |
| Moniteur de disponibilité (UptimeRobot / Better Stack) | UE / États-Unis | aucune (contrôle de santé sans donnée personnelle) | à créer | rien à déclarer |

**Masquage avant l'envoi à l'IA** (`lib/ai/redact.ts`, testé dans `tests/unit/ai-redact.test.ts` et sur la requête
sortante dans `tests/integration/ai.test.ts`) : chaque texte passe par un masqueur qui remplace par des marqueurs
([NOM_1], [TEL_1], [ADRESSE_1]…) les valeurs connues (nom, téléphone et e-mail du voyageur et du propriétaire, adresse
exacte du logement, codes d'accès et mot de passe Wi-Fi, déchiffrés en mémoire seulement pour être cherchés) et ce qui
y ressemble (e-mails, téléphones et longs numéros — cartes, RIB —, liens, numéros de passeport / CIN / DNI / NIE, lignes
MRZ, codes après « code / digicode / boîte à clés… », mots de passe, adresses « 12 rue … », « Derb … »). Un dernier
contrôle refuse la requête si une valeur connue y est encore. Les valeurs sont remises dans la réponse pour l'équipe
(traduction), jamais dans un texte public (annonce : un marqueur restant bloque la validation ; avis : seul le prénom
revient). Journal `ai_usage` : qui, quelle fonction, sur quoi (identifiant), jetons, coût, nombre de valeurs masquées —
jamais le texte envoyé ni reçu. Quotas mensuels par organisation. Le résumé quotidien n'utilise que des chiffres et
les noms des logements (aucune identité de voyageur).

Polices de caractères : téléchargées à la construction de l'application et servies par Sigma (aucun appel à Google
depuis le navigateur des visiteurs). Cartes : plan approximatif du quartier sans service tiers ; les liens OpenStreetMap et
Google Maps (guide d'accueil) ne sont suivis que si le visiteur clique.

## 4. À faire avant la mise en service

1. Désigner l'interlocuteur CNDP et déposer la déclaration du traitement principal (gestion locative et
   conciergerie) sur le portail de la CNDP.
2. Demander l'**autorisation** pour : la liste des voyageurs à problème ; les transferts hors du Maroc (hébergeur,
   Brevo), l'IA (DeepSeek : pays non adéquat, à obtenir **avant d'activer** une fonction d'IA avec de vraies données), et plus tard WhatsApp.
3. Rédiger la politique de confidentialité (français, anglais, espagnol ; arabe pour l'équipe) et l'afficher sur le
   site, le formulaire de réservation, l'enregistrement en ligne et le guide d'accueil.
4. Signer les accords de sous-traitance (OVHcloud, Brevo, partenaires de conciergerie).
5. Tenir le registre des violations de données (`docs/PROCEDURES_URGENCE.md` § 5).
