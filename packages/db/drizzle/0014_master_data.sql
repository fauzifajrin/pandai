CREATE TABLE "service_rates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" text DEFAULT current_setting('app.tenant_id', true) NOT NULL,
	"code" text,
	"section" "cost_section" NOT NULL,
	"name" text NOT NULL,
	"basis" "line_basis" NOT NULL,
	"unit" text NOT NULL,
	"price" numeric(15, 2) DEFAULT '0' NOT NULL,
	"notes" text,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "service_rates_price_positive" CHECK ("service_rates"."price" >= 0),
	CONSTRAINT "service_rates_section" CHECK ("service_rates"."section" in ('labor', 'subcontract', 'transport')),
	CONSTRAINT "service_rates_basis" CHECK ("service_rates"."basis" in ('unit', 'per_kg'))
);
--> statement-breakpoint
ALTER TABLE "service_rates" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "vendors" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" text DEFAULT current_setting('app.tenant_id', true) NOT NULL,
	"name" text NOT NULL,
	"supplies" text,
	"contact_name" text,
	"phone" text,
	"email" text,
	"address" text,
	"npwp" text,
	"bank_name" text,
	"bank_account" text,
	"bank_holder" text,
	"notes" text,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "vendors_tenant_id_uq" UNIQUE("tenant_id","id")
);
--> statement-breakpoint
ALTER TABLE "vendors" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "cash_transactions" ADD COLUMN "vendor_id" uuid;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "contact_name" text;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "pkp" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "service_rates" ADD CONSTRAINT "service_rates_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vendors" ADD CONSTRAINT "vendors_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "service_rates_tenant_section_idx" ON "service_rates" USING btree ("tenant_id","section","name");--> statement-breakpoint
CREATE UNIQUE INDEX "service_rates_tenant_code_uq" ON "service_rates" USING btree ("tenant_id","code") WHERE "service_rates"."code" is not null;--> statement-breakpoint
CREATE INDEX "vendors_tenant_name_idx" ON "vendors" USING btree ("tenant_id","name");--> statement-breakpoint
ALTER TABLE "cash_transactions" ADD CONSTRAINT "cash_transactions_vendor_fk" FOREIGN KEY ("tenant_id","vendor_id") REFERENCES "public"."vendors"("tenant_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "cash_transactions_vendor_idx" ON "cash_transactions" USING btree ("tenant_id","vendor_id");--> statement-breakpoint
CREATE POLICY "service_rates_tenant_isolation" ON "service_rates" AS PERMISSIVE FOR ALL TO public USING (tenant_id = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id = current_setting('app.tenant_id', true));--> statement-breakpoint
CREATE POLICY "vendors_tenant_isolation" ON "vendors" AS PERMISSIVE FOR ALL TO public USING (tenant_id = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id = current_setting('app.tenant_id', true));