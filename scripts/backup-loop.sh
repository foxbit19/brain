#!/bin/sh
# Runs inside the `backup` compose service.
# Wakes up every BACKUP_CHECK_SECONDS (default 1h) and dumps only when the newest
# dump is older than BACKUP_MAX_AGE_MINUTES (default 24h, by wall clock). This keeps
# backups daily across laptop sleep and avoids extra dumps on every restart.
# Keeps the newest $BACKUP_KEEP dumps in /backups.
set -eu

KEEP="${BACKUP_KEEP:-14}"
CHECK="${BACKUP_CHECK_SECONDS:-3600}"
MAX_AGE="${BACKUP_MAX_AGE_MINUTES:-1440}"

until pg_isready -q; do sleep 2; done

while true; do
  recent="$(find /backups -maxdepth 1 -name 'brain-*.dump' -mmin "-$MAX_AGE" | head -n 1)"
  if [ -z "$recent" ]; then
    file="/backups/brain-$(date +%Y%m%d-%H%M%S).dump"
    if pg_dump -Fc -f "$file.tmp"; then
      mv "$file.tmp" "$file"
      echo "backup written: $file"
    else
      rm -f "$file.tmp"
      echo "backup FAILED" >&2
    fi
    # Retention: keep only the newest $KEEP dumps.
    ls -1t /backups/brain-*.dump 2>/dev/null | tail -n +"$((KEEP + 1))" | while read -r old; do
      rm -f "$old"
      echo "pruned: $old"
    done
  fi
  sleep "$CHECK"
done
