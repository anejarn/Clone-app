#!/usr/bin/env bash
# Sigma — daily backup (docs/DEPLOIEMENT.md, « Sauvegardes »).
#
# One encrypted archive per run: the database (pg_dump, custom format) + the uploaded files (UPLOAD_DIR) + a manifest
# (exact row count of every table and file count, taken in the same snapshot as the dump, checked by
# scripts/restore-test.sh). tar + gzip, then encrypted:
#   - with age to BACKUP_AGE_RECIPIENT (a public key: the server can't read its own backups — preferred), or
#   - with OpenSSL AES-256-CBC + PBKDF2 and the passphrase in BACKUP_KEY_FILE (or BACKUP_KEY).
# Rotation: 14 daily + 12 monthly (the first backup of each month is kept as the monthly one).
# Optional copy to S3-compatible storage (OVHcloud Object Storage…): BACKUP_S3_BUCKET (+ BACKUP_S3_ENDPOINT,
# BACKUP_S3_PREFIX, AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY, AWS_DEFAULT_REGION), mirrored with the rotation.
#
# Environment:
#   DATABASE_URL (required)     the app's URL (Prisma's ?schema=… is removed for pg_dump)
#   BACKUP_DIR                  default /var/backups/sigma (daily/ and monthly/ inside)
#   UPLOAD_DIR                  uploaded files to include (skipped when unset or missing)
#   BACKUP_AGE_RECIPIENT | BACKUP_KEY_FILE | BACKUP_KEY   encryption (one is required; never stored with the backups)
#   BACKUP_KEEP_DAILY=14 BACKUP_KEEP_MONTHLY=12
# Never prints secrets. Exit code 0 only when the archive is written (and uploaded, when configured).
set -Eeuo pipefail
umask 077

log() { printf '[backup] %s\n' "$*" >&2; }
fail() { log "ERREUR : $*"; exit 1; }

: "${DATABASE_URL:?DATABASE_URL is required}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/sigma}"
KEEP_DAILY="${BACKUP_KEEP_DAILY:-14}"
KEEP_MONTHLY="${BACKUP_KEEP_MONTHLY:-12}"

