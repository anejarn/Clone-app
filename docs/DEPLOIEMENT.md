# Déploiement de Sigma (V1)

Pour Amine et pour un second développeur. Cible proposée : **OVHcloud en France** (serveur + base PostgreSQL 16) et
**Brevo** pour les e-mails. Rien n'est lié à ces fournisseurs : tout passe par des variables d'environnement
(`docker/env.production.example`) et des adaptateurs (`lib/notifications/`, `lib/channels/`). Rappel CLAUDE.md : le
choix de l'hébergeur et de la base est **irréversible en pratique** et doit être validé par les associés avant
l'achat ; les transferts de données hors du Maroc sont à traiter avec la CNDP avant la mise en ligne (`docs/CNDP.md`).

## 1. Vue d'ensemble

```
Internet ──HTTPS──▶ Caddy (certificats Let's Encrypt automatiques)
                       │
                       ▼
                  web : Next.js (node server.js, port 3000)      ┐
                  worker : tâches de fond (iCal toutes les 10 min,│ une seule image Docker,
                           messages auto, purges, heartbeat)      │ la commande choisit le rôle
                  migrate : prisma migrate deploy (ponctuel)      ┘
                       │
                       ▼
                  PostgreSQL 16 (géré par OVH, ou sur le même serveur)
                  Volume « uploads » (photos, documents, pièces d'identité chiffrées)
```

Fichiers : `Dockerfile` (image multi-étapes, utilisateur non root `sigma`, sortie Next.js « standalone », worker
empaqueté par `scripts/build-worker.mjs`), `docker-compose.prod.yml`, `docker/Caddyfile`,
`docker/env.production.example`, `docker/backup.Dockerfile`, `scripts/backup.sh`, `scripts/restore-test.sh`.

## 2. Ce qu'il faut acheter / créer (par les associés)

| Quoi | Proposition | Remarque |
|---|---|---|
| Serveur | OVHcloud **VPS** (4 vCPU, 8 Go RAM, 160 Go SSD minimum) en France (Gravelines, Strasbourg ou Roubaix), Ubuntu 24.04 LTS | Ou une instance Public Cloud équivalente. |
| Base de données | **Public Cloud Databases for PostgreSQL 16**, offre « Business » (2 nœuds, sauvegardes automatiques), même région que le serveur | Option économique : PostgreSQL sur le même VPS (`--profile local-db`), nos sauvegardes deviennent alors la seule protection. |
| Stockage hors serveur | **Object Storage** S3 (classe Standard), dans une **autre région** que le serveur | Pour la copie quotidienne des sauvegardes. |
| Nom de domaine | Domaine de Sigma (ex. `sigma.ma` chez un registrar marocain), sous-domaine `app.sigma.ma` | Le domaine appartient à la SARL Sigma. |
| E-mails | Compte **Brevo** (offre gratuite pour commencer), domaine d'envoi authentifié | Transfert UE : voir `docs/CNDP.md`. |
| Surveillance | **UptimeRobot** ou **Better Stack** (offre gratuite) | § 8. |

## 3. Préparer le serveur (une fois)

```bash
# Connecté en SSH (clé SSH uniquement, pas de mot de passe)
sudo apt update && sudo apt full-upgrade -y
sudo apt install -y docker.io docker-compose-v2 git ufw unattended-upgrades
sudo ufw allow OpenSSH && sudo ufw allow 80,443/tcp && sudo ufw allow 443/udp && sudo ufw enable
sudo usermod -aG docker $USER   # puis se reconnecter
sudo mkdir -p /opt/sigma /var/backups/sigma /etc/sigma && sudo chown $USER /opt/sigma
git clone <dépôt Sigma> /opt/sigma && cd /opt/sigma
```

Base gérée OVH : dans l'espace client, créer la base `sigma` et l'utilisateur `sigma`, **autoriser l'IP du serveur**
seulement (« IP autorisées »), récupérer l'URL de connexion (port, `sslmode=require`).

## 4. DNS

Chez le registrar : `app.sigma.ma` → enregistrement **A** vers l'IPv4 du VPS (et **AAAA** vers l'IPv6). Caddy obtient
le certificat HTTPS tout seul au premier démarrage, dès que le DNS répond (quelques minutes à quelques heures).

Pour Brevo (§ 9) : les enregistrements SPF, DKIM et DMARC donnés par Brevo pour le domaine d'envoi, et, pour la
réception des e-mails de réservation, les MX d'un sous-domaine dédié (ex. `resa.sigma.ma`) vers Brevo.

## 5. Variables d'environnement

```bash
cp docker/env.production.example .env.production && chmod 600 .env.production
nano .env.production
```

