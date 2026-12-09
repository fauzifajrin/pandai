ALTER TYPE "public"."file_kind" ADD VALUE 'website';--> statement-breakpoint
CREATE TABLE "websites" (
	"tenant_id" text PRIMARY KEY DEFAULT current_setting('app.tenant_id', true) NOT NULL,
	"slug" text NOT NULL,
	"published" boolean DEFAULT false NOT NULL,
	"published_at" timestamp with time zone,
	"content" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "websites" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "subscription_invoices" ADD COLUMN "addons" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "subscriptions" ADD COLUMN "addons" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "websites" ADD CONSTRAINT "websites_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "websites_slug_uq" ON "websites" USING btree ("slug");--> statement-breakpoint
CREATE POLICY "websites_tenant_isolation" ON "websites" AS PERMISSIVE FOR ALL TO public USING (tenant_id = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id = current_setting('app.tenant_id', true));--> statement-breakpoint
-- The tenant behind a website address, read before any tenant is known.
CREATE FUNCTION "public"."resolve_website"("p_slug" text)
RETURNS TABLE (tenant_id text, published boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
  SELECT w.tenant_id, w.published FROM public.websites w WHERE w.slug = p_slug
$$;--> statement-breakpoint
REVOKE ALL ON FUNCTION "public"."resolve_website"(text) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION "public"."resolve_website"(text) TO app_user;--> statement-breakpoint
CREATE TRIGGER "websites_audit" AFTER INSERT OR UPDATE OR DELETE ON "websites" FOR EACH ROW EXECUTE FUNCTION "public"."audit_row"('slug');
