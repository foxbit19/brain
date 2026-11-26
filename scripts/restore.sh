#!/bin/sh
# Restore the brain database from a dump made by backup.sh or the backup service.
# Usage: scripts/restore.sh <file.dump> [--yes]
set -eu

if [ $# -lt 1 ] || [ ! -f "$1" ]; then
  echo "usage: $0 <file.dump> [--yes]" >&2
  exit 1
fi
# Resolve the dump path before changing directory, so relative paths work from anywhere.
file="$(cd "$(dirname "$1")" && pwd)/$(basename "$1")"
cd "$(dirname "$0")/.."

set -a
. ./.env
set +a

if [ "${2:-}" != "--yes" ]; then
  printf 'This REPLACES the current brain data with %s. Continue? [y/N] ' "$file"
  read -r answer
  case "$answer" in
    y|Y|yes|si|sì) ;;
    *) echo "aborted"; exit 1 ;;
  esac
fi

# Single transaction + stop on first error: a broken dump leaves the current data untouched.
docker compose exec -T db pg_restore --single-transaction --exit-on-error --clean --if-exists --no-owner \
  -U "$POSTGRES_USER" -d "$POSTGRES_DB" < "$file"
echo "restored from $file"