Chaque variable y est expliquée. À générer (une valeur différente chacune) : `openssl rand -base64 32` pour
`BETTER_AUTH_SECRET`, `ACCESS_CODES_KEY`, `IDENTITY_DOCS_KEY`, `BREVO_INBOUND_SECRET`. `.env.production` ne se
committe jamais et ne fait pas partie des sauvegardes de la base.

### Gestion des clés (important)

| Clé | Protège | Si elle est perdue | Si elle fuit |
|---|---|---|---|
| `ACCESS_CODES_KEY` | codes d'accès, Wi-Fi, liens de guide, e-mails reçus, liste des voyageurs à problème | ces données sont illisibles (à ressaisir) | rotation : `docs/PROCEDURES_URGENCE.md` § 3 |
| `IDENTITY_DOCS_KEY` | fiches de police, scans des pièces d'identité | données illisibles (déclarations à refaire) | rotation + notification CNDP possible |
| `BACKUP_KEY` / clé privée age | les archives de sauvegarde | **les sauvegardes sont inutilisables** | refaire une clé, nouvelles sauvegardes |
| `BETTER_AUTH_SECRET` | sessions | tout le monde se reconnecte | changer : toutes les sessions tombent |

Règles :
- Les clés sont **hors de la base et hors des sauvegardes** : dans `.env.production` sur le serveur, et dans le
  gestionnaire de mots de passe partagé des associés (ex. Bitwarden), plus une copie papier sous enveloppe scellée au
  siège. Jamais dans Git, WhatsApp ou un e-mail.
- Sauvegardes : de préférence **age** (`BACKUP_AGE_RECIPIENT` = clé publique). Le serveur chiffre sans pouvoir
  relire ; la clé privée (`age-keygen -o sigma-backup.key`) reste chez les associés. Sinon une phrase secrète dans
  `/etc/sigma/backup.key` (`openssl rand -base64 48 | sudo tee /etc/sigma/backup.key; sudo chmod 600 …`), copiée
  aussi dans le gestionnaire de mots de passe.
- Rotation des clés d'application : nouvelle clé dans la variable, l'ancienne dans `*_PREVIOUS_KEYS`, redémarrer, puis
  `docker compose … run --rm web node dist/scripts/rotate-secrets.mjs`, puis retirer l'ancienne.

## 6. Premier déploiement

Abréviation : `C="docker compose -f docker-compose.prod.yml --env-file .env.production"` (ajouter
`--profile local-db` partout si PostgreSQL est sur le VPS).

```bash
cd /opt/sigma
$C up -d db                                  # seulement avec --profile local-db
$C --profile tools build migrate             # petite image, sans base
$C --profile tools run --rm migrate          # crée le schéma (prisma migrate deploy, jamais de reset)
set -a && . ./.env.production && set +a
$C build web                                 # next build lit la base migrée (BUILD_DATABASE_URL)
docker tag sigma:latest sigma:$(git rev-parse --short HEAD)
$C up -d                                     # web, worker, caddy
curl -s https://app.sigma.ma/api/health      # {"status":"ok",…}
```

Puis : créer le premier compte associé (procédure d'invitation de l'application ; pas de seed de démonstration en
production), activer la double authentification, saisir les paramètres de l'organisation.

**Ne jamais lancer `prisma db seed` ni `pnpm db:reset` en production** : le seed efface les données de démonstration
et en crée de fictives.

## 7. Mise à jour et retour arrière

Mise à jour (quelques secondes de coupure au redémarrage de `web`) :

```bash
cd /opt/sigma && git pull
$C run --rm backup                           # sauvegarde juste avant (profile backup, § 10)
$C --profile tools build migrate && $C --profile tools run --rm migrate
set -a && . ./.env.production && set +a && $C build web
docker tag sigma:latest sigma:$(git rev-parse --short HEAD)
$C up -d web worker
curl -s https://app.sigma.ma/api/health
```

Retour arrière (la nouvelle version ne marche pas) :

```bash
docker images sigma                          # versions disponibles
SIGMA_IMAGE=sigma:<version précédente> $C up -d web worker
```

Les migrations ne reviennent pas en arrière. On écrit des migrations compatibles avec la version précédente (ajout de
colonnes, pas de suppression dans la même version) ; si une migration a cassé des données, restaurer la sauvegarde
prise avant la mise à jour (`docs/PROCEDURES_URGENCE.md` § 2). Garder les 5 dernières images (`docker image prune`
avec prudence).

## 8. Surveillance et alertes

