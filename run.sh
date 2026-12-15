#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
umask 077
# MCP clients own stdout. Connect only to an existing library.
if [ "${1:-}" = mcp ]; then
  if [ -z "${SHELF_DB:-}" ] && [ -f .local/settings ]; then source .local/settings >&2; fi
  export SHELF_DB="${SHELF_DB:-host=$PWD/.local dbname=postgres sslmode=disable}"
  exec .local/manga-shelf "$@"
fi
if [ -f .local/settings ]; then set -a; source .local/settings; set +a; fi
mkdir -p .local
if [ ! -f .local/app-key ]; then openssl rand -base64 32 > .local/app-key; fi
export APP_KEY="base64:$(cat .local/app-key)" APP_NAME="Manga Shelf" APP_ENV=production
if [ -z "${SHELF_DB:-}" ]; then
  db="$PWD/.local/postgres"
  if [ ! -f "$db/PG_VERSION" ]; then
    initdb -D "$db" -A trust --encoding=UTF8 --locale=C >/dev/null
  fi
  if ! pg_ctl -D "$db" status >/dev/null; then
    pg_ctl -D "$db" -o "-c listen_addresses='' -k $PWD/.local" -l "$PWD/.local/postgres.log" start
  fi
  export SHELF_DB="host=$PWD/.local dbname=postgres sslmode=disable"
fi
if [ "${1:-}" = db ]; then exit; fi
exec .local/manga-shelf
