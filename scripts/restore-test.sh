#!/usr/bin/env bash
# Sigma — restore test (docs/DEPLOIEMENT.md « Sauvegardes », docs/PROCEDURES_URGENCE.md « Restaurer la base »).
#
# Restores a backup made by scripts/backup.sh (the latest one by default) into a NEW scratch database, then checks it:
#   - every table has exactly the row count recorded in the backup's manifest (same snapshot as the dump);
#   - the applied Prisma migrations match the manifest, and (when MIGRATIONS_DIR is readable) the repository's;
#   - the uploaded files: as many as recorded.
# Prints the duration (objective: under one hour). Never touches an existing database: the scratch one is named
# sigma_restore_<date>_<pid> and dropped at the end, unless RESTORE_KEEP_DB=1. The real restore (an incident) follows
# the same steps by hand: docs/PROCEDURES_URGENCE.md.
#
# Environment:
#   RESTORE_ADMIN_URL           a URL whose role may CREATE DATABASE on the server (default: DATABASE_URL)
#   BACKUP_DIR                  default /var/backups/sigma; BACKUP_FILE to test a given archive instead of the latest
#   BACKUP_AGE_IDENTITY_FILE    age private key (archives .age) | BACKUP_KEY_FILE / BACKUP_KEY (archives .enc)
#   MIGRATIONS_DIR              default ./prisma/migrations (when present)
#   RESTORE_UPLOAD_DIR          where to extract the files (default: a temporary folder, removed at the end)
#   RESTORE_KEEP_DB=1           keep the scratch database (to look at it), else dropped
set -Eeuo pipefail
umask 077

log() { printf '[restore-test] %s\n' "$*" >&2; }
fail() { log "ÉCHEC : $*"; exit 1; }

start=$(date +%s)
BACKUP_DIR="${BACKUP_DIR:-/var/backups/sigma}"
ADMIN_URL="${RESTORE_ADMIN_URL:-${DATABASE_URL:-}}"
[[ -n "$ADMIN_URL" ]] || fail "RESTORE_ADMIN_URL (ou DATABASE_URL) est obligatoire."
ADMIN_URL="${ADMIN_URL%%\?*}"

file="${BACKUP_FILE:-$(ls -1 "$BACKUP_DIR"/daily/sigma-*.tar.gz.* "$BACKUP_DIR"/monthly/sigma-*.tar.gz.* 2>/dev/null | grep -v '\.sha256$' | awk -F/ '{print $NF "\t" $0}' | sort -r | head -1 | cut -f2)}"
[[ -n "$file" && -f "$file" ]] || fail "aucune sauvegarde trouvée dans $BACKUP_DIR."
log "sauvegarde : $file"
if [[ -f "$file.sha256" ]]; then
  (cd "$(dirname "$file")" && sha256sum --quiet -c "$(basename "$file").sha256") || fail "empreinte SHA-256 différente : archive abîmée."
fi

case "$file" in
  *.age)
    [[ -r "${BACKUP_AGE_IDENTITY_FILE:-}" ]] || fail "BACKUP_AGE_IDENTITY_FILE (clé privée age) est obligatoire."
    decrypt() { age -d -i "$BACKUP_AGE_IDENTITY_FILE" "$file"; } ;;
  *.enc)
    if [[ -n "${BACKUP_KEY_FILE:-}" ]]; then PASS="file:$BACKUP_KEY_FILE"; elif [[ -n "${BACKUP_KEY:-}" ]]; then PASS="env:BACKUP_KEY"; else fail "BACKUP_KEY_FILE ou BACKUP_KEY est obligatoire."; fi
    decrypt() { openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -pass "$PASS" -in "$file"; } ;;
  *) fail "format inconnu : $file" ;;
esac

work="$(mktemp -d "${TMPDIR:-/tmp}/sigma-restore.XXXXXX")"
scratch="sigma_restore_$(date -u +%Y%m%d%H%M%S)_$$"
created=0
cleanup() {
  rm -rf "$work"
  if ((created)) && [[ "${RESTORE_KEEP_DB:-}" != "1" ]]; then
    psql "$ADMIN_URL" -qAtX -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS \"$scratch\"" >/dev/null 2>&1 || log "base temporaire $scratch à supprimer à la main."
  fi
}
trap cleanup EXIT

