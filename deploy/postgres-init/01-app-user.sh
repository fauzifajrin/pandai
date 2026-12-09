#!/bin/sh
# Runs once, when the production database is first created: the runtime role the
# API and worker connect as. Not a superuser and no BYPASSRLS, so Row-Level
# Security always applies. Migrations then grant it access to the tables.
set -eu
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" \
  -v pw="$APP_USER_PASSWORD" <<'SQL'
CREATE ROLE app_user LOGIN PASSWORD :'pw' NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
SQL