- `GET /api/health` (aussi `HEAD`) : `{"status":"ok"|"degraded"|"down", "checks": {…}}`, sans donnée personnelle.
  **503** si la base est injoignable, une migration manque ou a échoué, ou le worker n'a pas donné signe de vie depuis
  3 minutes (heartbeat écrit à chaque tour, table `worker_heartbeats`). **200 « degraded »** si un calendrier iCal n'a
  pas été lu depuis plus d'une heure ou si aucun e-mail de réservation n'est arrivé depuis
  `HEALTH_INBOUND_EMAIL_MAX_SILENCE_HOURS` (une fois la réception configurée).
- `/etat` : page publique en français (états « Opérationnel / Perturbé / Interrompu », sans détail interne). À mettre en
  lien dans le guide d'accueil et le pied de page si souhaité.

Brancher un moniteur externe (UptimeRobot ou Better Stack, gratuit) :
1. Moniteur **HTTP(s)** sur `https://app.sigma.ma/api/health`, toutes les 1 à 5 minutes, alerte si le code n'est pas
   200 (= site, base ou worker en panne).
2. Second moniteur **mot-clé** sur la même URL : alerte si la réponse ne contient pas `"status":"ok"` (calendriers ou
   e-mails en retard), avec une priorité plus basse.
3. Alertes : e-mail + SMS / appel (Better Stack) / application mobile à **deux associés au moins**, avec une
   astreinte écrite (qui répond la nuit, qui le week-end).
4. Facultatif : la page d'état publique du moniteur, en plus de `/etat` (elle reste visible même si le serveur est
   tombé).

Les alertes métier (calendrier en échec depuis une heure, conflit de réservation) arrivent aussi dans l'application
(Synchronisation, tableau de bord). Les serrures connectées (module 14) ne sont pas encore branchées : leur
surveillance sera ajoutée au contrôle de santé à ce moment-là.

## 9. E-mails avec Brevo

Envoi (invitations, messages aux voyageurs) : `BREVO_API_KEY` (Brevo → SMTP & API → clés API), `EMAIL_FROM` sur un
domaine authentifié dans Brevo (SPF, DKIM, DMARC). Sans clé, rien n'est envoyé et l'équipe garde les liens manuels.
Code : `lib/notifications/brevo.ts`.

IA (lot 13, DeepSeek) : `DEEPSEEK_API_KEY` (facultatif : `DEEPSEEK_MODEL`, défaut `deepseek-chat` ; `AI_TIMEOUT_MS`).
Sans clé, tout affiche « IA non configurée » et rien n'est envoyé. **Ne pas installer la clé avant l'autorisation CNDP
du transfert vers la Chine** (`docs/CNDP.md` § 3). Ensuite chaque fonction s'active dans Paramètres → IA. Jamais
`AI_PROVIDER=mock` en production (réponses simulées, réservé aux tests).

