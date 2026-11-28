# Procédures d'urgence

À imprimer et à garder avec la copie papier des clés. Abréviation des commandes (sur le serveur, dans `/opt/sigma`) :
`C="docker compose -f docker-compose.prod.yml --env-file .env.production"`. Détails techniques : `docs/DEPLOIEMENT.md`.

Règle générale : **noter l'heure de chaque constat et de chaque action** (un fil WhatsApp des associés suffit) ; ce
journal sert au retour d'expérience et, en cas de violation de données, à la CNDP.

## 1. Le site ne répond plus

1. Confirmer : `https://app.sigma.ma/etat` et `curl -s https://app.sigma.ma/api/health`. Le moniteur externe dit
   depuis quand.
2. Serveur joignable en SSH ? Non → espace client OVH : état du VPS, redémarrage, incidents en cours
   (travaux.ovh.net). Le VPS ne revient pas → restaurer sur un nouveau VPS (§ 2, « tout reconstruire »).
3. Conteneurs : `$C ps` puis `$C logs --tail=200 web worker caddy`.
   - `web` arrêté ou en boucle → `$C up -d web` ; erreur après une mise à jour → retour arrière
     (`SIGMA_IMAGE=sigma:<version précédente> $C up -d web worker`).
   - `caddy` : certificat (DNS modifié ? port 80/443 fermé ?).
4. `/api/health` dit :
   - `database: down` → base gérée : console OVH (état, IP autorisées, espace disque) ; base locale : `$C logs db`,
     disque plein (`df -h`).
   - `migrations: down` → une version a démarré sans sa migration : `$C --profile tools run --rm migrate`.
   - `worker: down` → `$C up -d worker`, puis `$C logs --tail=200 worker`. Tant que le worker est arrêté, **les
     calendriers ne sont plus lus** : risque de double réservation (§ 4).
5. Pendant la panne : prévenir les voyageurs en séjour qui auraient besoin de leurs codes (les associés les ont dans
   l'application dès qu'elle revient ; garder hors ligne la liste des arrivées du jour, imprimée chaque matin).

## 2. Restaurer la base

Quand : base corrompue, suppression accidentelle, migration qui a abîmé des données, perte du serveur.

1. **Arrêter les écritures** : `$C stop web worker` (le site affiche une erreur, c'est voulu).
2. Choisir la sauvegarde : la dernière quotidienne (`/var/backups/sigma/daily/`), ou celle d'avant l'incident, ou
   celle du stockage S3 (`aws --endpoint-url … s3 cp s3://<bucket>/sigma/daily/<fichier> .`). Base gérée OVH : la
   restauration « à un instant donné » d'OVH est souvent plus précise (juste avant l'erreur) — la préférer, dans une
   nouvelle base, puis pointer `DATABASE_URL` dessus.
3. La tester d'abord (base temporaire, contrôles, durée) :
   `BACKUP_FILE=<fichier> BACKUP_KEY_FILE=… RESTORE_KEEP_DB=1 RESTORE_UPLOAD_DIR=/tmp/uploads-restaures RESTORE_ADMIN_URL=<URL admin> scripts/restore-test.sh`
   Le message final doit être « RÉUSSI ». La base gardée s'appelle `sigma_restore_<date>`.
4. Basculer : mettre dans `.env.production` l'URL de cette base restaurée (`DATABASE_URL` et `BUILD_DATABASE_URL`),
   ou bien la renommer (`ALTER DATABASE sigma RENAME TO sigma_incident_<date>; ALTER DATABASE sigma_restore_<date>
   RENAME TO sigma;`, connexions fermées). **Ne pas supprimer l'ancienne base** avant la fin de l'analyse.
5. Fichiers : recopier les fichiers restaurés dans le volume `uploads`
   (`docker run --rm -v sigma_uploads:/data -v /tmp/uploads-restaures:/src alpine cp -a /src/. /data/`).
6. `$C --profile tools run --rm migrate`, puis `$C up -d web worker`, puis `/api/health`.
7. Après la reprise : les réservations faites entre la sauvegarde et l'incident manquent. Les reprendre depuis les
   extranets des plateformes (les calendriers iCal se relisent seuls dans les 10 minutes) et les e-mails de réservation ;
   prévenir les voyageurs des réservations directes concernées.

**Tout reconstruire** (serveur perdu) : nouveau VPS (`docs/DEPLOIEMENT.md` § 3 à 6) avec le même `.env.production`
(copie du gestionnaire de mots de passe), puis étapes 2 à 6 ci-dessus. Objectif : moins d'une heure pour la base.

## 3. Fuite d'une clé ou d'un secret

