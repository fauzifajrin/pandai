CREATE TRIGGER "vendors_audit" AFTER INSERT OR UPDATE OR DELETE ON "vendors" FOR EACH ROW EXECUTE FUNCTION "public"."audit_row"('name');--> statement-breakpoint
-- Seeded catalog: only changes after seeding are worth a log row.
CREATE TRIGGER "service_rates_audit" AFTER UPDATE OR DELETE ON "service_rates" FOR EACH ROW EXECUTE FUNCTION "public"."audit_row"('name');
--> statement-breakpoint
CREATE TRIGGER "service_rates_audit_insert" AFTER INSERT ON "service_rates" FOR EACH ROW WHEN (NEW.code IS NULL) EXECUTE FUNCTION "public"."audit_row"('name');