Paiement en ligne (V2-1, `docs/PAIEMENTS.md`) : `PAYMENTS_PROVIDER` vide ou `disabled` = aucun paiement en ligne (parcours
V1, valeur de production tant que la banque n'a pas fourni CMI). `simulated` = banque simulée locale, **jamais en
production** (refusé sauf `PAYMENTS_ALLOW_SIMULATED=1`, posé seulement par le serveur des tests e2e) ; son secret :
`PAYMENTS_SIMULATED_SECRET` (au moins 16 caractères, par environnement), sinon dérivé de `BETTER_AUTH_SECRET`. `cmi`
et `international` ne sont pas encore implémentés (désactivés avec un avertissement dans Paiements). Ensuite chaque
organisation active le paiement dans Paiements → Paramètres. (`.env.example` n'a pas pu être modifié ici : ces
variables sont documentées dans ce paragraphe et dans `docker/env.production.example`.)

Réception des e-mails de réservation des plateformes (lot 7b) :
1. Dans Sigma : Synchronisation → E-mails → générer l'adresse ; copier le jeton (fin de l'URL `/api/inbound-email/<jeton>`).
2. Chez Brevo : activer « Inbound parsing » sur un sous-domaine (ex. `resa.sigma.ma`, MX vers Brevo) ; créer le webhook
   (API `POST https://api.brevo.com/v3/webhooks`, `type: "inbound"`, `events: ["inboundEmailProcessed"]`,
   `domain: "resa.sigma.ma"`) vers `https://app.sigma.ma/api/inbound-email/brevo/<jeton>` avec l'authentification
   `bearer` = `BREVO_INBOUND_SECRET` (ou, si l'option n'est pas proposée, l'en-tête `X-Sigma-Webhook-Secret`).
   Vérifier ces noms de champs dans la documentation Brevo au moment du branchement.
3. Dans Airbnb, Booking.com, etc. : faire suivre les e-mails de réservation vers une adresse de `resa.sigma.ma`.
4. Tester : un e-mail de test doit apparaître dans « E-mails à traiter ». Sans `BREVO_INBOUND_SECRET`, la route
   répond 404.

## 10. Sauvegardes

`scripts/backup.sh` : `pg_dump` (format custom) + fichiers `UPLOAD_DIR` + manifeste (nombre exact de lignes de chaque
table, pris dans le même instantané que le dump), tar + gzip, chiffré (age ou OpenSSL AES-256 + PBKDF2), rotation
**14 quotidiennes + 12 mensuelles**, copie facultative vers un stockage S3 (OVH Object Storage :
`BACKUP_S3_BUCKET`, `BACKUP_S3_ENDPOINT`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`).

Planification (cron de l'hôte, 2 h 30 heure de Marrakech = UTC) :

```cron
30 2 * * * cd /opt/sigma && docker compose -f docker-compose.prod.yml --env-file .env.production --profile backup run --rm backup >> /var/log/sigma-backup.log 2>&1
15 5 * * 0 cd /opt/sigma && docker compose -f docker-compose.prod.yml --env-file .env.production --profile backup run --rm -e BACKUP_AGE_IDENTITY_FILE=/run/secrets/age.key -v /etc/sigma/age.key:/run/secrets/age.key:ro backup restore-test.sh >> /var/log/sigma-restore-test.log 2>&1
```

Le test de restauration hebdomadaire n'est possible sur le serveur que si la clé de déchiffrement y est (phrase
secrète OpenSSL) ; avec age, le faire chaque mois depuis le poste d'un associé qui a la clé privée :

```bash
BACKUP_DIR=./sauvegardes BACKUP_AGE_IDENTITY_FILE=~/sigma-backup.key RESTORE_ADMIN_URL=postgresql://… scripts/restore-test.sh
```

Il restaure dans une base temporaire neuve (`sigma_restore_<date>`), compare les lignes de chaque table au manifeste,
les migrations et les fichiers, affiche la durée, puis supprime la base temporaire. Mesure du 28/11/2026 sur les
données de test (64 tables, 8 636 lignes, 72 fichiers) : **1 seconde** ; objectif < 1 h.

Avec une base gérée OVH, garder aussi les sauvegardes automatiques d'OVH (restauration à un instant donné) : elles
couvrent les erreurs de la journée, les nôtres couvrent la perte du compte ou de la région.

## 11. Isolation des organisations dans la base (sécurité au niveau des lignes)

**Appliquée à chaque requête du serveur web quand `DATABASE_RLS=on`** (valeur de `docker/env.production.example`, et
des suites d'intégration et e2e). En plus du filtre `organizationId` du code, la base elle-même refuse de montrer ou
de modifier les lignes d'une autre organisation.

**Politiques** (migrations `20261128090000_deploy_health_rls` et `20261202090000_rls_enforced`) : `org_isolation` sur
toutes les tables à `organizationId` et sur `organizations` ; `photos` et `listing_amenities` passent par leur
logement ; `sessions`, `accounts`, `two_factors` par leur utilisateur. Une ligne n'est visible ou modifiable que si
son organisation est `app.organization_id` de la transaction. Elles s'appliquent au rôle `sigma_app` (sans
contournement). `sigma_app` n'a aucun droit sur `verifications`, `scheduled_jobs`, `worker_heartbeats`,
`_prisma_migrations`, ne peut qu'y lire `amenities` et `places` (référentiel commun) et ne peut vider (`TRUNCATE`)
aucune table.

**Mécanisme** (`lib/server/db-scope.ts`, `lib/server/db.ts`) : le client `db` enveloppe l'adaptateur PostgreSQL ;
chaque requête hors transaction part dans sa propre petite transaction, et chaque transaction commence par
`set_config('role', 'sigma_app', true), set_config('app.organization_id', …, true)` (valeurs locales à la
transaction : rien ne reste sur la connexion rendue au pool). L'organisation vient, dans l'ordre :
1. d'une portée explicite : `runInOrganization(id, fn)` (webhook WhatsApp par lot), `runAsSystem(raison, fn)` ;
2. de la requête HTTP, liée par `bindRequestToOrganization(id)` : `checkAccess()` (donc tous les
   `requireAdmin*` / `requireRole*` / `requireOwner*`), `publicOrgId()` (catalogue public, réservation, voyages,
   favoris), et les liens à jeton (guide d'accueil et enregistrement, export iCal, adresse e-mail de réception,
   invitation). Une requête ne sert qu'une organisation : la lier à une seconde lève une erreur ;
3. sinon, **aucune organisation** : une requête oubliée ne lit rien et n'écrit rien dans les tables d'organisation
   (échec fermé), au lieu de fuiter.

**Contournements documentés** (rôle propriétaire, politiques ignorées), et seulement eux :
| Où | Pourquoi |
| --- | --- |
| `systemDb` dans `lib/server/auth.ts` (Better Auth) | connexion, sessions, comptes : avant toute organisation |
| `systemDb` dans `lib/server/org.ts` (`orgIdBySlug`) | trouver l'organisation publique par son slug |
| `runAsSystem` : recherche d'un jeton par son empreinte (guide, iCal, e-mail entrant, invitation, import de l'outil de prix externe — V2-4) | l'organisation n'est connue qu'après ; la requête est ensuite liée à celle du jeton |
| `runAsSystem` : rappel d'un prestataire de paiement (`lib/server/payments/callback.ts`, V2-1) et page de retour / reçu du payeur (`payerPayment`) | trouver l'organisation d'un paiement par sa référence (ou son id) ; seul l'id d'organisation est lu, la suite est confinée à elle ; un rappel pour une référence inconnue est journalisé sans organisation |
| `runAsSystem` : `/media/<clé>` (`mediaAccess`) | trouver à qui est le fichier ; renvoie seulement l'organisation et « public ou non », puis contrôle d'accès |
| `runAsSystem` : `checkHealth()` (`/api/health`, `/etat`) | vérifications de toute la plateforme ; ne renvoie que des états et des âges |
| worker (`scripts/worker.ts`), `scripts/identity-purge.ts` : `setDefaultScope(system)` | tâches de toutes les organisations ; chaque tâche filtre par `organizationId` |
| seed, migrations, `scripts/backfill-tasks.ts`, `guide-link.ts`, `rotate-secrets.ts` | leur propre client Prisma (propriétaire), commandes d'exploitation |

**Table `users`** (Better Auth) : lisible par toutes les portées (le nom du voyageur sur une réservation, un avis, une
conversation ; l'e-mail est unique sur la plateforme, et les voyageurs n'ont pas d'organisation), mais l'application
ne peut créer, modifier ou supprimer qu'un voyageur ou un membre de sa propre organisation. Choix à revoir en V3 si
des voyageurs doivent être propres à une organisation.

**Preuves** : `tests/integration/rls-enforced.test.ts` (sous la portée de A, sans filtre `organizationId`, aucune
ligne de B n'est lue, modifiée, supprimée ou créée ; une requête non liée ne voit rien ; de vrais gestionnaires de
routes, `checkAccess`, le catalogue public et le guide fonctionnent avec la valeur par défaut du serveur web ; les
contournements), `tests/integration/rls.test.ts` (chaque table a sa politique), et toutes les suites
(intégration, e2e sur le build de production) passent avec `DATABASE_RLS=on`. Dans les tests d'intégration, les
données de test sont créées sur le rôle propriétaire (`tests/integration/db-scope-setup.ts`).

**Si quelque chose casse en production** après une modification (page vide, « introuvable » inattendu) : une requête
n'est liée à aucune organisation. Appeler le bon assistant d'autorisation avant les requêtes ; ne pas contourner sans
l'ajouter au tableau ci-dessus. En dernier recours, `DATABASE_RLS=off` puis redémarrer `web` : seul le filtre du code
s'applique alors.

Si l'utilisateur de la base gérée ne peut pas créer de rôle, la migration le signale (NOTICE) ; créer alors une fois,
avec l'administrateur OVH : `CREATE ROLE sigma_app NOLOGIN NOBYPASSRLS; GRANT sigma_app TO sigma;` puis
`GRANT USAGE ON SCHEMA public TO sigma_app; GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO sigma_app; ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO sigma_app;`.

## 12. Commandes utiles

```bash
$C logs -f --tail=100 web worker            # journaux (sans secret)
$C exec web node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>r.text()).then(console.log)"
$C run --rm worker node dist/scripts/worker.mjs --once         # un tour du worker
$C run --rm worker node dist/scripts/worker.mjs --job=identity-purge
```

## 13. Ce qui reste à faire par les associés

- Valider l'hébergeur (OVHcloud France) et le fournisseur d'e-mails (Brevo), puis créer les comptes et payer.
- Acheter / configurer le domaine et le DNS ; créer les clés et les ranger (§ 5).
- Déclaration et autorisations CNDP (`docs/CNDP.md`) **avant** la mise en ligne.
- Créer les moniteurs externes et l'astreinte (§ 8), planifier les sauvegardes et le test de restauration (§ 10).
- Faire réaliser l'audit de sécurité externe avant d'ouvrir la V3.
