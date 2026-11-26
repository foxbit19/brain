#!/bin/sh
# Immediate backup of the brain database into $BACKUP_DIR (default ./backups).
set -eu
cd "$(dirname "$0")/.."

set -a
. ./.env
set +a

dir="${BACKUP_DIR:-./backups}"
mkdir -p "$dir"
file="$dir/brain-$(date +%Y%m%d-%H%M%S).dump"

docker compose exec -T db pg_dump -Fc -U "$POSTGRES_USER" "$POSTGRES_DB" > "$file.tmp"
mv "$file.tmp" "$file"
echo "backup written: $file"
