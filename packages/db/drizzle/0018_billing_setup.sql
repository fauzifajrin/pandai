-- Every existing tenant starts a 14-day Pro trial today; new tenants get theirs when created.
INSERT INTO "subscriptions" ("tenant_id", "trial_ends_on")
SELECT "id", (now() AT TIME ZONE 'Asia/Jakarta')::date + 14 FROM "organization"
ON CONFLICT DO NOTHING;--> statement-breakpoint
-- Plan choices, cancellations and payments show up in the tenant's activity log.
CREATE TRIGGER "subscriptions_audit"
  AFTER INSERT OR UPDATE OR DELETE ON "subscriptions"
  FOR EACH ROW EXECUTE FUNCTION "public"."audit_row"();--> statement-breakpoint
CREATE TRIGGER "subscription_invoices_audit"
  AFTER INSERT OR UPDATE OR DELETE ON "subscription_invoices"
  FOR EACH ROW EXECUTE FUNCTION "public"."audit_row"('number');