log "déchiffrement et extraction…"
decrypt | tar -xzf - -C "$work" || fail "déchiffrement ou extraction impossible (mauvaise clé ?)."
[[ -f "$work/manifest.txt" && -f "$work/db.dump" ]] || fail "archive incomplète (manifest.txt, db.dump)."
grep -q '^format=sigma-backup-1$' "$work/manifest.txt" || fail "format de sauvegarde inconnu."
manifest() { sed -n "s/^$1=//p" "$work/manifest.txt"; }

case "$scratch" in sigma|sigma_test) fail "refus : nom de base réservé." ;; esac
log "base temporaire : $scratch"
psql "$ADMIN_URL" -qAtX -v ON_ERROR_STOP=1 -c "CREATE DATABASE \"$scratch\"" >/dev/null
created=1
SCRATCH_URL="${ADMIN_URL%/*}/$scratch"

log "pg_restore…"
t0=$(date +%s)
pg_restore --no-owner --no-privileges --exit-on-error --jobs="${RESTORE_JOBS:-2}" -d "$SCRATCH_URL" "$work/db.dump"
log "base restaurée en $(( $(date +%s) - t0 )) s."

COUNT_SQL="SELECT coalesce(string_agg(table_name || '=' || (xpath('/row/c/text()', query_to_xml(format('SELECT count(*) AS c FROM %I.%I', table_schema, table_name), false, true, '')))[1]::text, ' ' ORDER BY table_name), '') FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'"
expected="$(manifest counts)"
actual="$(psql "$SCRATCH_URL" -AtqX -v ON_ERROR_STOP=1 -c "$COUNT_SQL")"
errors=0
if [[ "$expected" != "$actual" ]]; then
  log "lignes : différences entre la sauvegarde et la base restaurée :"
  diff <(tr ' ' '\n' <<<"$expected") <(tr ' ' '\n' <<<"$actual") >&2 || true
  errors=$((errors + 1))
fi
tables=$(tr ' ' '\n' <<<"$actual" | grep -c . || true)
rows=$(tr ' ' '\n' <<<"$actual" | awk -F= '{s+=$2} END {print s+0}')
key() { tr ' ' '\n' <<<"$actual" | sed -n "s/^$1=//p"; }
log "lignes : $tables tables, $rows lignes (organizations=$(key organizations), listings=$(key listings), bookings=$(key bookings), users=$(key users))."

migrations="$(psql "$SCRATCH_URL" -AtqX -c "SELECT count(*) FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL")"
failed="$(psql "$SCRATCH_URL" -AtqX -c "SELECT count(*) FROM _prisma_migrations WHERE finished_at IS NULL AND rolled_back_at IS NULL")"
[[ "$migrations" == "$(manifest migrations)" && "$failed" == "0" ]] || { log "migrations : $migrations appliquées / $(manifest migrations) attendues, $failed en échec."; errors=$((errors + 1)); }
MIGRATIONS_DIR="${MIGRATIONS_DIR:-prisma/migrations}"
if [[ -d "$MIGRATIONS_DIR" ]]; then
  shipped=$(find "$MIGRATIONS_DIR" -mindepth 1 -maxdepth 1 -type d | wc -l | tr -d ' ')
  [[ "$shipped" == "$migrations" ]] || log "migrations : $shipped dans le code, $migrations dans la sauvegarde (normal si le code est plus récent : prisma migrate deploy)."
fi
log "migrations : $migrations appliquées, $failed en échec."

files=$(find "$work/uploads" -type f 2>/dev/null | wc -l | tr -d ' ')
[[ "$files" == "$(manifest files)" ]] || { log "fichiers : $files restaurés / $(manifest files) attendus."; errors=$((errors + 1)); }
log "fichiers : $files restaurés."
if [[ -n "${RESTORE_UPLOAD_DIR:-}" ]]; then mkdir -p "$RESTORE_UPLOAD_DIR" && cp -a "$work/uploads/." "$RESTORE_UPLOAD_DIR/"; log "fichiers copiés dans $RESTORE_UPLOAD_DIR."; fi

duration=$(( $(date +%s) - start ))
[[ "${RESTORE_KEEP_DB:-}" == "1" ]] && log "base gardée : $scratch (à supprimer à la main)."
if ((errors)); then fail "$errors contrôle(s) en échec — durée $duration s."; fi
status="objectif < 1 h atteint"; ((duration < 3600)) || status="objectif < 1 h DÉPASSÉ"
log "RÉUSSI : sauvegarde du $(manifest created_at) restaurée et vérifiée en $duration s ($status)."
