#!/usr/bin/env bash
# Daily backup of production: a database dump and the uploaded files, keeping the
# last $FABRIKASI_BACKUP_DAYS days (default 14). Same disk as the server, so copy
# them elsewhere too. Restore: pg_restore --clean -d <url> db-<stamp>.dump
#   crontab: 30 2 * * * /path/to/repo/deploy/backup.sh >> ~/fabrikasi-prod/backups/backup.log 2>&1
set -euo pipefail
umask 077

dir="${FABRIKASI_BACKUP_DIR:-$HOME/fabrikasi-prod/backups}"
keep="${FABRIKASI_BACKUP_DAYS:-14}"
stamp="$(date +%F-%H%M)"
mkdir -p "$dir"
chmod 700 "$dir"

docker exec fabrikasi-prod-pg pg_dump -U fabrikasi -Fc fabrikasi >"$dir/db-$stamp.dump.part"
mv "$dir/db-$stamp.dump.part" "$dir/db-$stamp.dump"

docker exec fabrikasi-api tar czf - -C /data files >"$dir/files-$stamp.tar.gz.part"
mv "$dir/files-$stamp.tar.gz.part" "$dir/files-$stamp.tar.gz"

find "$dir" -maxdepth 1 \( -name 'db-*.dump' -o -name 'files-*.tar.gz' \) -mtime +"$keep" -delete
echo "$(date -Is) backup ok: db-$stamp.dump, files-$stamp.tar.gz"
