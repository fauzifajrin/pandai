-- Runtime role used by the API and worker for tenant data.
-- It is not a superuser and has no BYPASSRLS, so Row-Level Security always applies.
-- Production: create the same role with a strong password before running migrations.
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'app_user') THEN
    CREATE ROLE app_user LOGIN PASSWORD 'app_user_dev'
      NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
  END IF;
END
$$;