# libpq refuses Prisma's « schema » parameter: drop it, keep the others (sslmode…).
pg_url() {
  local url="$1" base query out=() p
  base="${url%%\?*}"
  [[ "$url" == *\?* ]] || { printf '%s' "$base"; return; }
  query="${url#*\?}"
  IFS='&' read -ra parts <<<"$query"
  for p in "${parts[@]}"; do [[ "$p" == schema=* || -z "$p" ]] || out+=("$p"); done
  if ((${#out[@]})); then (IFS='&'; printf '%s?%s' "$base" "${out[*]}"); else printf '%s' "$base"; fi
}
PGURL="$(pg_url "$DATABASE_URL")"

if [[ -n "${BACKUP_AGE_RECIPIENT:-}" ]]; then
  command -v age >/dev/null || fail "age n'est pas installé (BACKUP_AGE_RECIPIENT)."
  EXT="tar.gz.age"
  encrypt() { age -r "$BACKUP_AGE_RECIPIENT"; }
elif [[ -n "${BACKUP_KEY_FILE:-}" || -n "${BACKUP_KEY:-}" ]]; then
  if [[ -n "${BACKUP_KEY_FILE:-}" ]]; then [[ -r "$BACKUP_KEY_FILE" ]] || fail "BACKUP_KEY_FILE illisible."; PASS="file:$BACKUP_KEY_FILE"; else PASS="env:BACKUP_KEY"; fi
  EXT="tar.gz.enc"
  encrypt() { openssl enc -aes-256-cbc -pbkdf2 -iter 200000 -salt -pass "$PASS"; }
else
  fail "aucune clé de chiffrement : BACKUP_AGE_RECIPIENT, BACKUP_KEY_FILE ou BACKUP_KEY."
fi

start=$(date +%s)
stamp="$(date -u +%Y%m%d-%H%M%S)"
mkdir -p "$BACKUP_DIR/daily" "$BACKUP_DIR/monthly"
work="$(mktemp -d "${TMPDIR:-/tmp}/sigma-backup.XXXXXX")"
trap 'rm -rf "$work"; [[ -n "${PSQL_PID:-}" ]] && kill "$PSQL_PID" 2>/dev/null || true' EXIT

# Exact row counts of every table, in one line « table=count … ».
COUNT_SQL="SELECT coalesce(string_agg(table_name || '=' || (xpath('/row/c/text()', query_to_xml(format('SELECT count(*) AS c FROM %I.%I', table_schema, table_name), false, true, '')))[1]::text, ' ' ORDER BY table_name), '') FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'"

# One snapshot for the counts and the dump: a session holds it open while pg_dump runs.
coproc PSQL { psql "$PGURL" -AtqX -v ON_ERROR_STOP=1 2>&1; }
PSQL_PID=$PSQL_PID
echo "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY; SELECT pg_export_snapshot();" >&"${PSQL[1]}"
read -r -t 30 snapshot <&"${PSQL[0]}" || fail "connexion à la base impossible."
[[ "$snapshot" =~ ^[0-9A-F-]+$ ]] || fail "connexion à la base impossible ($snapshot)."
echo "$COUNT_SQL;" >&"${PSQL[1]}"
read -r -t 600 counts <&"${PSQL[0]}" || fail "comptage des lignes impossible."
migrations=0
echo "SELECT count(*) FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL;" >&"${PSQL[1]}"
read -r -t 30 migrations <&"${PSQL[0]}" || true

log "base : pg_dump (format custom)…"
pg_dump "$PGURL" --snapshot="$snapshot" --format=custom --compress=0 --no-owner --file="$work/db.dump"
echo "COMMIT;" >&"${PSQL[1]}"
exec {PSQL[1]}>&-
wait "$PSQL_PID" 2>/dev/null || true
PSQL_PID=""

files=0
if [[ -n "${UPLOAD_DIR:-}" && -d "$UPLOAD_DIR" ]]; then
  files=$(find "$UPLOAD_DIR" -type f | wc -l | tr -d ' ')
  ln -s "$(cd "$UPLOAD_DIR" && pwd)" "$work/uploads"
else
  log "fichiers : UPLOAD_DIR absent, sauvegarde de la base seule."
  mkdir "$work/uploads"
fi

{
  echo "format=sigma-backup-1"
  echo "created_at=$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo "migrations=$migrations"
  echo "files=$files"
  echo "counts=$counts"
} >"$work/manifest.txt"

out="$BACKUP_DIR/daily/sigma-$stamp.$EXT"
log "archive chiffrée : $out"
tar -C "$work" -chf - manifest.txt db.dump uploads | gzip -6 | encrypt >"$out.partial"
mv "$out.partial" "$out"
(cd "$BACKUP_DIR/daily" && sha256sum "$(basename "$out")" >"$(basename "$out").sha256")

# The first backup of the month is also the monthly one.
month="$(date -u +%Y%m)"
if ! ls "$BACKUP_DIR/monthly/sigma-$month"* >/dev/null 2>&1; then
  cp "$out" "$out.sha256" "$BACKUP_DIR/monthly/"
  log "copie mensuelle : monthly/$(basename "$out")"
fi

rotate() {
  local dir="$1" keep="$2"
  ls -1 "$dir"/sigma-*."$EXT" 2>/dev/null | sort -r | tail -n +"$((keep + 1))" | while read -r old; do rm -f "$old" "$old.sha256"; log "rotation : $(basename "$old") supprimée"; done
}
rotate "$BACKUP_DIR/daily" "$KEEP_DAILY"
rotate "$BACKUP_DIR/monthly" "$KEEP_MONTHLY"

if [[ -n "${BACKUP_S3_BUCKET:-}" ]]; then
  command -v aws >/dev/null || fail "aws (AWS CLI) n'est pas installé (BACKUP_S3_BUCKET)."
  dest="s3://$BACKUP_S3_BUCKET/${BACKUP_S3_PREFIX:-sigma}"
  log "copie hors serveur : $dest"
  aws ${BACKUP_S3_ENDPOINT:+--endpoint-url "$BACKUP_S3_ENDPOINT"} s3 sync "$BACKUP_DIR" "$dest" --delete --only-show-errors --exclude "*.partial"
fi

size=$(du -h "$out" | cut -f1)
log "terminé en $(( $(date +%s) - start )) s : $(basename "$out") ($size, $files fichier(s), $migrations migration(s))."
printf '%s\n' "$out"
