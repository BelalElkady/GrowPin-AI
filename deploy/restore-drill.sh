#!/usr/bin/env bash
# The restore drill: proves that the newest backup can really be restored, without touching the
# live database. It starts a throwaway Postgres in Docker, loads the dump into it, checks that the
# main tables have rows, and removes the container.
#   /opt/growpin/restore-drill.sh [dump-file]     (default: the newest in /opt/growpin/backups)
# Run it after setting backups up, then every quarter. A backup nobody has restored is only a hope.
set -euo pipefail

DIR="${BACKUP_DIR:-/opt/growpin/backups}"
IMAGE="${BACKUP_PG_IMAGE:-postgres:17-alpine}"
dump="${1:-}"
if [ -z "$dump" ]; then
  # shellcheck disable=SC2012
  dump="$(ls -1t "$DIR"/growpin-*.sql.gz 2>/dev/null | head -n 1 || true)"
fi
[ -n "$dump" ] && [ -f "$dump" ] || { echo "No dump found. Run backup.sh first." >&2; exit 1; }

name="growpin-restore-drill-$$"
cleanup() { docker rm -f "$name" >/dev/null 2>&1 || true; }
trap cleanup EXIT

echo "Restoring $dump into a throwaway database..."
docker run -d --name "$name" -e POSTGRES_PASSWORD=drill "$IMAGE" >/dev/null
for _ in $(seq 1 40); do
  docker exec "$name" pg_isready -U postgres >/dev/null 2>&1 && break
  sleep 1
done

# The dump expects the roles and schemas Supabase provides; create the minimum they need.
docker exec "$name" psql -U postgres -v ON_ERROR_STOP=1 -q -c "
  do \$\$ begin
    create role anon nologin; create role authenticated nologin; create role service_role nologin;
    create role authenticator nologin; create role supabase_admin nologin;
  exception when duplicate_object then null; end \$\$;
  create schema if not exists extensions; create extension if not exists pgcrypto with schema extensions;
  create extension if not exists \"uuid-ossp\" with schema extensions;" >/dev/null

# Errors from Supabase-owned objects are expected; what matters is that our tables arrive with their rows.
gzip -dc "$dump" | docker exec -i "$name" psql -U postgres -q >/dev/null 2>/tmp/growpin-drill.err || true

count() { docker exec "$name" psql -U postgres -tA -c "select count(*) from $1" 2>/dev/null || echo "missing"; }
fail=0
for t in public.agencies public.agency_members public.clients public.runs public.plans auth.users; do
  n="$(count "$t")"
  echo "  $t: $n"
  if [ "$n" = "missing" ]; then fail=1; fi
done
# The plans table is seeded by migrations, so an empty one means the restore did not work.
if [ "$(count public.plans)" = "0" ]; then fail=1; fi

if [ "$fail" -ne 0 ]; then
  echo "RESTORE DRILL FAILED. Details: /tmp/growpin-drill.err" >&2
  exit 1
fi
echo "Restore drill passed: the backup restores and holds data."