Signes : `.env.production` envoyé par erreur, ordinateur volé, ancien prestataire, clé vue dans un dépôt ou un message.

| Secret | Action immédiate |
|---|---|
| `BETTER_AUTH_SECRET` | nouvelle valeur, `$C up -d web worker` : toutes les sessions sont fermées. |
| `ACCESS_CODES_KEY` / `IDENTITY_DOCS_KEY` | nouvelle clé dans la variable, l'ancienne dans `*_PREVIOUS_KEYS`, redémarrer, `$C run --rm web node dist/scripts/rotate-secrets.mjs`, vérifier, retirer l'ancienne clé, redémarrer. **Changer aussi les codes des serrures et les mots de passe Wi-Fi** si la base a pu être copiée avec la clé. |
| Mot de passe de la base | le changer chez OVH (ou `ALTER ROLE`), mettre à jour `.env.production`, redémarrer. Vérifier les IP autorisées. |
| `BREVO_API_KEY`, `BREVO_INBOUND_SECRET` | révoquer / régénérer chez Brevo et dans `.env.production`. Régénérer aussi l'adresse de réception (Synchronisation → E-mails). |
| Clé de sauvegarde | nouvelle clé, nouvelle sauvegarde complète, supprimer les anciennes archives (locales et S3) une fois la nouvelle vérifiée. |
| Compte d'un associé ou d'un agent | désactiver le compte (Utilisateurs), réinitialiser sa double authentification. |

Ensuite : consulter le journal des opérations (audit) pour voir ce qui a été fait avec le secret, et juger s'il y a
violation de données (§ 5).

## 4. Double réservation

1. Les deux réservations sont dans le calendrier (conflit affiché dans Synchronisation et le tableau de bord). Ne
   rien annuler dans la précipitation.
2. Garder la réservation **arrivée la première** (date de création), sauf décision contraire d'un associé.
3. Pour l'autre : proposer immédiatement un logement équivalent ou meilleur de Sigma aux mêmes dates (même prix ou
   surclassement) ; à défaut, annuler **depuis la plateforme** de cette réservation (pas seulement dans Sigma), avec
   un message d'excuse, et rembourser intégralement.
4. Bloquer les dates sur toutes les plateformes si ce n'est pas déjà fait (l'export iCal le fait en 10 à 30 minutes
   selon les plateformes ; en urgence, bloquer à la main dans l'extranet).
5. Chercher la cause : calendrier non lu (worker arrêté, flux en erreur depuis plus d'une heure), réservation
   saisie à la main, délai de lecture de la plateforme. Corriger et noter l'incident.

## 5. Violation de données personnelles (loi 09-08)

Exemples : base ou sauvegarde copiée, clé de chiffrement exposée, compte d'équipe utilisé par un tiers, e-mail envoyé au
mauvais destinataire avec des pièces d'identité, ordinateur perdu avec des exports.

1. **Contenir** (immédiatement) : couper l'accès (compte, clé, serveur), § 3. Conserver les preuves (journaux,
   copie de la base à part) : ne rien effacer.
2. **Évaluer** (dans les 24 h) : quelles données (identité, pièces, contacts, codes d'accès, données bancaires des
   propriétaires), combien de personnes, étaient-elles chiffrées et la clé a-t-elle fui, risques pour les personnes
   (usurpation d'identité, cambriolage si des codes d'accès sont en cause).
3. **Notifier la CNDP sans délai** dès qu'un risque pour les personnes existe : la loi 09-08 impose de garantir la
   sécurité des données (art. 23 et 24) et la CNDP attend d'être informée ; viser **72 heures** au plus, comme le RGPD,
   qui s'applique aussi pour les voyageurs européens. Contenu : nature de la violation, catégories et nombre de
   personnes, conséquences probables, mesures prises. Faire valider le texte par un conseil juridique.
4. **Informer les personnes concernées** quand le risque est élevé (pièces d'identité, codes d'accès) : ce qui s'est
   passé, ce qu'elles doivent faire, contact Sigma. Changer les codes d'accès concernés.
5. Voyageurs résidents de l'UE : si le risque est élevé, l'autorité de protection du pays concerné peut aussi devoir
   être informée (conseil juridique).
6. **Registre** : consigner chaque violation (même sans notification) : date, faits, données, décision, mesures.
7. Retour d'expérience à J+7 et mise à jour de ce document.

## 6. Contacts

| Qui | Contact |
|---|---|
| Associés d'astreinte | à compléter (téléphones, ordre d'appel) |
| Hébergeur | OVHcloud : espace client, support, travaux.ovh.net |
| E-mails | Brevo : support depuis l'espace client |
| CNDP | www.cndp.ma |
| Conseil juridique | à compléter |
| Second développeur | à compléter |
