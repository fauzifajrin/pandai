#!/usr/bin/env bash
# Builds the current commit into an image, applies migrations, and (re)starts the
# API and worker. Secrets live outside the repo in $FABRIKASI_ENV_FILE
# (default ~/fabrikasi-prod/.env, see deploy/env.production.example).
#   deploy/deploy.sh
set -euo pipefail
cd "$(dirname "$0")/.."

export FABRIKASI_ENV_FILE="${FABRIKASI_ENV_FILE:-$HOME/fabrikasi-prod/.env}"
if [ ! -f "$FABRIKASI_ENV_FILE" ]; then
  echo "Missing $FABRIKASI_ENV_FILE (copy deploy/env.production.example and fill it in)." >&2
  exit 1
fi
if [ -n "$(git status --porcelain --untracked-files=no)" ]; then
  echo "Uncommitted changes: commit first so the image matches a commit." >&2
  exit 1
fi
export FABRIKASI_TAG="${FABRIKASI_TAG:-$(git rev-parse --short HEAD)}"
export FABRIKASI_ASSET_ARCHIVE="${FABRIKASI_ASSET_ARCHIVE:-$HOME/fabrikasi-prod/web-assets}"

compose() { docker compose -f deploy/docker-compose.prod.yml --env-file "$FABRIKASI_ENV_FILE" "$@"; }

echo "[1/5] Build fabrikasi:$FABRIKASI_TAG"
docker build -t "fabrikasi:$FABRIKASI_TAG" .

echo "[2/5] Web files"
# Pages opened before this deploy still ask for the running release's build files
# (their names change with every build). Keep those and the new ones; drop files no
# release has used for 30 days.
mkdir -p "$FABRIKASI_ASSET_ARCHIVE/assets"
staging="$(mktemp -d)"
if docker container inspect fabrikasi-api >/dev/null 2>&1; then
  docker cp fabrikasi-api:/app/apps/web/dist/assets/. "$staging/" || true
fi
fresh="$(docker create "fabrikasi:$FABRIKASI_TAG")"
docker cp "$fresh:/app/apps/web/dist/assets/." "$staging/"
docker rm "$fresh" >/dev/null
cp -r "$staging/." "$FABRIKASI_ASSET_ARCHIVE/assets/" # copies are dated today
rm -rf "$staging"
find "$FABRIKASI_ASSET_ARCHIVE/assets" -type f -mtime +30 -delete

echo "[3/5] Database"
compose up -d --wait postgres

echo "[4/5] Migrations"
compose run --rm migrate

echo "[5/5] API + worker"
compose up -d --wait api worker

port="$(compose port api 8787 | cut -d: -f2)"
curl -fsS "http://127.0.0.1:$port/api/health" >/dev/null
echo "Deployed fabrikasi:$FABRIKASI_TAG (API on 127.0.0.1:$port)"
