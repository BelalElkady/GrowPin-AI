#!/usr/bin/env bash
# Takes a compressed dump of the GrowPin database and keeps the newest ones.
#   /opt/growpin/backup.sh            (from cron, as the deploy user)
# Needs /opt/growpin/backup.env with one line:  BACKUP_DB_URL=postgresql://postgres:<password>@<host>:5432/postgres
# (the "Session pooler" or direct connection string from Supabase, Project Settings, Database).
# The file holds the database password: chmod 600, never commit it, never put it in web.env.
# Dumps hold client data: they stay on this server, readable only by the deploy user.
set -euo pipefail

DIR="${BACKUP_DIR:-/opt/growpin/backups}"
KEEP="${BACKUP_KEEP:-14}"
IMAGE="${BACKUP_PG_IMAGE:-postgres:17-alpine}"

cd "$(dirname "$0")"
if [ -z "${BACKUP_DB_URL:-}" ]; then
  [ -f backup.env ] || { echo "backup.env is missing" >&2; exit 1; }
  # shellcheck disable=SC1091
  . ./backup.env
fi
[ -n "${BACKUP_DB_URL:-}" ] || { echo "BACKUP_DB_URL is not set" >&2; exit 1; }

umask 077
mkdir -p "$DIR"
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
tmp="$DIR/.growpin-$stamp.sql.gz.part"
out="$DIR/growpin-$stamp.sql.gz"

# The URL goes in through the environment, never on the command line (it would show in `ps`).
# Only the application's schemas are dumped; Supabase manages its own (auth is included, as users matter).
docker run --rm -e BACKUP_DB_URL "$IMAGE" sh -c \
  'pg_dump "$BACKUP_DB_URL" --no-owner --no-privileges --schema=public --schema=private --schema=auth --schema=storage' \
  | gzip -9 > "$tmp"

# A dump that is empty or cut short must never replace a good one.
if [ "$(gzip -dc "$tmp" | tail -n 1 | tr -d '\r')" != "-- PostgreSQL database dump complete" ] \
   && ! gzip -dc "$tmp" | tail -n 5 | grep -q "PostgreSQL database dump complete"; then
  rm -f "$tmp"
  echo "The dump did not finish; nothing was kept." >&2
  exit 1
fi
mv "$tmp" "$out"
echo "Saved $out ($(du -h "$out" | cut -f1))"

# Keep the newest $KEEP dumps.
# shellcheck disable=SC2012
ls -1t "$DIR"/growpin-*.sql.gz 2>/dev/null | tail -n +"$((KEEP + 1))" | while read -r old; do rm -f "$old"; done
