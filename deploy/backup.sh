#!/bin/sh
# Daily database backup for the Docker setup. Keeps the last 14 days.
# Add to crontab (crontab -e):   30 2 * * * /opt/sprintofy-crm/deploy/backup.sh >> /var/log/crm-backup.log 2>&1
set -eu
cd "$(dirname "$0")/.."
mkdir -p backups
FILE="backups/crm-$(date +%Y%m%d-%H%M).sql.gz"
docker compose exec -T db pg_dump -U crm -d crm --no-owner | gzip > "$FILE"
find backups -name 'crm-*.sql.gz' -mtime +14 -delete
echo "Saved $FILE"
