-- Audit trail for business tables (PRD: audit log). One generic trigger turns
-- each insert, update and delete into an `audit_log` row with a column diff.
-- The actor comes from `app.user_id` / `app.user_name`, set by `withTenant`.
-- SECURITY DEFINER: the app role can read the log but never write or change it directly.
CREATE FUNCTION "public"."audit_row"() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
DECLARE
  old_row jsonb;
  new_row jsonb;
  row_data jsonb;
  diff jsonb := '{}'::jsonb;
  k text;
  -- Bookkeeping columns that say nothing about what a person changed.
  skipped text[] := ARRAY['id', 'tenant_id', 'created_at', 'updated_at', 'created_by', 'customer_viewed_at'];
  row_label text;
BEGIN
  IF TG_OP <> 'INSERT' THEN old_row := to_jsonb(OLD); END IF;
  IF TG_OP <> 'DELETE' THEN new_row := to_jsonb(NEW); END IF;
  row_data := coalesce(new_row, old_row);

  -- Only changes made inside a tenant's transaction are someone's action;
  -- migrations and the cascade when a tenant is deleted are not.
  IF coalesce(current_setting('app.tenant_id', true), '') <> (row_data ->> 'tenant_id') THEN
    RETURN NULL;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    FOR k IN SELECT jsonb_object_keys(new_row) LOOP
      IF NOT (k = ANY (skipped)) AND (old_row -> k) IS DISTINCT FROM (new_row -> k) THEN
        diff := diff || jsonb_build_object(k, jsonb_build_array(old_row -> k, new_row -> k));
      END IF;
    END LOOP;
    IF diff = '{}'::jsonb THEN RETURN NULL; END IF;
  ELSE
    diff := jsonb_strip_nulls(row_data - skipped);
  END IF;

  IF TG_TABLE_NAME = 'quotes' THEN
    row_label := (row_data ->> 'base_number')
      || CASE WHEN (row_data ->> 'revision')::int > 0 THEN ' Rev.' || (row_data ->> 'revision') ELSE '' END;
  ELSIF TG_NARGS > 0 THEN
    row_label := row_data ->> TG_ARGV[0];
  END IF;

  INSERT INTO public.audit_log
    (tenant_id, actor_id, actor_name, impersonator_id, action, entity, entity_id, label, changes)
  VALUES (
    row_data ->> 'tenant_id',
    nullif(current_setting('app.user_id', true), ''),
    nullif(current_setting('app.user_name', true), ''),
    nullif(current_setting('app.impersonator_id', true), ''),
    lower(TG_OP),
    TG_TABLE_NAME,
    coalesce(row_data ->> 'id', row_data ->> 'tenant_id'),
    row_label,
    diff
  );
  RETURN NULL;
END
$$;--> statement-breakpoint
REVOKE ALL ON FUNCTION "public"."audit_row"() FROM PUBLIC;--> statement-breakpoint
-- The log is append-only for the app.
REVOKE UPDATE, DELETE ON "audit_log" FROM app_user;--> statement-breakpoint
CREATE TRIGGER "customers_audit" AFTER INSERT OR UPDATE OR DELETE ON "customers" FOR EACH ROW EXECUTE FUNCTION "public"."audit_row"('name');--> statement-breakpoint
CREATE TRIGGER "quotes_audit" AFTER INSERT OR UPDATE OR DELETE ON "quotes" FOR EACH ROW EXECUTE FUNCTION "public"."audit_row"();--> statement-breakpoint
CREATE TRIGGER "projects_audit" AFTER INSERT OR UPDATE OR DELETE ON "projects" FOR EACH ROW EXECUTE FUNCTION "public"."audit_row"('number');--> statement-breakpoint
CREATE TRIGGER "project_terms_audit" AFTER INSERT OR UPDATE OR DELETE ON "project_terms" FOR EACH ROW EXECUTE FUNCTION "public"."audit_row"('label');--> statement-breakpoint
CREATE TRIGGER "cash_accounts_audit" AFTER INSERT OR UPDATE OR DELETE ON "cash_accounts" FOR EACH ROW EXECUTE FUNCTION "public"."audit_row"('name');--> statement-breakpoint
CREATE TRIGGER "cash_transactions_audit" AFTER INSERT OR UPDATE OR DELETE ON "cash_transactions" FOR EACH ROW EXECUTE FUNCTION "public"."audit_row"('description');--> statement-breakpoint
CREATE TRIGGER "invoices_audit" AFTER INSERT OR UPDATE OR DELETE ON "invoices" FOR EACH ROW EXECUTE FUNCTION "public"."audit_row"('number');--> statement-breakpoint
CREATE TRIGGER "invoice_payments_audit" AFTER INSERT OR UPDATE OR DELETE ON "invoice_payments" FOR EACH ROW EXECUTE FUNCTION "public"."audit_row"('receipt_number');--> statement-breakpoint
CREATE TRIGGER "delivery_orders_audit" AFTER INSERT OR UPDATE OR DELETE ON "delivery_orders" FOR EACH ROW EXECUTE FUNCTION "public"."audit_row"('number');--> statement-breakpoint
CREATE TRIGGER "basts_audit" AFTER INSERT OR UPDATE OR DELETE ON "basts" FOR EACH ROW EXECUTE FUNCTION "public"."audit_row"('number');--> statement-breakpoint
CREATE TRIGGER "estimates_audit" AFTER INSERT OR UPDATE OR DELETE ON "estimates" FOR EACH ROW EXECUTE FUNCTION "public"."audit_row"('number');--> statement-breakpoint
-- Seeded catalogs: only changes after seeding are worth a log row.
CREATE TRIGGER "cash_categories_audit" AFTER UPDATE OR DELETE ON "cash_categories" FOR EACH ROW EXECUTE FUNCTION "public"."audit_row"('name');--> statement-breakpoint
CREATE TRIGGER "materials_audit" AFTER UPDATE OR DELETE ON "materials" FOR EACH ROW EXECUTE FUNCTION "public"."audit_row"('name');--> statement-breakpoint
CREATE TRIGGER "estimate_templates_audit" AFTER UPDATE OR DELETE ON "estimate_templates" FOR EACH ROW EXECUTE FUNCTION "public"."audit_row"('name');--> statement-breakpoint
CREATE TRIGGER "tenant_settings_audit" AFTER UPDATE ON "tenant_settings" FOR EACH ROW EXECUTE FUNCTION "public"."audit_row"();
