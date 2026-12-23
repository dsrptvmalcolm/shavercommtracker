#!/usr/bin/env bash
# Database tests on a throwaway local Postgres cluster — never production.
# Creates a cluster in a temporary folder (Unix socket only, no network), applies the Supabase stub
# and every migration in order, runs points.ts, then always stops and deletes the cluster.
#
#   npm run test:db                      every file in supabase/migrations/
#   npm run test:db -- <draft.sql>       the same, with a draft migration applied last
set -euo pipefail

root="$(cd "$(dirname "$0")/../.." && pwd)"
draft=""
if [ $# -gt 0 ]; then
  [ -f "$1" ] || { echo "Draft migration not found: $1" >&2; exit 1; }
  draft="$(cd "$(dirname "$1")" && pwd)/$(basename "$1")"
fi
cd "$root"

# Nothing from the caller's environment may point these tools at another database
for var in $(compgen -e | grep -E '^(PG|POSTGRES|SUPABASE|NEXT_PUBLIC_SUPABASE|DATABASE_URL)' || true); do unset "$var"; done

pg_bin=""
for dir in /opt/homebrew/opt/postgresql@17/bin /usr/local/opt/postgresql@17/bin "$(dirname "$(command -v initdb || echo /none/initdb)")"; do
  if [ -x "$dir/initdb" ]; then pg_bin="$dir"; break; fi
done
[ -n "$pg_bin" ] || { echo "Postgres 17 is needed: brew install postgresql@17" >&2; exit 1; }

export LC_ALL=en_US.UTF-8
work="$(mktemp -d "${TMPDIR:-/tmp}/shaver-db.XXXXXX")"
cleanup() {
  status=$?
  trap - EXIT INT TERM HUP
  if [ -f "$work/data/postmaster.pid" ]; then
    "$pg_bin/pg_ctl" -D "$work/data" -m immediate -w stop >/dev/null 2>&1 || true
  fi
  rm -rf "$work"
  exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM HUP

"$pg_bin/initdb" -D "$work/data" -U supabase_admin --auth=trust --encoding=UTF8 --no-sync >/dev/null
"$pg_bin/pg_ctl" -D "$work/data" -l "$work/postgres.log" -w start \
  -o "-c listen_addresses='' -c unix_socket_directories='$work' -c fsync=off -c timezone=UTC" >/dev/null \
  || { cat "$work/postgres.log" >&2; exit 1; }

db=shaver_test
"$pg_bin/createdb" -h "$work" -U supabase_admin "$db"
apply() { # role, file — one transaction per file, like scripts/migrate.ts
  "$pg_bin/psql" -X -q -1 -v ON_ERROR_STOP=1 -h "$work" -U "$1" -d "$db" -f "$2" >/dev/null
}

apply supabase_admin scripts/test-db/supabase-stub.sql
for file in supabase/migrations/*.sql; do
  # A draft replaces the real file of the same name
  if [ -n "$draft" ] && [ "$(basename "$file")" = "$(basename "$draft")" ]; then continue; fi
  apply postgres "$file"
done
if [ -n "$draft" ]; then apply postgres "$draft"; echo "Applied draft $draft"; fi

TEST_DATABASE_URL="postgresql://supabase_admin@/$db?host=$work" npx --no-install tsx scripts/test-db/points.ts
