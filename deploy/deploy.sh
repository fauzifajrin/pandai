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

compose() { docker compose -f deploy/docker-compose.prod.yml --env-file "$FABRIKASI_ENV_FILE" "$@"; }

echo "[1/4] Build fabrikasi:$FABRIKASI_TAG"
docker build -t "fabrikasi:$FABRIKASI_TAG" .

echo "[2/4] Database"
compose up -d --wait postgres

echo "[3/4] Migrations"
compose run --rm migrate

echo "[4/4] API + worker"
compose up -d --wait api worker

port="$(compose port api 8787 | cut -d: -f2)"
curl -fsS "http://127.0.0.1:$port/api/health" >/dev/null
echo "Deployed fabrikasi:$FABRIKASI_TAG (API on 127.0.0.1:$port)"
